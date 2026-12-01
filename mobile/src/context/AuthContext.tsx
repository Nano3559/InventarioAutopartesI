import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { User, UserRole } from '../types';
import { login as apiLogin } from '../api/auth';
import { setOnUnauthorized } from '../api/client';
import { saveToken, getToken, deleteToken } from '../storage/token';
import {
  clearTerminalSession,
  getTiqueadorActivo,
  setTiqueadorActivo,
} from '../storage/terminal';

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  token: string | null;
  signIn: (email: string, password: string) => Promise<void>;
  signInWithSession: (newToken: string, userData: User) => Promise<void>;
  clearAdminSession: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [token, setTokenState] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    async function restoreSession() {
      try {
        // En modo tiqueador (R-AUD-03) no se conserva ni se restaura el JWT de
        // administrador: la tablet opera con una sesión de terminal limitada en
        // `storage/terminal.ts` y `RootNavigator` muestra directo el kiosco.
        const enTiqueador = await getTiqueadorActivo();
        if (enTiqueador) {
          await deleteToken();
          return;
        }
        await deleteToken();
      } catch {
        // En caso de fallo de lectura de SecureStore
      } finally {
        if (active) setLoading(false);
      }
    }

    void restoreSession();
    return () => {
      active = false;
    };
  }, []);

  const signIn = useCallback(async (email: string, password: string) => {
    const { token: newToken, user: userData } = await apiLogin(email.trim(), password);
    await saveToken(newToken);
    setUser(userData);
    setTokenState(newToken);
  }, []);

  const signInWithSession = useCallback(async (newToken: string, userData: User) => {
    await saveToken(newToken);
    setUser(userData);
    setTokenState(newToken);
  }, []);

  const clearAdminSession = useCallback(async () => {
    await deleteToken();
    setUser(null);
    setTokenState(null);
  }, []);

  const signOut = useCallback(async () => {
    await deleteToken();
    await clearTerminalSession();
    await setTiqueadorActivo(false);
    setUser(null);
    setTokenState(null);
  }, []);

  useEffect(() => {
    setOnUnauthorized(() => {
      void signOut();
    });
    return () => setOnUnauthorized(null);
  }, [signOut]);

  const value = useMemo(
    () => ({
      user,
      loading,
      token,
      signIn,
      signInWithSession,
      clearAdminSession,
      signOut,
    }),
    [user, loading, token, signIn, signInWithSession, clearAdminSession, signOut],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth debe usarse dentro de AuthProvider');
  }
  return ctx;
}