import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { exigirRol } from "@/lib/guard";
import { ComprobanteEntregaDocumento } from "@/components/documentos/comprobante-entrega";
import Imprimir from "./imprimir";

export default async function Comprobante({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const usuario = await exigirRol(["SUPER_ADMIN", "ADMIN", "ALMACEN", "CONDUCTOR"]);
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();

  const despacho = await prisma.despacho.findUnique({
    where: { id: Number(id) },
    include: {
      hojaRuta: {
        include: {
          conductor: { select: { nombre: true } },
          vehiculo: { select: { placa: true, modelo: true } },
        },
      },
      venta: {
        include: {
          cliente: { select: { razonSocial: true, direccion: true } },
          detalles: {
            include: {
              producto: { select: { nombre: true } },
              asignacionesLote: {
                include: { lote: { select: { numeroLote: true } } },
              },
            },
          },
        },
      },
      evidencia: { select: { id: true } },
    },
  });

  if (
    !despacho ||
    despacho.estado !== "ENTREGADO" ||
    (usuario.rol === "CONDUCTOR" && despacho.hojaRuta?.conductorId !== Number(usuario.id))
  ) {
    notFound();
  }

  return <ComprobanteEntregaDocumento despacho={despacho} acciones={<Imprimir />} />;
}
