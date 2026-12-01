# Resumen de tareas Brian (B-AUD)

## Resumen ejecutivo

Se implementaron y verificaron las **8 tareas asignadas a Brian** del plan `docs/auditoria-seguridad.md` (Oleadas 1, 2 y 3). El objetivo fue cerrar hallazgos de seguridad, consistencia de datos y hardening del backend, manteniendo la compatibilidad con el proyecto.

**Estado de verificación (01/12/2026):**

| Verificación | Resultado |
|---|---|
| Backend `npm run build` | OK |
| Backend `npm test -- --runInBand` | OK — 8 suites, 100 tests |
| Backend `npm run lint` | 0 errores, 8 warnings `@typescript-eslint/no-unsafe-argument` por `@Body() any` |
| Frontend `npm run build` | OK |
| Mobile `npx tsc --noEmit` | OK |

---

## Cambios realizados en esta sesión

Además de la verificación, se hicieron ajustes pendientes para dejar el trabajo coherente:

1. **Consentimiento biométrico en móvil** (`mobile/src/api/users.ts`)
   - El backend exige `aceptaConsentimiento=true` al registrar rostro.
   - Se agregó `form.append('aceptaConsentimiento', 'true')` en `registrarRostro`, ya que la pantalla solo permite enviar cuando el usuario marcó el consentimiento.

2. **Sede fija para terminal de asistencia** (`backend/src/attendance/attendance.service.ts`)
   - Se reforzó la regla: una sesión `scope === 'terminal'` solo puede marcar en su propia `tiendaId`.
   - Si la terminal intenta marcar otra sede, responde `403 Forbidden`.
   - Se añadió `tiendaId` a `AttendanceActor`.

3. **Hash SHA-256 de SCRFD** (`backend/scripts/ensure-arcface-model.mjs`)
   - Se fijó el hash real del modelo `scrfd_2.5g_bnkps.onnx` descargado de HuggingFace.
   - Hash verificado: `3f1ac54e769cb5fd76eda11ac3c088eed78d1f51a935a839d04d49b0e770219e`.
   - En producción, un hash distinto aborta el arranque del modelo.

4. **Migración SQL** (`backend/sql/seguridad-auditoria.sql`)
   - Se creó script idempotente para desplegar con `DB_SYNC=false`.
   - Incluye columnas nuevas, tabla `terminal_sessions`, tabla `auditoria` y conversión de montos `float -> numeric`.

5. **Documentación** (`docs/entornos.md`, `docs/api.md`)
   - Se documentaron `CORS_ORIGINS`, `JWT_SECRET` obligatorio/fuerte, `DB_SYNC=false` en prod, `FACTURAS_BUCKET`, `SCRFD_MODEL/SCRFD_MODEL_SHA256`.
   - Se agregó endpoint `GET /costos/facturas/:id/archivo` y sección de `/terminal/sessions`.

---

## Tareas B-AUD resueltas

### B-AUD-01 — Configuración segura, JWT y arranque (Oleada 1)

**Problema:** secretos débiles o por defecto, CORS abierto, login sin límite, tokens válidos para usuarios dados de baja y sincronización de esquema riesgosa en producción.

**Qué se hizo:**
- `JWT_SECRET` obligatorio en producción; debe tener ≥32 caracteres y no ser el valor de ejemplo.
- `CORS_ORIGINS` obligatorio en producción; solo se permiten orígenes configurados.
- `DB_SYNC` por defecto `false`; solo se activa explícitamente en desarrollo/controlado.
- Helmet habilitado para cabeceras HTTP seguras.
- Throttle en login: 10 intentos por minuto.
- `/auth/me` valida que el usuario exista y esté activo en BD; si no, responde `401`.
- JWT incluye `tokenVersion`; la estrategia valida el usuario actual en BD.
- `seed.ts` protegido para no ejecutarse accidentalmente en producción.

**Archivos clave:** `backend/src/common/env.ts`, `backend/src/auth/*`, `backend/src/app.module.ts`, `backend/src/main.ts`, `backend/src/seed.ts`.

---

### B-AUD-03 — Sesión de terminal de mínimo privilegio (Oleada 2)

**Problema:** el kiosco/tablet de asistencia podía depender de un usuario con más permisos de los necesarios.

**Qué se hizo:**
- Se creó la entidad `TerminalSession` y el módulo `terminal`.
- Endpoints admin: `GET /terminal/sessions`, `POST /terminal/sessions`, `DELETE /terminal/sessions/:id`.
- La sesión queda fijada a una sede (`locationId`) y puede revocarse.
- El token de terminal tiene alcance limitado (`scope: terminal`) y no accede a rutas admin.
- En asistencia, el actor terminal solo puede marcar en su propia sede.

**Archivos clave:** `backend/src/entities/terminal-session.entity.ts`, `backend/src/terminal/*`, `backend/src/auth/jwt.strategy.ts`, `backend/src/attendance/attendance.service.ts`.

---

### B-AUD-04 — Asistencia auditable y consentimiento biométrico (Oleada 2)

