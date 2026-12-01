# Matriz QA Integrada de Seguridad y Flujos Web (`M-AUD-03 + M-AUD-07`)

> **Responsable:** Marco (`Techmo0808`) · **Fecha:** 01/12/2026  
> **Alcance:** Verificación integrada de identidad, autorización RBAC (`401`/`403`), selección obligatoria de sede para `admin`, integridad de precios/devoluciones, IDOR multisede, impresión segura y CSP en `frontend/`.  
> **Relación con auditoría:** cubre `AUD3-SEG-004`, `007`, `009`, `010`, `014`, `015`, `016`, `033`, `035`, `038`, `040`, `043` y `AUD3-FUN-001`, `009`, `010`, `012`, `014`.

---

## 1. Matriz de Acceso por Rol y Ruta Web (`401` / `403`)

| Ruta Web | Roles permitidos (`ProtectedRoute`) | Sin sesión (`401`) | Rol no autorizado (ej. `cliente` o `tienda` en `/personal`) | Verificación |
| :--- | :--- | :--- | :--- | :--- |
| `/login` | Pública | Renderiza login | Redirige según rol tras autenticar | Verificado en código (`routes/index.tsx`) |
| `/dashboard` | `admin`, `tienda`, `inventario` | Redirige a `/login` | Redirige a `/reconocimiento` (`cliente`) o bloquea | Verificado en código |
| `/reconocimiento` | `cliente` | Redirige a `/login` | Bloqueado para roles internos | Verificado en código |
| `/inventario` | `admin`, `inventario` | Redirige a `/login` | `tienda` y `cliente` bloqueados (`M-AUD-06`) | Verificado en código |
| `/inventario/:id` | `admin`, `tienda`, `inventario` | Redirige a `/login` | `cliente` bloqueado | Verificado en código |
| `/busqueda-imagen` | `admin`, `tienda`, `inventario` | Redirige a `/login` | Navegación `<Link>` a `/inventario/:id` conserva sesión (`M-AUD-02`) | Verificado en código (`SearchByImagePage.tsx`) |
| `/personal`, `/asistencia`, `/asistencia/dashboard` | `admin` | Redirige a `/login` | `tienda`, `inventario`, `cliente` bloqueados | Verificado en código |
| `/precios`, `/costos` | `admin` | Redirige a `/login` | `tienda`, `inventario`, `cliente` bloqueados | Verificado en código |
| `/movimientos` | `admin`, `inventario` | Redirige a `/login` | `tienda`, `cliente` bloqueados | Verificado en código |
| `/ventas`, `/ventas/:id/editar`, `/ventas-mayor`, `/ventas-historial`, `/devoluciones`, `/reportes` | `admin`, `tienda` | Redirige a `/login` | `inventario` y `cliente` bloqueados | Verificado en código |
| `/solicitudes` | `admin`, `tienda`, `inventario` | Redirige a `/login` | `cliente` bloqueado | Verificado en código |

---

## 2. Casos QA de Seguridad y Negocio

| ID Caso | Escenario de Prueba | Entrada / Acción | Resultado Esperado | Estado / Evidencia |
| :--- | :--- | :--- | :--- | :--- |
| **QA-WEB-01** | Expiración / revocación de sesión (`401`) | Enviar request con token expirado o usuario con `activo = false` / `tokenVersion` desactualizado | Backend devuelve `401`; `apiClient` limpia `auth_token` y `auth_user` y redirige a `/login`. | **Aprobado en código** (`client.ts` + `jwt.strategy.ts`) |
| **QA-WEB-02** | Petición a origen externo desde `apiClient` | Llamar `apiClient('https://evil.example/steal')` | `apiClient` valida origen contra `API_BASE_URL` y rechaza con `ApiError(400, 'Origen de API no permitido')` sin enviar Bearer. | **Aprobado en código** (`client.ts`) |
| **QA-WEB-03** | Timeout de red en `apiClient` | Simular backend colgado (> 30 s) | `AbortSignal.timeout(30_000)` cancela y lanza `ApiError(408)`; fallo de red devuelve `status: 0` (no `500`). | **Aprobado en código** (`client.ts`) |
| **QA-WEB-04** | Enlace interno desde Búsqueda por Imagen | Subir foto, buscar y pulsar "Ver" en resultado | Navega vía `<Link to="/inventario/:id">` sin recarga de página ni pérdida de sesión en `AuthProvider`. | **Aprobado en código** (`SearchByImagePage.tsx`) |
| **QA-WEB-05** | XSS en Nota de Venta e Impresión de Reportes | Cliente o producto con `<script>alert(1)</script>` o `<img src=x onerror=alert(1)>` | Backend `notaVenta()` y frontend `ReportesPage` escapan HTML (`&lt;script&gt;`); `printHtmlSafely()` imprime en `<iframe sandbox="allow-modals allow-same-origin">` sin `document.write`. | **Aprobado en unit test** (`sales.service.spec.ts` + `safePrint.ts`) |
| **QA-WEB-06** | Cabeceras de seguridad y CSP en Vercel | Inspeccionar cabeceras HTTP en `vercel.json` | Incluye `Content-Security-Policy` (`object-src 'none'`, `frame-ancestors 'none'`, `frame-src 'self'`), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`. | **Aprobado en configuración** (`frontend/vercel.json`) |
| **QA-WEB-07** | Admin sin sede en POS y Venta Mayor | Usuario `admin` (`tiendaId = null`) intenta vender sin seleccionar tienda | Selector `Sede de venta *` obligatorio; stock mostrado es `0` hasta elegir sede; envío bloqueado con toast si no hay sede; no cae silenciosamente en ubicación `1`. | **Aprobado en código** (`SalesPage.tsx`, `VentaMayorPage.tsx`) |
| **QA-WEB-08** | Manipulación de precios en venta (`SEG-004`) | Enviar `POST /api/sales` con `precio: 0.01` por debajo del catálogo | Backend recalcula/valida precio autorizado en servidor y rechaza montos no autorizados. | **Aprobado en backend (`H5`)** (`sales.service.ts`) |
| **QA-WEB-09** | Devoluciones acumuladas (`SEG-009`) | Devolver más unidades que las vendidas sumando devoluciones previas del mismo `saleItemId` | Backend valida suma histórica dentro de transacción con bloqueo y rechaza exceso. | **Aprobado en backend (`H5`)** (`devoluciones.service.ts`) |
| **QA-WEB-10** | IDOR multisede en ventas y movimientos (`SEG-015`, `SEG-033`) | Usuario `tienda` intenta consultar/editar venta o movimiento de otra sucursal | Backend filtra por `user.tiendaId` y responde `403` / `404` según corresponda. | **Aprobado en backend (`H5` + fix `movimientos.service.ts`)** |

---

## 3. Evidencia de Verificación Automatizada

Ejecutado tras el merge de `H5` y la consolidación de las tareas de Marco:
- **Frontend:** `npm --prefix frontend run lint` (`oxlint`: **0 errores, 0 advertencias** en 100 archivos) y `npm --prefix frontend run build` (`tsc -b && vite build`: **exitoso**).
- **Backend:** `npm --prefix backend run build` (`nest build`: **0 errores**), `npm --prefix backend run lint` (`eslint`: **0 errores**), `npm --prefix backend test` (`jest`: **9 suites, 103 tests pasados**).
