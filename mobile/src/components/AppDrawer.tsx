import { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { DrawerContentScrollView, type DrawerContentComponentProps } from '@react-navigation/drawer';
import { DrawerActions } from '@react-navigation/native';
import { useAuth } from '../context/AuthContext';
import { useTiqueador } from '../context/TiqueadorContext';
import { crearSesionTerminal } from '../api/terminal';
import {
  getTerminal,
  saveTerminalSession,
  setTiqueadorAdminEmail,
} from '../storage/terminal';
import AdminPasswordGate from './AdminPasswordGate';
import {
  colors,
  space,
  radius,
  fontFamily,
  fontSize,
  iconSize,
  a11y,
} from '../theme';
import Ionicons from '@expo/vector-icons/Ionicons';

type IoniconsName = React.ComponentProps<typeof Ionicons>['name'];

interface NavItem {
  label: string;
  icon: IoniconsName;
  route: string;
}

const adminItems: NavItem[] = [
  { label: 'Dashboard', icon: 'home', route: 'AdminDashboard' },
  { label: 'Inventario', icon: 'cube', route: 'Inventario' },
  { label: 'Ventas', icon: 'cash', route: 'Sales' },
  { label: 'Ventas por Mayor', icon: 'briefcase', route: 'VentaMayor' },
  { label: 'Historial Ventas', icon: 'receipt', route: 'SalesHistory' },
  { label: 'Devoluciones', icon: 'refresh', route: 'Devoluciones' },
  { label: 'Solicitudes', icon: 'document-text', route: 'Solicitudes' },
  { label: 'Reportes', icon: 'stats-chart', route: 'Reportes' },
  // Una sola entrada para las dos formas de buscar producto (código de barras o
  // imagen); `BuscarProductoScreen` las separa en pestañas.
  { label: 'Buscar Producto', icon: 'search', route: 'BuscarProducto' },
  // Asistencia: el marcaje lo cubre el Tiqueador (abajo, en modo kiosco), así
  // que en el drawer solo quedan las labores de administración. El marcaje
  // manual (`Attendance`) se quitó de acá: `AttendanceController` es solo
  // admin, pero repetía el mismo camino que el tiqueador.
  { label: 'Historial Asistencia', icon: 'time', route: 'AttendanceHistory' },
  // Solo admin: `POST /users/face/register` hereda el `@Roles('admin')` de la clase en
  // `users.controller.ts`, así que en los otros roles la pantalla solo daría 403.
  { label: 'Registro Facial', icon: 'person-add', route: 'FaceRegister' },
];

const tiendaItems: NavItem[] = [
  { label: 'Dashboard', icon: 'home', route: 'TiendaDashboard' },
  { label: 'Catálogo e Inventario', icon: 'cube', route: 'Inventario' },
  { label: 'Punto de Venta', icon: 'cash', route: 'Sales' },
  { label: 'Ventas por Mayor', icon: 'briefcase', route: 'VentaMayor' },
  { label: 'Historial Ventas', icon: 'receipt', route: 'SalesHistory' },
  { label: 'Devoluciones', icon: 'refresh', route: 'Devoluciones' },
  { label: 'Solicitudes', icon: 'document-text', route: 'Solicitudes' },
  { label: 'Reportes', icon: 'stats-chart', route: 'Reportes' },
  { label: 'Buscar Producto', icon: 'search', route: 'BuscarProducto' },
];

const inventarioItems: NavItem[] = [
  { label: 'Dashboard', icon: 'home', route: 'InventarioDashboard' },
  { label: 'Inventario Físico', icon: 'cube', route: 'Inventario' },
  { label: 'Solicitudes', icon: 'document-text', route: 'Solicitudes' },
  { label: 'Reportes', icon: 'stats-chart', route: 'Reportes' },
  { label: 'Buscar Producto', icon: 'search', route: 'BuscarProducto' },
];

const clienteItems: NavItem[] = [
  { label: 'Reconocimiento IA', icon: 'scan', route: 'PartRecognition' },
];

const roleLabels: Record<string, string> = {
  admin: 'Administrador',
  tienda: 'Vendedor de Tienda',
  inventario: 'Encargado de Inventario',
  cliente: 'Cliente',
};

const roleColors: Record<string, string> = {
  admin: colors.primary,
  tienda: colors.emerald,
  inventario: colors.warning,
  cliente: colors.primaryStrong,
};

export default function AppDrawer(props: DrawerContentComponentProps) {
  const { user, clearAdminSession, signOut } = useAuth();
  const { entrar } = useTiqueador();
  const { state, navigation } = props;
  const activeRoute = state.routes[state.index]?.name;
  const [showLogoutModal, setShowLogoutModal] = useState(false);
  const [pidiendoTiqueador, setPidiendoTiqueador] = useState(false);

  const items =
    user?.rol === 'admin'
      ? adminItems
      : user?.rol === 'tienda'
        ? tiendaItems
        : user?.rol === 'inventario'
          ? inventarioItems
          : clienteItems;

  const handleNav = (route: string) => {
    // Con `drawerType: 'front'` el panel queda superpuesto a la escena, y en React
    // Navigation 7 el drawer NO se cierra solo al cambiar de ruta: el autocierre del
    // navigator solo ocurre con el gesto/botón de back. Hay que cerrarlo a mano, y antes
    // de navegar para que la pantalla destino no asome detrás del panel.
    navigation.dispatch(DrawerActions.closeDrawer());
    navigation.navigate(route);
  };

  return (
    <View style={styles.container}>
      <DrawerContentScrollView
        {...props}
        showsVerticalScrollIndicator={false}
      >
        {/* Sin contentContainerStyle propio: `DrawerContentScrollView` aplica
            por defecto `paddingTop: 12 + insets.top`, que es lo que separa el
            encabezado de usuario de la barra de estado. Antes había un
            `paddingTop: 0` acá que lo pisaba y el avatar quedaba bajo el reloj. */}
        {/* User Header */}
        <View style={styles.userHeader}>
          <View style={[styles.avatar, { backgroundColor: roleColors[user?.rol || 'admin'] + '22' }]}>
            <Text style={[styles.avatarText, { color: roleColors[user?.rol || 'admin'] }]}>
              {user?.nombre?.charAt(0)?.toUpperCase() || 'U'}
            </Text>
          </View>
          <View style={styles.userInfo}>
            <Text style={styles.userName}>{user?.nombre || 'Usuario'}</Text>
            <Text style={[styles.userRole, { color: roleColors[user?.rol || 'admin'] }]}>
              {roleLabels[user?.rol || 'admin']}
            </Text>
            {user?.rol !== 'admin' && user?.tienda?.nombre && (
              <Text style={styles.userStore}>{user.tienda.nombre}</Text>
            )}
          </View>
        </View>

        <View style={styles.divider} />

        {/* Nav Items */}
        <View style={styles.navSection}>
          {items.map((item) => {
            const isActive = activeRoute === item.route;
            return (
              <Pressable
                key={item.route}
                style={({ pressed }) => [
                  styles.navItem,
                  isActive && styles.navItemActive,
                  pressed && { opacity: 0.7 },
                ]}
                onPress={() => handleNav(item.route)}
                accessibilityRole={a11y.button}
                accessibilityLabel={item.label}
              >
                <Ionicons
                  name={isActive ? item.icon : (item.icon.replace(/-outline$/, '') + '-outline') as IoniconsName}
                  size={iconSize.md}
                  color={isActive ? colors.primary : colors.textMuted}
                />
                <Text style={[styles.navLabel, isActive && styles.navLabelActive]}>
                  {item.label}
                </Text>
                {isActive && <View style={styles.activeIndicator} />}
              </Pressable>
            );
          })}

          {/* Modo tiqueador (tarea R9): convierte la tablet de la tienda en un
              kiosk de marcaje. No navega a ninguna ruta — entra al modo(context),
              no a una pantalla — y por eso va fuera de `items`: no se marca activo
              ni navega, solo abre el pedido de contraseña. */}
          {user?.rol === 'admin' ? (
            <Pressable
              style={({ pressed }) => [styles.navItem, pressed && { opacity: 0.7 }]}
              onPress={() => {
                navigation.dispatch(DrawerActions.closeDrawer());
                setPidiendoTiqueador(true);
              }}
              accessibilityRole={a11y.button}
              accessibilityLabel="Tiqueador"
              accessibilityHint="Abre el modo de marcado de asistencia de esta tablet"
            >
              <Ionicons
                name="finger-print-outline"
                size={iconSize.md}
                color={colors.textMuted}
              />
              <Text style={styles.navLabel}>Tiqueador</Text>
            </Pressable>
          ) : null}
        </View>
      </DrawerContentScrollView>

      {/* Logout Footer */}
      <View style={styles.footer}>
        <View style={styles.divider} />
        <Pressable
          style={({ pressed }) => [styles.logoutBtn, pressed && { opacity: 0.7 }]}
          onPress={() => setShowLogoutModal(true)}
          accessibilityRole={a11y.button}
          accessibilityLabel="Cerrar sesión"
        >
          <Ionicons name="log-out" size={iconSize.md} color={colors.danger} />
          <Text style={styles.logoutText}>Cerrar Sesión</Text>
        </Pressable>
      </View>

      {/* Modo tiqueador: se entra con la contraseña del administrador. La tablet
          queda con una sola pantalla de marcaje y sin acceso al resto de la app. */}
      <AdminPasswordGate
        visible={pidiendoTiqueador}
        motivo="La tablet queda en modo tiqueador: solo se puede marcar asistencia. Para volver a la aplicación completa hay que pedir la contraseña otra vez."
        confirmar="Entrar al tiqueador"
        onCancel={() => setPidiendoTiqueador(false)}
        onSuccess={async (adminToken, adminUser) => {
          const terminal = await getTerminal();
          if (terminal) {
            const sesion = await crearSesionTerminal(
              {
                locationId: terminal.tiendaId,
                etiqueta: terminal.tiendaNombre,
              },
              adminToken,
            );
            await saveTerminalSession({
              id: sesion.id,
              token: sesion.token,
              locationId: sesion.locationId,
              locationNombre: sesion.locationNombre,
              adminEmail: adminUser.email,
              creadoEn: new Date().toISOString(),
            });
          }
          await setTiqueadorAdminEmail(adminUser.email);
          await clearAdminSession();
          setPidiendoTiqueador(false);
          entrar();
        }}
      />

      {/* Confirm Logout Modal */}
      <Modal visible={showLogoutModal} transparent animationType="fade">        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.modalIconWrap}>
              <Ionicons name="log-out" size={28} color={colors.danger} />
            </View>
            <Text style={styles.modalTitle}>Cerrar sesión</Text>
            <Text style={styles.modalBody}>
              ¿Seguro que deseas cerrar sesión como {user?.nombre || 'Usuario'}?
            </Text>
            <View style={styles.modalActions}>
              <Pressable
                style={styles.modalCancelBtn}
                onPress={() => setShowLogoutModal(false)}
              >
                <Text style={styles.modalCancelText}>Cancelar</Text>
              </Pressable>
              <Pressable
                style={styles.modalConfirmBtn}
                onPress={() => {
                  setShowLogoutModal(false);
                  signOut();
                }}
              >
                <Text style={styles.modalConfirmText}>Cerrar sesión</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.bg,
  },

  // User header
  userHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingHorizontal: space.lg,
    paddingVertical: space.xl,
    backgroundColor: colors.card,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  avatar: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    fontSize: fontSize.title,
    fontFamily: fontFamily.sansBold,
  },
  userInfo: {
    flex: 1,
    gap: 2,
  },
  userName: {
    fontSize: fontSize.bodyStrong,
    fontFamily: fontFamily.sansSemiBold,
    color: colors.text,
  },
  userRole: {
    fontSize: fontSize.caption,
    fontFamily: fontFamily.sansSemiBold,
  },
  userStore: {
    fontSize: fontSize.caption,
    fontFamily: fontFamily.sans,
    color: colors.textMuted,
    marginTop: 1,
  },

  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
    marginVertical: space.sm,
  },

  // Nav section
  navSection: {
    paddingHorizontal: space.sm,
    paddingVertical: space.sm,
  },
  navItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    borderRadius: radius.md,
    marginBottom: 2,
    position: 'relative',
  },
  navItemActive: {
    backgroundColor: colors.primarySoft,
  },
  navLabel: {
    fontSize: fontSize.body,
    fontFamily: fontFamily.sans,
    color: colors.textMuted,
    flex: 1,
  },
  navLabelActive: {
    fontFamily: fontFamily.sansSemiBold,
    color: colors.primary,
  },
  activeIndicator: {
    position: 'absolute',
    left: 0,
    top: '20%',
    bottom: '20%',
    width: 3,
    borderRadius: 2,
    backgroundColor: colors.primary,
  },

  // Footer
  footer: {
    paddingBottom: space.lg,
  },
  logoutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    marginHorizontal: space.sm,
    borderRadius: radius.md,
    marginTop: space.xs,
  },
  logoutText: {
    fontSize: fontSize.body,
    fontFamily: fontFamily.sansSemiBold,
    color: colors.danger,
  },

  // Modal
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: space.xl,
  },
  modalCard: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    padding: space['2xl'],
    width: '100%',
    maxWidth: 340,
    alignItems: 'center',
    gap: space.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  modalIconWrap: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.crimsonSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalTitle: {
    fontSize: fontSize.headline,
    fontFamily: fontFamily.sansSemiBold,
    color: colors.text,
  },
  modalBody: {
    fontSize: fontSize.body,
    fontFamily: fontFamily.sans,
    color: colors.textMuted,
    textAlign: 'center',
  },
  modalActions: {
    flexDirection: 'row',
    gap: space.sm,
    marginTop: space.sm,
    width: '100%',
  },
  modalCancelBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
  },
  modalCancelText: {
    fontSize: fontSize.body,
    fontFamily: fontFamily.sansSemiBold,
    color: colors.text,
  },
  modalConfirmBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    borderRadius: radius.md,
    backgroundColor: colors.danger,
  },
  modalConfirmText: {
    fontSize: fontSize.body,
    fontFamily: fontFamily.sansSemiBold,
    color: colors.white,
  },
});
