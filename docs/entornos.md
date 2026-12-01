# Variables de Entorno

Cada subproyecto lee su propio `.env` desde su carpeta. Las plantillas
`.env.example` se mantienen **fuera del repositorio** (decisión del equipo): esta
página es la referencia canónica de variables. Copia y rellena con valores reales;
jamás se comiten secretos en el repositorio.

## 1. Crear los archivos de entorno

Si cuentas con las plantillas `.env.example` (se conservan localmente), cópialas:

```bash
cp backend\.env.example   backend\.env
cp frontend\.env.example  frontend\.env.local
cp mobile\.env.example    mobile\.env
```

Si no las tienes, crea cada archivo con las variables documentadas en las secciones
siguientes de esta página.

| Archivo | Se versiona? | Contiene |
| :--- | :--- | :--- |
| `backend/.env` | No | Credenciales de DB, JWT |
| `frontend/.env.local` | No | URL de API local |
| `frontend/.env.production` | Sí | URL de API de producción (para Vercel) |
| `mobile/.env` | No | URL de API para el dispositivo |

> `frontend/.env.production` sí se versiona porque Vercel lo necesita en el build y
> su contenido no es un secreto (URL pública del backend).

## 2. Backend (`backend/.env`)

| Variable | Default | Descripción |
| :--- | :--- | :--- |
| `DB_HOST` | `localhost` | Host de PostgreSQL |
| `DB_PORT` | `5432` | Puerto de PostgreSQL |
| `DB_NAME` | `AutopartesDB` | Nombre de la base de datos |
| `DB_USER` | `postgres` | Usuario de BD |
| `DB_PASSWORD` | `postgres` | Contraseña de BD |
| `PORT` | `3000` | Puerto de la API NestJS |
| `JWT_SECRET` | (obligatorio) | Clave para firmar tokens JWT. En producción debe existir, tener ≥32 caracteres y no ser el valor de ejemplo; si no, el arranque falla |
| `CORS_ORIGINS` | `http://localhost:5173` | Lista separada por comas de orígenes permitidos. **Obligatoria en producción**; sin ella no se habilita CORS |
| `DB_SYNC` | `false` | `true` **solo en dev** sincroniza el esquema automáticamente; `false` en prod (aplicar `backend/sql/*.sql`) |
| `DB_SSL` | `false` | `true` solo si el host exige TLS (Supabase/Render). Un PostgreSQL local sin SSL falla si se fuerza |

Config TypeORM: `autoLoadEntities: true`, `synchronize: segun DB_SYNC`. El SSL es
condicional (`ssl: { rejectUnauthorized: false }` cuando `DB_SSL=true`, si no `false`),
porque Supabase exige TLS pero un PostgreSQL local rechaza el handshake.

> **La base de datos es PostgreSQL, no Supabase.** TypeORM se conecta usando
> exclusivamente `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` y
> `DB_SSL`. Funciona igual con un PostgreSQL local, uno en Render o el
> PostgreSQL de Supabase: para usar el de Supabase basta copiar sus credenciales
> de conexión en esas variables y poner `DB_SSL=true`. Las variables
> `SUPABASE_*` de la sección 2.1 son **solo para Storage** (imágenes y rostros) y
> no participan en la conexión a la base de datos.

### 2.1 Supabase Storage (imágenes)

| Variable | Default | Descripción |
| :--- | :--- | :--- |
| `SUPABASE_URL` | — | Project URL de Supabase. **Obligatoria** para subir imágenes |
| `SUPABASE_KEY` | — | `service_role` key. **Obligatoria** para subir imágenes |
| `SUPABASE_BUCKET` | `products` | Bucket **público** de imágenes de producto |
| `FACE_BUCKET` | `faces` | Bucket **privado** de fotos de rostro (Hito 3). Solo se accede con URL firmada |
| `FACTURAS_BUCKET` | `facturas` | Bucket **privado** de facturas/adjuntos de costos. `GET /costos/:id/archivo` emite URL firmada de 10 min |

> Sin `SUPABASE_URL` / `SUPABASE_KEY` el backend arranca (el cliente se crea lazy) pero
> `POST /products/:id/image` y `POST /users/face/register` responden **400**. El bucket
> `faces` debe existir y ser privado: policies solo `service_role`.
>
> ⚠️ **`SUPABASE_KEY` tiene que ser la clave `service_role` en TODOS los lados** (`.env`
> local, entorno de **Render** y secret de GitHub Actions). El bucket `products` funciona
> con la clave `anon` porque tiene policy, pero `faces` es privado sin policies: con `anon`
> la subida de un rostro falla con `new row violates row-level security policy (bucket:
> faces)` (visto el 06/10 en Render, donde la env quedó en `anon`). `service_role` ignora
> RLS (BYPASSRLS), así que cubre los dos buckets.

### 2.2 Reconocimiento facial (Hito 3)

| Variable | Default | Descripción |
| :--- | :--- | :--- |
| `ARCFACE_MODEL` | `models/arcfaceresnet100-11-int8.onnx` | Ruta al modelo ONNX (63 MB, Apache-2.0, **no** se versiona) |
| `SCRFD_MODEL` | `models/scrfd_2.5g_bnkps.onnx` | Detector de rostros con 5 landmarks (~3.3 MB, Apache-2.0), necesario para alinear antes de ArcFace |
| `SCRFD_MODEL_SHA256` | (hash fijado en el script) | Override opcional del SHA-256 del detector. Si se define, debe coincidir; el artefacto conocido se verifica siempre |
| `UMBRAL_CONFIANZA_FACIAL` | `0.8` | Umbral de similitud coseno del reconocimiento. Debe ser finito y `0 < v ≤ 1`; cualquier otro valor cae al default `0.8`. Por debajo, `POST /attendance/check` responde `reconocido: false` sin candidatos ("usuario desconocido, debe registrarse"). Es el knob de calibración de R5: bajar si un registrado sale "desconocido"; subir si un desconocido pasa |

