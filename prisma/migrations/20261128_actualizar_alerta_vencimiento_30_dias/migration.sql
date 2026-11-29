ALTER TABLE "ConfiguracionSistema"
ALTER COLUMN "diasAlertaVencimiento" SET DEFAULT 30;

UPDATE "ConfiguracionSistema"
SET "diasAlertaVencimiento" = 30
WHERE "id" = 1;