BEGIN;

CREATE TABLE "ConfiguracionEmpresa" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "razonSocial" VARCHAR(180),
    "nombreComercial" VARCHAR(180),
    "ruc" VARCHAR(11),
    "direccionFiscal" VARCHAR(300),
    "telefono" VARCHAR(40),
    "correo" VARCHAR(254),
    "sitioWeb" VARCHAR(255),
    "logoLocal" VARCHAR(500),
    "pieDocumento" TEXT,
    "creadaEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizadaEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizadaPorId" INTEGER,

    CONSTRAINT "ConfiguracionEmpresa_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ConfiguracionEmpresa_singleton_check" CHECK ("id" = 1),
    CONSTRAINT "ConfiguracionEmpresa_actualizadaPorId_fkey"
        FOREIGN KEY ("actualizadaPorId")
        REFERENCES "Usuario"("id")
        ON DELETE SET NULL
        ON UPDATE CASCADE
);

CREATE INDEX "ConfiguracionEmpresa_actualizadaPorId_idx"
    ON "ConfiguracionEmpresa"("actualizadaPorId");

COMMIT;
