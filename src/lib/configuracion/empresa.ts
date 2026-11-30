import "server-only";
import { prisma } from "@/lib/prisma";

/** Única fuente de lectura de los datos empresariales para vistas y exportadores del servidor. */
export function obtenerConfiguracionEmpresa() {
  return prisma.configuracionEmpresa.findUnique({
    where: { id: 1 },
    select: {
      razonSocial: true,
      nombreComercial: true,
      ruc: true,
      direccionFiscal: true,
      telefono: true,
      correo: true,
      sitioWeb: true,
      logoLocal: true,
      pieDocumento: true,
      actualizadaEn: true,
    },
  });
}
