import { Routes, Route, Navigate } from 'react-router-dom';
import { MainLayout } from '../layouts/MainLayout';
import { ProtectedRoute } from './ProtectedRoute';
import { LoginPage } from '../pages/auth/LoginPage';
import { DashboardPage } from '../pages/dashboard/DashboardPage';
import { NotFoundPage } from '../pages/NotFoundPage';
import { InventoryPage } from '../pages/inventory/InventoryPage';
import { ProductDetailPage } from '../pages/inventory/ProductDetailPage';
import { SalesPage } from '../pages/ventas/SalesPage';
import { DevolucionesPage } from '../pages/ventas/DevolucionesPage';
import { SolicitudesPage } from '../pages/ventas/SolicitudesPage';
import { VentaMayorPage } from '../pages/ventas/VentaMayorPage';
import { HistorialVentasPage } from '../pages/ventas/HistorialVentasPage';
import { MovimientosPage } from '../pages/movimientos/MovimientosPage';
import { CostosPage } from '../pages/costos/CostosPage';
import { PreciosPage } from '../pages/precios/PreciosPage';
import { ReportesPage } from '../pages/reportes/ReportesPage';
import { SearchByImagePage } from '../pages/inventory/SearchByImagePage';
import { PersonalPage } from '../pages/personal/PersonalPage';
import { AttendancePage } from '../pages/attendance/AttendancePage';
import { AttendanceDashboardPage } from '../pages/attendance/AttendanceDashboardPage';
import { RecognitionPage } from '../pages/recognition/RecognitionPage';

export function AppRoutes() {
  return (
    <Routes>
      {/* Ruta pública */}
      <Route path="/login" element={<LoginPage />} />

      {/* Rutas protegidas dentro del MainLayout */}
      <Route
        path="/"
        element={
          <ProtectedRoute>
            <MainLayout />
          </ProtectedRoute>
        }
      >
        <Route index element={<Navigate to="/dashboard" replace />} />
        <Route path="dashboard" element={<ProtectedRoute allowedRoles={['admin', 'tienda', 'inventario']}><DashboardPage /></ProtectedRoute>} />
        <Route path="reconocimiento" element={<ProtectedRoute allowedRoles={['cliente']}><RecognitionPage /></ProtectedRoute>} />

        {/* Módulo de Inventario */}
        <Route
          path="inventario"
          element={
            <ProtectedRoute allowedRoles={['admin', 'inventario']}>
              <InventoryPage />
            </ProtectedRoute>
          }
        />

        <Route
          path="inventario/:id"
          element={
            <ProtectedRoute allowedRoles={['admin', 'tienda', 'inventario']}>
              <ProductDetailPage />
            </ProtectedRoute>
          }
        />

        {/* Módulo de Personal y Registro Facial */}
        <Route
          path="personal"
          element={
            <ProtectedRoute allowedRoles={['admin']}>
              <PersonalPage />
            </ProtectedRoute>
          }
        />

        {/* Módulo de Historial y Dashboard de Asistencia */}
        <Route
          path="asistencia"
          element={
            <ProtectedRoute allowedRoles={['admin']}>
              <AttendancePage />
            </ProtectedRoute>
          }
        />
        <Route
          path="asistencia/dashboard"
          element={
            <ProtectedRoute allowedRoles={['admin']}>
              <AttendanceDashboardPage />
            </ProtectedRoute>
          }
        />

        {/* Módulo de Precios */}
        <Route
          path="precios"
          element={
            <ProtectedRoute allowedRoles={['admin']}>
              <PreciosPage />
            </ProtectedRoute>
          }
        />

        {/* Módulo de Costos */}
        <Route
          path="costos"
          element={
            <ProtectedRoute allowedRoles={['admin']}>
              <CostosPage />
            </ProtectedRoute>
          }
        />

        {/* Módulo de Movimientos */}
        <Route
          path="movimientos"
          element={
            <ProtectedRoute allowedRoles={['admin', 'inventario']}>
              <MovimientosPage />
            </ProtectedRoute>
          }
        />

        {/* Módulo de Reportes (Admin ve todo, Tienda ve sus reportes) */}
        <Route
          path="reportes"
          element={
            <ProtectedRoute allowedRoles={['admin', 'tienda']}>
              <ReportesPage />
            </ProtectedRoute>
          }
        />

        {/* Módulos de Tienda */}
        <Route
          path="ventas"
          element={
            <ProtectedRoute allowedRoles={['admin', 'tienda']}>
              <SalesPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="ventas/:id/editar"
          element={
            <ProtectedRoute allowedRoles={['admin', 'tienda']}>
              <SalesPage />
            </ProtectedRoute>
          }
        />

        <Route
          path="ventas-mayor"
          element={
            <ProtectedRoute allowedRoles={['admin', 'tienda']}>
              <VentaMayorPage />
            </ProtectedRoute>
          }
        />

        <Route
          path="ventas-historial"
          element={
            <ProtectedRoute allowedRoles={['admin', 'tienda']}>
              <HistorialVentasPage />
            </ProtectedRoute>
          }
        />

        <Route
          path="devoluciones"
          element={
            <ProtectedRoute allowedRoles={['admin', 'tienda']}>
              <DevolucionesPage />
            </ProtectedRoute>
          }
        />

        {/* Módulo Conjunto Almacén / Tiendas */}
        <Route
          path="solicitudes"
          element={
            <ProtectedRoute allowedRoles={['admin', 'tienda', 'inventario']}>
              <SolicitudesPage />
            </ProtectedRoute>
          }
        />

        {/* Búsqueda por Imagen */}
        <Route
          path="busqueda-imagen"
          element={
            <ProtectedRoute allowedRoles={['admin', 'tienda', 'inventario']}>
              <SearchByImagePage />
            </ProtectedRoute>
          }
        />

        {/* 404 para subrutas no coincidentes dentro del layout */}
        <Route path="*" element={<NotFoundPage />} />
      </Route>

      {/* 404 global */}
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}
