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
import { login as apiLogin, me as apiMe } from '../api/auth';
import { setOnUnauthorized } from '../api/client';
import { saveToken, getToken, deleteToken } from '../storage/token';
import { getTiqueadorActivo } from '../storage/terminal';

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  token: string | null;
  signIn: (email: string, password: string) => Promise<void>;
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
        // La app móvil arranca en el login: no se restaura la sesión guardada.
        // La única excepción es el modo tiqueador (R9): la tablet del mostrador
        // debe volver directo al marcaje al reiniciar, porque su token de admin
        // es el que permite marcar y nadie va a hacer login de nuevo ahí.
        const enTiqueador = await getTiqueadorActivo();
        if (!enTiqueador) {
          await deleteToken();
          return;
        }
        const storedToken = await getToken();
        if (storedToken && active) {
          try {
            // Timeout de 5s para no congelar la pantalla de inicio si el backend tarda en despertar
            const userData = await Promise.race([
              apiMe(storedToken),
              new Promise<never>((_, reject) =>
                setTimeout(() => reject(new Error('Timeout de sesión')), 5000),
              ),
            ]);
            if (active) {
              setUser(userData);
              setTokenState(storedToken);
            }
          } catch {
            // Si el token expiró o falló la verificación rápida, limpiamos
            await deleteToken();
          }
        }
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

  const signOut = useCallback(async () => {
    await deleteToken();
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
    () => ({ user, loading, token, signIn, signOut }),
    [user, loading, token, signIn, signOut],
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