> El umbral por defecto vive en `backend/src/common/constants.ts`; la env lo sobreescribe al
> arrancar. Se lee en `GET /face/status` y en cada respuesta de `POST /attendance/check`.

Los modelos no se versionan (ArcFace 63 MB + SCRFD ~3.3 MB) y **en Render tampoco vienen en el repo**, así que
`npm run start:prod` ejecuta antes `prestart:prod` → 
`scripts/ensure-arcface-model.mjs`, que los baja de HuggingFace si no están en el servidor:
ArcFace (`onnxmodelzoo/arcfaceresnet100-11-int8`) y SCRFD (`RuteNL/SCRFD-face-detection-ONNX`, `2.5g_bnkps`).
El script es idempotente, baja a un `.descargando`, verifica **SHA-256** antes de renombrar y, si falla la red,
avisa y **no** tumba el arranque: el resto de la API funciona igual. En producción un hash distinto **sí** aborta
el arranque (no se sirve un modelo no verificado).

En local basta con `node scripts/ensure-arcface-model.mjs` (o bajar el archivo a mano
a `backend/spike/models/`). Si el archivo no está, el registro facial y el marcaje por
rostro responden **503** con un mensaje que lo dice; el resto de la API sigue
funcionando (la `InferenceSession` se carga en la primera inferencia, no al arrancar).

- `POST /face/warmup` (admin) fuerza esa carga y devuelve los ms: sirve para medir el
  cold start de Render con el modelo en RAM.
- `GET /face/status` (admin) dice si el modelo está disponible y si el índice en
  memoria coincide con los rostros de la BD (rehidratación tras un spin-down).
- Contrato del modelo en local: `npm run face:check`.

## 3. Frontend (`frontend/.env.local` y `.env.production`)

| Variable | Local | Producción |
| :--- | :--- | :--- |
| `VITE_API_URL` | `http://localhost:3000/api` | `https://inventarioautopartesi.onrender.com/api` |

- Debe incluir el prefijo **`/api`**.
- Vite la expone en el cliente únicamente con el prefijo `VITE_`.

## 4. Mobile (`mobile/.env`)

| Variable | Valor | Cuándo |
| :--- | :--- | :--- |
| `EXPO_PUBLIC_API_URL` | `http://localhost:3000` | Expo web / iOS simulador |
| | `http://10.0.2.2:3000` | Emulador Android |
| | `http://IP-de-tu-PC:3000` | Dispositivo físico (misma red WiFi) |
| | `https://inventarioautopartesi.onrender.com` | Compilación de producción |

- NO incluye `/api`: el cliente lo agrega automáticamente (`src/config.ts`).
- En web/emuladores/runtime se resuelve el default desde `EXPO_PUBLIC_API_URL`.

## 5. Buenas prácticas

1. Nunca commitear `.env` reales; el `.gitignore` raíz los cubre (`.env`, `.env.local`, `.env.*.local`).
2. Si agregas una variable nueva, actualizar esta página (el `.env.example` local correspondiente si lo conservas).
3. `VERCEL_TOKEN` es opcional y solo para despliegue por script; no versionarlo.
4. No anides secretos en JSON/`vercel.json` dentro del repo.

## 6. Reconocimiento de autopartes (NestJS → FastAPI)

Variables nuevas en `backend/.env`, nunca en el frontend:

| Variable | Valor inicial | Uso |
| :--- | :--- | :--- |
| `AUTOPARTS_AI_URL` | `http://127.0.0.1:8001` | URL interna de FastAPI, HTTP(S), sin credenciales/query/fragmento |
| `AUTOPARTS_AI_API_KEY` | vacío | Clave opcional enviada como `X-API-Key`; debe coincidir con `AUTOPARTS_API_KEY` en Python |
| `AUTOPARTS_AI_TIMEOUT_MS` | `30000` | Timeout HTTP completo (hasta 120000 ms); mayor al timeout de inferencia Python |
| `AUTOPARTS_AI_MAX_CONCURRENT` | `2` | Solicitudes de análisis simultáneas en NestJS (1–8) |
| `AUTOPARTS_AI_MAX_IMAGE_BYTES` | `10485760` | Permite reducir el límite; máximo fijo del multipart: 10 MiB |
| `AUTOPARTS_AI_MAX_IMAGE_PIXELS` | `20000000` | Límite de píxeles decodificados (máximo 40000000) |

Configuraciones inválidas impiden iniciar el módulo para evitar límites ambiguos.
FastAPI corre como proceso separado y escucha `127.0.0.1` por defecto; si está en otro
host debe usar una red privada/protección y configurar la clave compartida. Los nombres
de variables Python tienen prefijo `AUTOPARTS_`; se documentan en
[reconocimiento-autopartes.md](reconocimiento-autopartes.md). No usar variables
`FACE_SERVICE_URL` ni cambiar la configuración de ArcFace para este módulo.
