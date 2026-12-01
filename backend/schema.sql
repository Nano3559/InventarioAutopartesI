-- ============================================================
-- Schema de referencia para autopartesdb (PostgreSQL)
-- Alineado con las 18 entidades de backend/src/entities y
-- backend/sql/seguridad-auditoria.sql (NestJS + TypeORM).
--
-- IMPORTANTE: TypeORM usa nombres de columna camelCase por defecto,
-- por eso van entre comillas dobles.
--
-- Ejecutar con:
--   psql -U postgres -d autopartesdb -f schema.sql
-- ============================================================

BEGIN;

-- ------------------------------------------------------------
-- locations (ubicaciones: almacenes y tiendas)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "locations" (
    "id"        serial PRIMARY KEY,
    "nombre"    varchar NOT NULL,
    "tipo"      varchar NOT NULL,          -- 'almacen' | 'tienda'
    "numero"    integer NOT NULL,
    "codigo"    varchar NOT NULL UNIQUE,
    "ubicacion" varchar,
    "horarios"  varchar,
    "contacto"  varchar
);

-- ------------------------------------------------------------
-- users (usuarios del sistema)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "users" (
    "id"                 serial PRIMARY KEY,
    "nombre"             varchar NOT NULL,
    "email"              varchar NOT NULL UNIQUE,
    "password"           varchar NOT NULL,
    "rol"                varchar NOT NULL,         -- 'admin' | 'tienda' | 'inventario' | 'cliente'
    "tiendaId"           integer REFERENCES "locations" ("id") ON DELETE SET NULL,
    -- Hito 3 / Auditoría: registro facial (ArcFace + SCRFD in-process) y revocación
    "apellido"           varchar,
    "embedding"          jsonb,                    -- vector normalizado de 512 floats (select: false)
    "facePhoto"          text,                     -- ruta en bucket privado `faces` (select: false)
    "faceRegisteredAt"   timestamp,
    "faceConsentVersion" varchar(40),
    "faceConsentAt"      timestamp,
    "tokenVersion"       integer NOT NULL DEFAULT 0,
    "activo"             boolean NOT NULL DEFAULT true,
    "createdAt"          timestamp NOT NULL DEFAULT now()
);

-- ------------------------------------------------------------
-- terminal_sessions (sesiones revocables de kiosco / Tiqueador)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "terminal_sessions" (
    "id"          serial PRIMARY KEY,
    "locationId"  integer NOT NULL REFERENCES "locations" ("id") ON DELETE CASCADE,
    "creadoPorId" integer NOT NULL,
    "activo"      boolean NOT NULL DEFAULT true,
    "etiqueta"    varchar,
    "createdAt"   timestamp NOT NULL DEFAULT now(),
    "revokedAt"   timestamp
);

CREATE INDEX IF NOT EXISTS "idx_terminal_sessions_location" ON "terminal_sessions" ("locationId");
CREATE INDEX IF NOT EXISTS "idx_terminal_sessions_activo" ON "terminal_sessions" ("activo");

-- ------------------------------------------------------------
-- asistencia (Hito 3: marcaje de asistencia por reconocimiento facial)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "asistencia" (
    "id"              serial PRIMARY KEY,
    "usuarioId"       integer NOT NULL REFERENCES "users" ("id"),
    "locationId"      integer REFERENCES "locations" ("id") ON DELETE SET NULL,
    "fecha"           timestamp NOT NULL DEFAULT now(),
    "tipo"            varchar NOT NULL,          -- 'entrada' | 'salida'
    "confianza"       double precision,         -- similitud coseno de POST /attendance/check (0-1)
    "metodo"          varchar NOT NULL DEFAULT 'automatico', -- 'automatico' | 'manual'
    "confirmadoPorId" integer REFERENCES "users" ("id") ON DELETE SET NULL,
    "motivo"          varchar(500)
);

CREATE INDEX IF NOT EXISTS "IX_asistencia_fecha" ON "asistencia" ("fecha");
CREATE INDEX IF NOT EXISTS "IX_asistencia_usuario_fecha" ON "asistencia" ("usuarioId", "fecha");

