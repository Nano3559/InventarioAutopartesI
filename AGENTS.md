# AGENTS.md

Sistema de Inventario y Ventas para 7 importadoras de autopartes (**AutoParts Pro / AutoRepuestos PRO**). Proyecto de Programación Avanzada (Unifranz). Implementado como monorepo simple con 3 subproyectos npm independientes (sin workspaces).

Documentación del negocio y plan: `requerimientos.md` (ejercicio), `Plan Hito 3.md` (plan día a día del Hito 3, 29/09 → 06/10/2026 — **códigos de barras + asistencia facial**, ver sección "Hito 3" más abajo), `Documento de Integración Hito 3.md` (referencia técnica previa) y `docs/git-convention.md` (flujo de Git del equipo). Documentación técnica consolidada en `docs/` (`docs/README.md` es el índice; `docs/api.md` se consulta con frecuencia y `docs/arquitectura.md` §3.2 explica el reconocimiento facial del Hito 3).

## Asistentes y skills propios (opencode)

- **Agentes** en `.opencode/agent/`: `backend`, `frontend`, `mobile`, `docs` (subagentes por dominio). Para tareas específicas de un frente, delega al subagente correspondiente.
- **Skills** en `.opencode/skills/`: `verificar-modulo` (correr lint+build antes de cerrar una tarea), `git-convencion` (aplicar ramas/commits/PR según `docs/git-convention.md`) e `impeccable` (diseño/UX de interfaces frontend: audit, polish, critique, layout, animaciones, etc.).
- Los cambios en `.opencode/` requieren reiniciar opencode para tomar efecto.

## Stack implementado

- **Backend:** NestJS 11 + TypeScript + TypeORM + PostgreSQL (`pg`). Auth JWT (Passport), bcryptjs, multer + sharp + Supabase (imágenes), `onnxruntime-node` (ArcFace in-process), `@bwip-js/node` (Code128), `xlsx` (Excel), swagger-free.
- **Frontend web admin/tienda:** React 19 + Vite 8 + TypeScript, `react-router-dom` 7, `lucide-react`. Sin librería de estado/forms/CSS (estilos en CSS plano, context para auth/notificaciones). Desplegado en Vercel.
- **Mobile:** Expo 57 / React Native 0.86. React Navigation (native-stack + drawer), `expo-camera` (escáner de códigos de barras y captura de rostro), expo-secure-store, image/document picker, print/sharing. EAS para builds.

## Estructura

```
backend/    API NestJS (prefijo /api, puerto 3000)
frontend/   SPA React (Vite) para admin y tienda
mobile/     App Expo para admin, tienda, inventario y cliente
ai-service/ Servicio Python independiente para clasificación de autopartes (YOLO11n-cls)
```

Archivos raíz: `Plan Hito 3.md`, `requerimientos.md`, `README.md` y `docs/` (documentación técnica indexada en `docs/README.md`).

### Roles

`admin` | `tienda` | `inventario` (en los requerimientos figura como "encargado de inventario") | `cliente` (solo reconocimiento de autopartes en web y móvil). Definidos en `backend/src/common/constants.ts` y aplicados por JWT/RBAC. En móvil, `cliente` entra a una navegación exclusiva de reconocimiento y cierre de sesión; no ve módulos de inventario ni ventas.

## Reconocimiento de autopartes (módulo independiente)

`ai-service/` usa KaggleHub y el dataset `gpiosenka/car-parts-40-classes` (50 clases verificadas en el checkpoint activo, ver `ai-service/VERIFICATION.md`). Entrenamiento YOLO11n-cls clasificación, nunca detección; `test` queda físicamente fuera del entrenamiento. FastAPI interno (`127.0.0.1:8001`) sirve `/health`, `/predict`, `/model/info` y `/classes`; web y móvil acceden únicamente mediante `/api/part-recognition` en NestJS con rol `cliente`. No reemplaza ArcFace/SCRFD facial, ni la búsqueda por imagen del catálogo. Pesos, dataset y uploads no se versionan. Ver [ai-service/README.md](ai-service/README.md) y [ai-service/VERIFICATION.md](ai-service/VERIFICATION.md). `users.rol` es varchar, asignado por admin; no se aplican roles automáticamente. Python nunca accede a Supabase.

## Hito 3 — en curso (29/09 → 06/10/2026)

