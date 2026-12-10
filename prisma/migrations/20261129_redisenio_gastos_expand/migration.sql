-- Rediseño expand del módulo de gastos.
-- Todas las columnas nuevas requeridas por la aplicación anterior son nullable
-- o tienen DEFAULT. categoriaId permanece nullable hasta el despliegue de cierre.

BEGIN;

CREATE TYPE "TipoReversionPagoGasto" AS ENUM (
    'DEVOLUCION_REAL',
    'CORRECCION_ERROR'
);

CREATE TYPE "OrigenPagoGasto" AS ENUM (
    'REGISTRO',
    'MIGRACION_LEGADA'
);

CREATE TYPE "TipoOperacionHistorialGasto" AS ENUM (
    'CREACION',
    'EDICION',
    'PAGO_REGISTRADO',
    'REVERSION_REGISTRADA',
    'ANULACION',
    'IMPORTACION_LEGADA'
);

CREATE TABLE "CategoriaGasto" (
    "id" SERIAL NOT NULL,
    "nombre" TEXT NOT NULL,
    "activa" BOOLEAN NOT NULL DEFAULT TRUE,
    "creadaEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizadaEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CategoriaGasto_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CategoriaGasto_nombre_key" ON "CategoriaGasto"("nombre");

INSERT INTO "CategoriaGasto" ("nombre")
VALUES
    ('Alquiler'),
    ('Servicios básicos'),
    ('Transporte'),
    ('Mantenimiento'),
    ('Insumos'),
    ('Impuestos'),
    ('Otros')
ON CONFLICT ("nombre") DO NOTHING;

ALTER TABLE "Gasto"
    ADD COLUMN "categoriaId" INTEGER,
    ADD COLUMN "moneda" "Moneda" NOT NULL DEFAULT 'PEN',
    ADD COLUMN "fechaVencimiento" TIMESTAMP(3),
    ADD COLUMN "proveedorId" INTEGER,
    ADD COLUMN "anuladoEn" TIMESTAMP(3),
    ADD COLUMN "anuladoPorId" INTEGER,
    ADD COLUMN "motivoAnulacion" TEXT,
    ADD COLUMN "tipoComprobante" VARCHAR(50),
    ADD COLUMN "numeroComprobante" VARCHAR(120),
    ADD COLUMN "flujoCajaLegacy" BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN "actualizadaEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- Se conserva cada texto distinto tal como existe. No se normalizan ni fusionan variantes.
INSERT INTO "CategoriaGasto" ("nombre")
SELECT DISTINCT
    CASE
        WHEN BTRIM("tipoGasto") = '' THEN 'Sin categoría (registro histórico)'
        ELSE "tipoGasto"
    END
FROM "Gasto"
ON CONFLICT ("nombre") DO NOTHING;

UPDATE "Gasto" AS g
SET "categoriaId" = c."id"
FROM "CategoriaGasto" AS c
WHERE g."categoriaId" IS NULL
  AND c."nombre" = CASE
      WHEN BTRIM(g."tipoGasto") = '' THEN 'Sin categoría (registro histórico)'
      ELSE g."tipoGasto"
  END;

ALTER TABLE "Gasto"
    ALTER COLUMN "medioPago" DROP NOT NULL,
    ADD CONSTRAINT "Gasto_anulacion_consistente_check"
        CHECK (
            ("anuladoEn" IS NULL AND "anuladoPorId" IS NULL AND "motivoAnulacion" IS NULL)
            OR
            ("anuladoEn" IS NOT NULL AND "anuladoPorId" IS NOT NULL
             AND NULLIF(BTRIM("motivoAnulacion"), '') IS NOT NULL)
        );

CREATE UNIQUE INDEX "Gasto_id_moneda_key" ON "Gasto"("id", "moneda");
CREATE INDEX "Gasto_categoriaId_fecha_idx" ON "Gasto"("categoriaId", "fecha");
CREATE INDEX "Gasto_proveedorId_fecha_idx" ON "Gasto"("proveedorId", "fecha");
CREATE INDEX "Gasto_moneda_fecha_idx" ON "Gasto"("moneda", "fecha");
CREATE INDEX "Gasto_fechaVencimiento_idx" ON "Gasto"("fechaVencimiento");

-- No se crea otra FK para Gasto.responsableId: esa relación ya existe.
ALTER TABLE "Gasto"
    ADD CONSTRAINT "Gasto_categoriaId_fkey"
        FOREIGN KEY ("categoriaId") REFERENCES "CategoriaGasto"("id")
        ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "Gasto_proveedorId_fkey"
        FOREIGN KEY ("proveedorId") REFERENCES "Proveedor"("id")
        ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "Gasto_anuladoPorId_fkey"
        FOREIGN KEY ("anuladoPorId") REFERENCES "Usuario"("id")
        ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "PagoGasto" (
    "id" SERIAL NOT NULL,
    "gastoId" INTEGER NOT NULL,
    "moneda" "Moneda" NOT NULL,
    "monto" DECIMAL(12,2) NOT NULL,
    "fecha" TIMESTAMP(3) NOT NULL,
    "medioPago" "MetodoPago" NOT NULL,
    "referencia" VARCHAR(150),
    "responsableId" INTEGER NOT NULL,
    "claveIdempotencia" VARCHAR(64) NOT NULL,
    "origen" "OrigenPagoGasto" NOT NULL DEFAULT 'REGISTRO',
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PagoGasto_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "PagoGasto_monto_positivo_check" CHECK ("monto" > 0),
    CONSTRAINT "PagoGasto_sin_credito_check" CHECK ("medioPago" <> 'CREDITO'),
    CONSTRAINT "PagoGasto_gastoId_moneda_fkey"
        FOREIGN KEY ("gastoId", "moneda") REFERENCES "Gasto"("id", "moneda")
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "PagoGasto_responsableId_fkey"
        FOREIGN KEY ("responsableId") REFERENCES "Usuario"("id")
        ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "PagoGasto_gastoId_id_key" ON "PagoGasto"("gastoId", "id");
CREATE UNIQUE INDEX "PagoGasto_claveIdempotencia_key" ON "PagoGasto"("claveIdempotencia");
CREATE INDEX "PagoGasto_gastoId_fecha_idx" ON "PagoGasto"("gastoId", "fecha");
CREATE INDEX "PagoGasto_responsableId_fecha_idx" ON "PagoGasto"("responsableId", "fecha");

CREATE TABLE "ReversionPagoGasto" (
    "id" SERIAL NOT NULL,
    "gastoId" INTEGER NOT NULL,
    "pagoGastoId" INTEGER NOT NULL,
    "tipo" "TipoReversionPagoGasto" NOT NULL,
    "monto" DECIMAL(12,2) NOT NULL,
    "fecha" TIMESTAMP(3) NOT NULL,
    "motivo" TEXT NOT NULL,
    "referencia" VARCHAR(150),
    "medioReintegro" "MetodoPago",
    "responsableId" INTEGER NOT NULL,
    "claveIdempotencia" VARCHAR(64) NOT NULL,
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReversionPagoGasto_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ReversionPagoGasto_monto_positivo_check" CHECK ("monto" > 0),
    CONSTRAINT "ReversionPagoGasto_motivo_check"
        CHECK (NULLIF(BTRIM("motivo"), '') IS NOT NULL),
    CONSTRAINT "ReversionPagoGasto_tipo_medio_check"
        CHECK (
            ("tipo" = 'DEVOLUCION_REAL'
             AND "medioReintegro" IS NOT NULL
             AND "medioReintegro" <> 'CREDITO')
            OR
            ("tipo" = 'CORRECCION_ERROR' AND "medioReintegro" IS NULL)
        ),
    CONSTRAINT "ReversionPagoGasto_gastoId_fkey"
        FOREIGN KEY ("gastoId") REFERENCES "Gasto"("id")
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "ReversionPagoGasto_gastoId_pagoGastoId_fkey"
        FOREIGN KEY ("gastoId", "pagoGastoId")
        REFERENCES "PagoGasto"("gastoId", "id")
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "ReversionPagoGasto_responsableId_fkey"
        FOREIGN KEY ("responsableId") REFERENCES "Usuario"("id")
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "ReversionPagoGasto_gastoId_id_key" UNIQUE ("gastoId", "id"),
    CONSTRAINT "ReversionPagoGasto_claveIdempotencia_key" UNIQUE ("claveIdempotencia")
);

CREATE INDEX "ReversionPagoGasto_pagoGastoId_fecha_idx"
    ON "ReversionPagoGasto"("pagoGastoId", "fecha");
CREATE INDEX "ReversionPagoGasto_responsableId_fecha_idx"
    ON "ReversionPagoGasto"("responsableId", "fecha");
CREATE UNIQUE INDEX "ReversionPagoGasto_correccion_unica_idx"
    ON "ReversionPagoGasto"("pagoGastoId")
    WHERE "tipo" = 'CORRECCION_ERROR';

CREATE TABLE "HistorialGasto" (
    "id" SERIAL NOT NULL,
    "gastoId" INTEGER NOT NULL,
    "usuarioId" INTEGER NOT NULL,
    "tipo" "TipoOperacionHistorialGasto" NOT NULL,
    "fecha" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "descripcion" TEXT,
    "motivo" TEXT,
    "pagoGastoId" INTEGER,
    "reversionPagoGastoId" INTEGER,

    CONSTRAINT "HistorialGasto_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "HistorialGasto_un_solo_referente_check"
        CHECK (NUM_NONNULLS("pagoGastoId", "reversionPagoGastoId") <= 1),
    CONSTRAINT "HistorialGasto_tipo_pagoGastoId_key"
        UNIQUE ("tipo", "pagoGastoId"),
    CONSTRAINT "HistorialGasto_tipo_reversionPagoGastoId_key"
        UNIQUE ("tipo", "reversionPagoGastoId"),
    CONSTRAINT "HistorialGasto_gastoId_fkey"
        FOREIGN KEY ("gastoId") REFERENCES "Gasto"("id")
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "HistorialGasto_usuarioId_fkey"
        FOREIGN KEY ("usuarioId") REFERENCES "Usuario"("id")
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "HistorialGasto_gastoId_pagoGastoId_fkey"
        FOREIGN KEY ("gastoId", "pagoGastoId")
        REFERENCES "PagoGasto"("gastoId", "id")
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "HistorialGasto_gastoId_reversionPagoGastoId_fkey"
        FOREIGN KEY ("gastoId", "reversionPagoGastoId")
        REFERENCES "ReversionPagoGasto"("gastoId", "id")
        ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "HistorialGasto_gastoId_fecha_idx" ON "HistorialGasto"("gastoId", "fecha");
CREATE INDEX "HistorialGasto_usuarioId_fecha_idx" ON "HistorialGasto"("usuarioId", "fecha");
CREATE INDEX "HistorialGasto_pagoGastoId_idx" ON "HistorialGasto"("pagoGastoId");
CREATE INDEX "HistorialGasto_reversionPagoGastoId_idx" ON "HistorialGasto"("reversionPagoGastoId");

-- Backfill idempotente de pagos legados reales: jamás convierte CREDITO en egreso.
INSERT INTO "PagoGasto" (
    "gastoId", "moneda", "monto", "fecha", "medioPago", "responsableId",
    "claveIdempotencia", "origen"
)
SELECT
    g."id", 'PEN', g."monto", g."fecha", g."medioPago", g."responsableId",
    'migracion-gasto-' || g."id"::text, 'MIGRACION_LEGADA'
FROM "Gasto" AS g
WHERE g."medioPago" IS NOT NULL
  AND g."medioPago" <> 'CREDITO'
  AND NOT EXISTS (
      SELECT 1 FROM "PagoGasto" AS p WHERE p."gastoId" = g."id"
  )
ON CONFLICT ("claveIdempotencia") DO NOTHING;

INSERT INTO "HistorialGasto" (
    "gastoId", "usuarioId", "tipo", "fecha", "descripcion", "pagoGastoId"
)
SELECT
    p."gastoId", p."responsableId", 'IMPORTACION_LEGADA', p."fecha",
    'Pago histórico importado desde el registro legado de gasto.', p."id"
FROM "PagoGasto" AS p
WHERE p."origen" = 'MIGRACION_LEGADA'
ON CONFLICT ("tipo", "pagoGastoId") DO NOTHING;

COMMIT;
