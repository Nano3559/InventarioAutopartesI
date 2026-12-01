-- Cambios de esquema de las tareas B-AUD (auditoria-seguridad.md).
-- Ejecutar con la app detenida y DB_SYNC=false. Es idempotente.
BEGIN;

-- B-AUD-01 / B-AUD-04: identidad, revocación y consentimiento biométrico.
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS "tokenVersion" integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "faceConsentVersion" varchar(40),
  ADD COLUMN IF NOT EXISTS "faceConsentAt" timestamp;

-- B-AUD-04: motivo del marcaje manual.
ALTER TABLE asistencia
  ADD COLUMN IF NOT EXISTS motivo varchar(500);

-- B-AUD-03: sesiones de terminal (kiosco) revocables.
CREATE TABLE IF NOT EXISTS terminal_sessions (
  id serial PRIMARY KEY,
  "locationId" integer NOT NULL REFERENCES locations(id),
  "creadoPorId" integer NOT NULL REFERENCES users(id),
  activo boolean NOT NULL DEFAULT true,
  etiqueta varchar(120),
  "createdAt" timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "revokedAt" timestamp
);
CREATE INDEX IF NOT EXISTS idx_terminal_sessions_location
  ON terminal_sessions ("locationId");
CREATE INDEX IF NOT EXISTS idx_terminal_sessions_activo
  ON terminal_sessions (activo);

-- B-AUD-06: trazabilidad de ajustes sensibles.
CREATE TABLE IF NOT EXISTS auditoria (
  id serial PRIMARY KEY,
  "actorId" integer NOT NULL REFERENCES users(id),
  accion varchar(60) NOT NULL,
  entidad varchar(40) NOT NULL,
  "entidadId" integer,
  antes jsonb,
  despues jsonb,
  motivo varchar(500),
  "createdAt" timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_auditoria_created_at
  ON auditoria ("createdAt" DESC);

-- B-AUD-07: dinero en numeric (no float).
ALTER TABLE sales
  ALTER COLUMN total TYPE numeric(12,2) USING total::numeric(12,2);
ALTER TABLE sale_items
  ALTER COLUMN precio TYPE numeric(12,2) USING precio::numeric(12,2),
  ALTER COLUMN subtotal TYPE numeric(12,2) USING subtotal::numeric(12,2);
ALTER TABLE payments
  ALTER COLUMN monto TYPE numeric(12,2) USING monto::numeric(12,2);
ALTER TABLE devoluciones
  ALTER COLUMN monto TYPE numeric(12,2) USING monto::numeric(12,2);
ALTER TABLE facturas
  ALTER COLUMN "tipoCambio" TYPE numeric(12,4) USING "tipoCambio"::numeric(12,4),
  ALTER COLUMN porcentaje TYPE numeric(7,2) USING porcentaje::numeric(7,2),
  ALTER COLUMN monto TYPE numeric(12,2) USING monto::numeric(12,2);

-- Buckets privados esperados por el backend (crear desde Supabase si no existen):
--   faces     (biometría, URL firmada)
--   facturas  (PDF/imágenes de proveedores, URL firmada)
-- La clave SUPABASE_KEY debe ser service_role y NUNCA exponerse en web/móvil.

COMMIT;