Plan día a día en `Plan Hito 3.md` (8 días, 3 personas, 1 tarea diaria por persona). Entrega prioritaria del **día 1 (29/09): flujo completo de código de barras** — etiqueta por producto, cámara del celular, mensaje con la info del producto desde la BD.

**Responsables**
- **Brian** — backend NestJS y despliegue en **Render** (BD en Supabase). IA facial **in-process**.
- **Raul** — app móvil (Expo) y **base de datos en Supabase** (bucket `faces`, ping diario para que el free tier no pause a los 7 días).
- **Marco** — frontend web (Vercel). Nunca bloquea a Brian ni a Raul.

**Decisiones tomadas** (estaban abiertas en `Documento de Integración Hito 3.md`; ese documento quedó desactualizado respecto a estas):

- **Identidad de producto:** Code128 generado por el equipo → `products.codigo`, formato `AP-<id>-<codigoFabrica>`. Etiqueta **solo barras** (`includetext: false`), sin texto legible.
- **Librería de códigos de barras:** `@bwip-js/node` (backend), `@bwip-js/browser` (web); en móvil el escaneo se realiza directamente con `expo-camera` (sin `@bwip-js/react-native`). **No usar `jsbarcode` ni `bwip-js` v3.**
- **Reconocimiento facial:** ArcFace ONNX int8 (**Apache-2.0**, `onnxmodelzoo/arcfaceresnet100-11-int8`) ejecutado **dentro de NestJS con `onnxruntime-node`** — un solo servicio. **No hay microservicio FastAPI**, ni `FACE_SERVICE_URL` / `FACE_API_KEY`.
- **Alineación facial (SCRFD) — por qué ArcFace no distinguía "quién es quién":** el recorte cuadrado **sin alinear** degrada la precisión y hace inalcanzable el umbral 0.8 (con caras sin alinear el coseno "misma persona" ronda 0.28–0.45 y todo marcaba "usuario desconocido"). ArcFace se entrenó con caras **alineadas** (ojos horizontales, centradas, 112×112). Plan: detectar con **SCRFD** (detector de una etapa, familia YOLO, Apache-2.0 — caja + **5 landmarks**) y aplicar el warp de alineación a la plantilla ArcFace 112×112 antes del embedding. **Hecho en el spike** `backend/spike/python/reconocer_rostro.py` (con modo `--registrar` para recalcular embeddings). **Pendiente: portar la alineación a `FaceService` (NestJS) y re-registrar los rostros.** YOLO a secas no alcanza: detecta pero no alinea.
- **Umbral de confianza:** `UMBRAL_CONFIANZA_FACIAL` usa **similitud coseno** (rango típico "misma persona" 0.28–0.45). El negocio lo pide **estricto: 0.8** por defecto (`backend/src/common/constants.ts`): por debajo, `POST /attendance/check` responde `reconocido:false` **sin candidatos** y la app muestra "usuario desconocido, debe registrarse" (no hay selección manual en el camino automático). Es configurable por env `UMBRAL_CONFIANZA_FACIAL` (finito y 0<v≤1; inválido → 0.8): si un registrado sale "desconocido" en buena luz, hay que **bajarlo en el entorno** (Render), no en el código. Se lee en `GET /face/status`.
- **Descartado:** conteo de autopartes con YOLO (ya no es el alcance).
- **Pendiente, sin agendar:** escaneo desde el POS (botón en `SalesScreen` + cámara en modal, decisión ya tomada) y conteo de recepción. El escáner del Hito 3 es **solo de consulta**. Ver "Tarea pendiente" en `Plan Hito 3.md`.
- **Registro facial:** el endpoint asocia un rostro a un usuario **ya creado**, no crea usuarios. Apunta al usuario con **`usuarioId`** (elegido en la app desde la lista de personal sin rostro; un id no tiene homónimos) o, como alternativa, con `nombre` + `apellido` escritos a mano: si no existe nadie con ese nombre, 404. `usuarioId` gana si vienen los dos.

**Ya está listo:** entidades `Product.codigo`, `User` extendida (5 campos) y `Asistencia`; constantes en `backend/src/common/constants.ts`; `backend/sql/hito3.sql`; `AttendanceModule` y `FaceModule` registrados. Las **5 rutas de asistencia** y las 2 de diagnóstico están documentadas en `docs/api.md` §Attendance; la arquitectura del reconocimiento, en `docs/arquitectura.md` §3.2.