-- ------------------------------------------------------------
-- auditoria (registro inmutable de ajustes sensibles)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "auditoria" (
    "id"        serial PRIMARY KEY,
    "actorId"   integer NOT NULL,
    "accion"    varchar(60) NOT NULL,
    "entidad"   varchar(40) NOT NULL,
    "entidadId" integer,
    "antes"     jsonb,
    "despues"   jsonb,
    "motivo"    varchar(500),
    "createdAt" timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "idx_auditoria_created_at" ON "auditoria" ("createdAt" DESC);

-- ------------------------------------------------------------
-- products (catálogo de autopartes)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "products" (
    "id"                serial PRIMARY KEY,
    "producto"          varchar NOT NULL,
    "fabricante"        varchar NOT NULL,
    "empresaFabricante" varchar,
    "marca"             varchar NOT NULL,
    "modelo"            varchar NOT NULL,
    "anio"              varchar,
    "detalle"           varchar,
    "codigoOem"         varchar,
    "codigoFabrica"     varchar NOT NULL,
    "codigo"            varchar UNIQUE,        -- código de barras (Hito 3); nullable
    "imagen"            text,
    "imagenHash"        varchar,
    "costo"             double precision NOT NULL DEFAULT 0,
    "precio1"           double precision,
    "precio2"           double precision,
    "precioMayor"       double precision,
    "stockMinimo"       integer NOT NULL DEFAULT 1,
    "categoriaRepuesto" varchar NOT NULL DEFAULT 'General',
    "tipoDesgaste"      varchar NOT NULL DEFAULT 'preventivo',
    "segmentoParque"    varchar NOT NULL DEFAULT 'Medio',
    "activo"            boolean NOT NULL DEFAULT true,
    "createdAt"         timestamp NOT NULL DEFAULT now()
);

-- ------------------------------------------------------------
-- product_demand_metrics (Hito 4: métricas históricas de demanda)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "product_demand_metrics" (
    "id"                serial PRIMARY KEY,
    "productId"         integer NOT NULL REFERENCES "products" ("id") ON DELETE CASCADE,
    "locationId"        integer REFERENCES "locations" ("id") ON DELETE CASCADE,
    "unidadesVendidas"  integer NOT NULL DEFAULT 0,
    "unidadesDevueltas" integer NOT NULL DEFAULT 0,
    "diasConStock"      integer NOT NULL DEFAULT 1,
    "demandaDiaria"     double precision NOT NULL DEFAULT 0,
    "rotacionDias"      double precision NOT NULL DEFAULT 0,
    "gmroi"             double precision NOT NULL DEFAULT 0,
    "updatedAt"         timestamp NOT NULL DEFAULT now(),
    CONSTRAINT "UQ_product_demand_metrics_product_location" UNIQUE ("productId", "locationId")
);

-- ------------------------------------------------------------
-- clientes
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "clientes" (
    "id"        serial PRIMARY KEY,
    "nombre"    varchar NOT NULL,
    "ciNit"     varchar,
    "celular"   varchar,
    "createdAt" timestamp NOT NULL DEFAULT now()
);

-- ------------------------------------------------------------
-- proveedores
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "proveedores" (
    "id"        serial PRIMARY KEY,
    "nombre"    varchar NOT NULL,
    "pais"      varchar NOT NULL DEFAULT 'Bolivia',
    "contacto"  varchar,
    "createdAt" timestamp NOT NULL DEFAULT now()
);

-- ------------------------------------------------------------
-- inventory (stock por producto y ubicación)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "inventory" (
    "id"         serial PRIMARY KEY,
    "productId"  integer NOT NULL REFERENCES "products" ("id") ON DELETE CASCADE,
    "locationId" integer NOT NULL REFERENCES "locations" ("id"),
    "cantidad"   integer NOT NULL DEFAULT 0,
    CONSTRAINT "UQ_inventory_product_location" UNIQUE ("productId", "locationId")
);

-- ------------------------------------------------------------
-- sales (ventas)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "sales" (
    "id"              serial PRIMARY KEY,
    "codigo"          varchar NOT NULL UNIQUE,
    "fecha"           timestamp NOT NULL DEFAULT now(),
    "tipo"            varchar NOT NULL DEFAULT 'menor',   -- 'menor' | 'mayor'
    "total"           numeric(12,2) NOT NULL,
    "requiereFactura" boolean NOT NULL DEFAULT false,
    "lugarEntrega"    varchar,
    "paraQuien"       varchar,
    "locationId"      integer NOT NULL REFERENCES "locations" ("id"),
    "usuarioId"       integer NOT NULL REFERENCES "users" ("id"),
    "clienteId"       integer REFERENCES "clientes" ("id")
);

-- ------------------------------------------------------------
-- sale_items (detalle de venta)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "sale_items" (
    "id"        serial PRIMARY KEY,
    "saleId"    integer NOT NULL REFERENCES "sales" ("id") ON DELETE CASCADE,
    "productId" integer NOT NULL REFERENCES "products" ("id"),
    "cantidad"  integer NOT NULL,
    "precio"    numeric(12,2) NOT NULL,
    "subtotal"  numeric(12,2) NOT NULL
);

-- ------------------------------------------------------------
-- payments (pagos de una venta)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "payments" (
    "id"     serial PRIMARY KEY,
    "saleId" integer NOT NULL REFERENCES "sales" ("id") ON DELETE CASCADE,
    "metodo" varchar NOT NULL,            -- 'efectivo'|'transferencia'|'qr'|'credito'
    "monto"  numeric(12,2) NOT NULL
);

-- ------------------------------------------------------------
-- movimientos (traslados de stock entre ubicaciones)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "movimientos" (
    "id"                serial PRIMARY KEY,
    "productId"         integer NOT NULL REFERENCES "products" ("id"),
    "cantidad"          integer NOT NULL,
    "cantidadDeclarada" integer,
    "tipo"              varchar,               -- 'traslado' | 'entrada'
    "origenId"          integer NOT NULL REFERENCES "locations" ("id"),
    "destinoId"         integer NOT NULL REFERENCES "locations" ("id"),
    "usuarioId"         integer NOT NULL REFERENCES "users" ("id"),
    "fecha"             timestamp NOT NULL DEFAULT now(),
    "observacion"       varchar
);

-- ------------------------------------------------------------
-- solicitudes (pedidos de tiendas hacia almacenes)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "solicitudes" (
    "id"        serial PRIMARY KEY,
    "productId" integer NOT NULL REFERENCES "products" ("id"),
    "cantidad"  integer NOT NULL,
    "tiendaId"  integer NOT NULL REFERENCES "locations" ("id"),
    "origenId"  integer REFERENCES "locations" ("id"),
    "usuarioId" integer NOT NULL REFERENCES "users" ("id"),
    "fecha"     timestamp NOT NULL DEFAULT now(),
    "estado"    varchar NOT NULL DEFAULT 'Pendiente', -- Pendiente|En preparación|Enviado|Recibido|Cancelado
    "auto"      boolean NOT NULL DEFAULT false
);

-- ------------------------------------------------------------
-- facturas (compras a proveedores / costos)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "facturas" (
    "id"          serial PRIMARY KEY,
    "proveedorId" integer NOT NULL REFERENCES "proveedores" ("id"),
    "numero"      varchar NOT NULL,
    "tipoCambio"  numeric(12,4) NOT NULL DEFAULT 1,
    "porcentaje"  numeric(7,2) NOT NULL DEFAULT 0,
    "monto"       numeric(12,2) NOT NULL DEFAULT 0,
    "archivo"     text,                        -- ruta en bucket privado `facturas`
    "fecha"       timestamp NOT NULL DEFAULT now()
);

-- ------------------------------------------------------------
-- factura_items (detalle de ítems de una factura de compra)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "factura_items" (
    "id"            serial PRIMARY KEY,
    "facturaId"     integer NOT NULL REFERENCES "facturas" ("id") ON DELETE CASCADE,
    "codigoFabrica" varchar NOT NULL,
    "producto"      varchar NOT NULL,
    "marca"         varchar NOT NULL,
    "modelo"        varchar NOT NULL,
    "anio"          varchar,
    "detalle"       varchar,
    "costo"         double precision NOT NULL DEFAULT 0,
    "cantidad"      integer NOT NULL DEFAULT 0,
    "almacenId"     integer NOT NULL REFERENCES "locations" ("id")
);

-- ------------------------------------------------------------
-- devoluciones
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "devoluciones" (
    "id"         serial PRIMARY KEY,
    "fecha"      timestamp NOT NULL DEFAULT now(),
    "productId"  integer NOT NULL REFERENCES "products" ("id"),
    "motivo"     varchar NOT NULL,
    "cantidad"   integer NOT NULL,
    "monto"      numeric(12,2) NOT NULL,
    "metodo"     varchar NOT NULL,
    "locationId" integer NOT NULL REFERENCES "locations" ("id"),
    "usuarioId"  integer NOT NULL REFERENCES "users" ("id"),
    "ventaId"    integer REFERENCES "sales" ("id") ON DELETE SET NULL,
    "saleItemId" integer REFERENCES "sale_items" ("id") ON DELETE SET NULL
);

COMMIT;