**Problema:** el marcaje podía confundir camino biométrico/manual, no validar bien sede/motivo, usar fecha local del servidor y no dejar consentimiento biométrico claro.

**Qué se hizo:**
- El camino biométrico **no acepta** `usuarioId`. Si llega `usuarioId`, se trata como marcaje manual.
- Marcaje manual exige: `manual=true`, actor admin, `motivo` con al menos 5 caracteres y pertenencia del usuario a la sede.
- Se validó que el `locationId` exista y que el usuario pertenezca a la sede cuando corresponde.
- Fechas de asistencia calculadas con zona horaria `America/La_Paz` (`rangoDiaBolivia`, `inicioDiaBolivia`, `finDiaBolivia`).
- Registro facial exige consentimiento explícito versionado (`CONSENTIMIENTO_VERSION = v1-2026-11`).
- Se guardan `faceConsentVersion` y `faceConsentAt` en el usuario.
- Al eliminar un usuario, se borra su foto/objeto facial del bucket.

**Archivos clave:** `backend/src/attendance/*`, `backend/src/common/fecha-bolivia.ts`, `backend/src/users/users.service.ts`, `backend/src/users/users.controller.ts`, `backend/src/common/constants.ts`.

---

### B-AUD-06 — Stock transaccional y auditoría (Oleada 2)

**Problema:** ventas, movimientos, solicitudes, devoluciones y ajustes de stock podían dejar estados parciales o chocar por concurrencia.

**Qué se hizo:**
- Operaciones críticas envueltas en transacciones TypeORM usando el mismo `EntityManager`.
- Ajustes de stock usan bloqueo pesimista (`pessimistic_write`) cuando aplica.
- Se creó entidad `Auditoria` para registrar ajustes sensibles.
- `ProductsService.ajustarStockManual` registra auditoría con actor, entidad, antes/después y motivo.
- Ventas, movimientos, solicitudes y devoluciones actualizan stock de forma consistente dentro de la transacción.

**Archivos clave:** `backend/src/entities/auditoria.entity.ts`, `backend/src/products/products.service.ts`, `backend/src/sales/sales.service.ts`, `backend/src/movimientos/movimientos.service.ts`, `backend/src/solicitudes/solicitudes.service.ts`, `backend/src/devoluciones/devoluciones.service.ts`.

---

### B-AUD-07 — Precios y devoluciones consistentes (Oleada 2)

**Problema:** montos en `float` pueden perder precisión; precios/devoluciones podían ser manipulados desde cliente.

**Qué se hizo:**
- Columnas monetarias cambiadas a `numeric` con `numericTransformer` para convertir el string de Postgres a number en la app.
- Precio de venta validado en servidor: se compara contra catálogo/costo con reglas de margen/tolerancia.
- Constantes: `MARGEN_MINIMO_VENTA = 1.15`, `TOLERANCIA_PRECIO_CLIENTE = 0.15`.
- Devoluciones validan monto máximo, suma histórica acumulada y método coherente con pagos.
- Excepciones administrativas quedan controladas/auditables según la regla de negocio.

**Archivos clave:** `backend/src/common/numeric-transformer.ts`, `backend/src/entities/sale.entity.ts`, `sale-item.entity.ts`, `payment.entity.ts`, `devolucion.entity.ts`, `factura.entity.ts`, `backend/src/sales/sales.service.ts`, `backend/src/devoluciones/devoluciones.service.ts`, `backend/src/common/constants.ts`.

---

### B-AUD-08 — Autorización multisede y mínimo privilegio (Oleada 2)

**Problema:** usuarios podían consultar o modificar datos fuera de su sede o acceder a información financiera sensible.

**Qué se hizo:**
- `SalesService.findOne` y `notaVenta` validan alcance por usuario/sede.
- `MovimientosService.findAll` filtra por sede según el usuario.
- `DevolucionesService.findAll` y `findSales` filtran por sede; `update` valida sede original.
- Costos y precios restringidos a `@Roles('admin')`.
- `GET /reportes/dashboard` restringido a admin.
- Se evitó exponer datos fuera del alcance del rol/sede.

**Archivos clave:** `backend/src/sales/*`, `backend/src/movimientos/*`, `backend/src/devoluciones/*`, `backend/src/costos/costos.controller.ts`, `backend/src/precios/precios.controller.ts`, `backend/src/reportes/reportes.controller.ts`.

---

### B-AUD-09 — Uploads, DTOs, paginación y hardening (Oleada 3)

**Problema:** archivos falsos/grandes, datos sin validar, riesgo de dejar el sistema sin admin, facturas accesibles de forma insegura y listados sin paginación.