**Trampas conocidas** (ver la tabla completa en el plan):
- En Nest, `@Get('by-barcode/:codigo')` debe declararse **antes** de `@Get(':id')`, si no responde 400.
- `npx tsc --noEmit` en `mobile/` requiere `npm install`: `node_modules` puede quedar desactualizado respecto a `package.json`.
- El bucket `faces` es **privado** (URLs firmadas); datos biométricos → consentimiento explícito (Ley 26935 Bolivia).
- Un `.ts` **fuera de `src/`** (ej. `backend/spike/`) entra en `nest build` si no está en el `exclude` de `tsconfig.build.json`: eso baja el `rootDir` y `dist/main.js` pasa a `dist/src/main.js`, rompiendo `npm run start:prod` **sin error de build**.
- `leftJoinAndSelect('a.usuario', 'u')` filtra **todas** las columnas de `users`, incluido `password` y `embedding`. Para joins de solo lectura usar `leftJoin(...)` + `addSelect([...])` con las columnas explícitas.
- **`onnxruntime-node` no corre dentro de Jest**: su binding nativo valida los typed arrays con `instanceof Float32Array` de su propio realm y el sandbox de Jest usa otro, así que *toda* inferencia muere con `A float32 tensor's data must be type of function Float32Array()`. Por eso el contrato de ArcFace se verifica con `npm run face:check` (script) y no con un spec.
- **`/face/match` no existe** (ni `/face/embed`, ni `/inference/detect`): venía del `Documento de Integración Hito 3.md`, que quedó desactualizado. El reconocimiento real es `POST /attendance/check` y las únicas rutas de `/face` son `status` y `warmup`. Si buscás una de esas, la referencia es `docs/api.md`, no ese documento.

## Backend (`backend/`)

Módulos NestJS: `auth`, `users`, `products`, `locations`, `sales`, `movimientos`, `solicitudes`, `proveedores`, `costos`, `devoluciones`, `precios`, `reportes`, `attendance`, `face` (`src/face/`: reconocimiento facial in-process con ArcFace + SCRFD), `terminal`, `part-recognition`. 18 entidades TypeORM en `src/entities/`. `schema.sql` = esquema PostgreSQL de referencia alineado con las entidades y `sql/seguridad-auditoria.sql`.

### Comandos
- `npm run start:dev` — dev con hot-reload (`nest start --watch`).
- `npm run build` — `nest build` (typecheck + compila a `dist/`).
- `npm run lint` — ESLint con `--fix`.
- `npm run seed` — `ts-node src/seed.ts` (siembra datos reales: 7 ubicaciones, productos, etc.). Requiere PostgreSQL arriba y `.env` configurado.
- `npm test` — Jest unitario (specs en `src/`). No cubre la inferencia de ArcFace (ver trampa arriba).
- `npm run face:check` — verifica el contrato real de ArcFace (512 dims, normalización, orden de similitud) fuera de Jest.
- `npm run test:e2e` — tests e2e (specs en `test/`, requiere `test/jest-e2e.json` y la app/db).

### Entorno (`backend/.env`; variables en `docs/entornos.md`)
`DB_HOST`, `DB_PORT`, `DB_NAME` (AutopartesDB), `DB_USER`, `DB_PASSWORD`, `PORT` (3000), `JWT_SECRET`, `DB_SYNC` (true en dev, sincroniza esquema automáticamente), `SUPABASE_URL`, `SUPABASE_KEY`, `SUPABASE_BUCKET`, `FACE_BUCKET` (`faces`, privado) y `ARCFACE_MODEL` (ruta al modelo ONNX). TypeORM con `ssl: { rejectUnauthorized: false }` y `autoLoadEntities`. `POST /api/auth/login` devuelve el JWT.

## Frontend (`frontend/`)

SPA con layout (Sidebar por rol + Navbar), rutas protegidas por rol. Capas `api/` (cliente fetch) y `services/` (dominios: products, sales, movimientos, precios, costos, reportes, locations). Contextos: `AuthContext` (JWT + localStorage) y `NotificationContext` (localStorage).

### Comandos
- `npm run dev` — servidor de desarrollo (Vite).
- `npm run build` — `tsc -b && vite build` (typecheck + build).
- `npm run lint` — **oxlint** (NO ESLint).
- `npm run preview` — previsualizar build.
- Sin tests configurados.

### Entorno (`frontend/.env.local`; variables en `docs/entornos.md`)
`VITE_API_URL=http://localhost:3000/api` (producción usa `frontend/.env.production`). Despliegue: Vercel (`vercel.json`).

