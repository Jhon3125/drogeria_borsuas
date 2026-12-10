CREATE TYPE "RolMensajeIA" AS ENUM ('USUARIO', 'ASISTENTE');

CREATE TABLE "ConversacionIA" (
    "id" SERIAL NOT NULL,
    "usuarioId" INTEGER NOT NULL,
    "titulo" VARCHAR(160) NOT NULL,
    "creadaEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizadaEn" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ConversacionIA_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "MensajeIA" (
    "id" SERIAL NOT NULL,
    "conversacionId" INTEGER NOT NULL,
    "rol" "RolMensajeIA" NOT NULL,
    "contenido" TEXT NOT NULL,
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MensajeIA_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ConversacionIA_usuarioId_actualizadaEn_idx"
ON "ConversacionIA"("usuarioId", "actualizadaEn");

CREATE INDEX "MensajeIA_conversacionId_creadoEn_idx"
ON "MensajeIA"("conversacionId", "creadoEn");

ALTER TABLE "ConversacionIA"
ADD CONSTRAINT "ConversacionIA_usuarioId_fkey"
FOREIGN KEY ("usuarioId")
REFERENCES "Usuario"("id")
ON DELETE CASCADE
ON UPDATE CASCADE;

ALTER TABLE "MensajeIA"
ADD CONSTRAINT "MensajeIA_conversacionId_fkey"
FOREIGN KEY ("conversacionId")
REFERENCES "ConversacionIA"("id")
ON DELETE CASCADE
ON UPDATE CASCADE;