**Qué se hizo:**
- Validación real de imágenes con `sharp`; Excel validado por firma `PK\x03\x04` y límites.
- DTOs con `class-validator`/`class-transformer` (ej. `LoginDto`, `CreateSaleDto` y DTOs anidados).
- Paginación opcional en `GET /products`: con `limit/offset` devuelve `{items,total,limit,offset}`; sin ellos mantiene array para compatibilidad.
- Regla de último admin activo: no permite desactivar/eliminar/cambiar rol si dejaría el sistema sin admin.
- Facturas de costos se almacenan en bucket privado `facturas` de Supabase.
- `GET /costos/facturas/:id/archivo` genera URL firmada de 10 minutos; acceso controlado por rol.
- Se elimina el objeto de factura al borrar el registro.

**Archivos clave:** `backend/src/common/image-upload.ts`, `backend/src/products/*`, `backend/src/sales/*`, `backend/src/users/*`, `backend/src/costos/*`, `backend/src/auth/dto/login.dto.ts`.

---

### B-AUD-10 — Modelos verificados, cuotas y calibración (Oleada 3)

**Problema:** modelos ONNX sin verificación de integridad, riesgo de abuso en reconocimiento de autopartes y falta de documentación de calibración/licencias.

**Qué se hizo:**
- `ensure-arcface-model.mjs` verifica SHA-256 de ArcFace y SCRFD antes de usar el modelo.
- En producción, si falta hash o no coincide, el arranque/modelo falla de forma segura.
- Cuotas por usuario en reconocimiento de autopartes: **30/minuto y 300/día** (en memoria).
- Se creó `docs/calibracion-facial.md` con notas de FAR/FRR, licencias, domain shift y limitaciones.
- Constantes/estado facial exponen información útil para diagnóstico controlado.

**Archivos clave:** `backend/scripts/ensure-arcface-model.mjs`, `backend/src/part-recognition/*`, `docs/calibracion-facial.md`, `backend/src/face/*`.

---

## Archivos importantes creados o tocados

- `backend/sql/seguridad-auditoria.sql` — migración para despliegue con `DB_SYNC=false`.
- `docs/calibracion-facial.md` — calibración facial, licencias y limitaciones.
- `docs/entornos.md` — variables de entorno y configuración de seguridad/modelos/buckets.
- `docs/api.md` — endpoints de terminal y descarga firmada de facturas.
- `backend/src/common/env.ts` — validación de entorno/JWT/CORS/DB_SYNC.
- `backend/src/common/fecha-bolivia.ts` — fechas en zona horaria Bolivia.
- `backend/src/common/image-upload.ts` — validación de imagen/Excel y límites.
- `backend/src/common/numeric-transformer.ts` — conversión segura de `numeric`.
- `backend/src/entities/auditoria.entity.ts` — auditoría de cambios sensibles.
- `backend/src/entities/terminal-session.entity.ts` — sesiones de terminal.
- `backend/src/attendance/*` — reglas de marcaje manual/biométrico y sede.
- `backend/src/users/*` — consentimiento, último admin, limpieza de foto facial.
- `backend/src/costos/*` — facturas en bucket privado y URL firmada.
- `mobile/src/api/users.ts` — envío de consentimiento biométrico.

---

## Pendientes antes de producción

1. **Aplicar migración SQL**
   - Ejecutar `backend/sql/seguridad-auditoria.sql` con la app detenida y `DB_SYNC=false`.
   - Cubre nuevas tablas/columnas y conversión `float -> numeric`.

2. **Configurar entorno de producción**
   - `JWT_SECRET` fuerte (≥32 chars, no valor de ejemplo).
   - `CORS_ORIGINS` con orígenes reales.
   - `DB_SYNC=false`.
   - `SUPABASE_KEY` como `service_role`.
   - Buckets privados existentes: `faces` y `facturas`.

3. **Calibración biométrica real**
   - Medir FAR/FRR con rostros reales.
   - El umbral `0.8` es la política actual; puede ajustarse por `UMBRAL_CONFIANZA_FACIAL` según evidencia.

4. **Cuotas de autopartes en memoria**
   - La cuota 30/min y 300/día por usuario está en memoria del proceso.
   - Si se escala a varias instancias, mover a Redis/almacén compartido.

5. **Impacto en frontend por permisos**
   - `costos`, `precios` y `reportes/dashboard` quedaron solo para admin.
   - Revisar pantallas de tienda/inventario que consuman esos endpoints.

6. **Cierre formal de auditoría**
   - Actualizar el estado de hallazgos en `docs/auditoria-seguridad.md` solo cuando haya evidencia de revisión/pruebas/despliegue.

---

## Riesgos / notas técnicas

- **Warnings de lint:** no bloquean build; son `any` en bodies de algunos controllers. Se pueden eliminar tipando DTOs.
- **Dinero en numeric:** Postgres devuelve `numeric` como string; por eso existe `numericTransformer`. Revisar cálculos que asuman float nativo.
- **Terminal:** el token de terminal debe tratarse como credencial sensible; revocar sesiones al perder una tablet.
- **Facturas privadas:** no exponer `SUPABASE_KEY` en frontend/móvil; usar solo URL firmada emitida por backend.
- **Modelos ONNX:** no versionar pesos; el script los descarga/verifica. En prod, un hash incorrecto debe considerarse incidente de integridad.