## Mobile (`mobile/`)

App Expo con drawer por rol (admin 11 pantallas, tienda 9, inventario 5 y cliente 1). Screens principales: Login, dashboards por rol, Inventario/Detalle, Venta (POS), Venta Mayor (import Excel), Historial, Ventas (edición), Devoluciones, Solicitudes, Reportes, **Buscar Producto** (una sola entrada del drawer con pestañas *código de barras* / *imagen*, en los 3 roles operativos; embebe `ScannerScreen` y `SearchByImageScreen`), **Reconocimiento IA de autopartes** (solo `cliente`, cámara o galería con `expo-image-picker`), **Registro facial** e **Historial de asistencia** (solo admin; el marcaje lo hace el **Tiqueador**, R9, y por eso el drawer ya no tiene entrada de marcaje manual; usan `expo-camera` y el componente `FaceCamera` con guía oval). API en `src/api/` (fetch wrapper con Bearer + ApiError), sesión en SecureStore/localStorage. El drawer de `cliente` contiene únicamente reconocimiento y cierre de sesión.

**Modo tiqueador (R9):** un item **Tiqueador** en el sidebar del admin convierte la tablet en un kiosk de asistencia (una tablet por tienda, todas con la misma cuenta admin). Entra y sale con contraseña de admin (`AdminPasswordGate` valida contra `POST /auth/login` y **descarta** el token nuevo). Mientras está activo, `App.tsx` renderiza **solo** `AttendanceScreen` con `modoTiqueador`: sin drawer, sin stack, sin forma de salir con el gesto. Dos reglas que no hay que romper: (1) la tienda sale de `src/storage/terminal.ts` (**del dispositivo**, nunca de `users.tiendaId`, que el admin tiene en `NULL`) porque cambiar el usuario movería el marcaje de las otras tablets — `user.tiendaId` queda solo como último recurso para el rol `tienda`; (2) el flag de kiosco se **persiste** en SecureStore y `RootNavigator` espera `useTiqueador().listo` antes de dibujar nada — si fuera estado en memoria, reiniciar la app dejaría al descubierto la sesión de admin guardada en esa tablet.

La pantalla de marcaje además funciona **en horizontal** (`app.json` usa `orientation: "default"`, ya no `"portrait"`): la tablet del kiosco se apoya de lado y `AttendanceScreen` se **reestructura en dos paneles** con `useWindowDimensions` + `breakpoints.tablet` (cámara `flex: 3` / acciones `flex: 2`), no una columna estirada. Y todo texto que va con `flex: 1` al lado de otro control lleva `minWidth: 0` + `numberOfLines`: sin eso un nombre de tienda o un email largo empuja el badge o el chevron fuera de la fila.

### Comandos
- `npm start` — `expo start`.
- `npm run android` / `npm run ios` / `npm run web`.
- Sin scripts de lint/test/build. Verificar: `npx tsc --noEmit` y `npx expo export` para build web/prod. Builds nativos vía EAS (`eas.json`).

### Entorno (`mobile/.env`; variables en `docs/entornos.md`)
`EXPO_PUBLIC_API_URL=http://localhost:3000` (sin `/api`, se agrega automáticamente). Emulador Android: `http://10.0.2.2:3000`; dispositivo físico: IP del PC en la misma red WiFi.

## Notas

- Después de cambios, correr `lint` + `build` (typecheck incluido) en el módulo correspondiente antes de dar una tarea por terminada (skill `verificar-modulo`).
- Al commitear/mergear, seguir `docs/git-convention.md` (skill `git-convencion`); `main` solo recibe código que pasa build + lint.
- Documentación técnica indexada en `docs/README.md`; actualizar `docs/` (y el README raíz) cuando cambien rutas, entidades, entorno o estructura.
- **Expo ha cambiado**: leer `mobile/AGENTS.md` y la doc versionada en https://docs.expo.dev/versions/v57.0.0/ antes de escribir código móvil.
- Imágenes/imágenes de producto: subidas a `/uploads` (servidas estáticamente por el backend) y a Supabase vía sharp (hash) en `common/image-hash.ts`. No commitear el contenido de `uploads/`.
- `.env`, `.env.example` y `.env.local` reales están en `.gitignore`; no commitear secretos ni plantillas. Referencia de variables: `docs/entornos.md`.
- Root `package.json` solo contiene `@types/multer` como devDependency; no agregar dependencias raíz.
