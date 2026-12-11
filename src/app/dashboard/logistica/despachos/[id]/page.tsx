import { notFound } from "next/navigation";
import Link from "next/link";
import { exigirRol } from "@/lib/guard";
import { consultarDetalleDespacho } from "@/lib/logistica/despachos";
import DespachoDetalleClient from "./despacho-detalle-client";

export default async function DespachoDetallePage({ params }: { params: Promise<{ id: string }> }) {
  const usuario = await exigirRol(["SUPER_ADMIN", "ADMIN", "ALMACEN", "CONDUCTOR"]);
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();
  const resultado = await consultarDetalleDespacho(Number(id));
  if (!resultado || (usuario.rol === "CONDUCTOR" && resultado.conductorId !== Number(usuario.id))) notFound();
  const { conductorId: _conductorId, ...despacho } = resultado;

  return <main className="mx-auto max-w-[1400px] space-y-5 pb-10">
    <div><Link href="/dashboard/logistica/despachos" className="text-sm font-semibold text-[#123E70] hover:underline">← Volver a despachos</Link></div>
    <DespachoDetalleClient
      despacho={despacho}
      esConductor={usuario.rol === "CONDUCTOR"}
      esAlmacen={["ALMACEN", "ADMIN", "SUPER_ADMIN"].includes(usuario.rol)}
      puedeGestionarDevolucion={["SUPER_ADMIN", "ADMIN", "ALMACEN"].includes(usuario.rol)}
      returnTo={`/dashboard/logistica/despachos/${id}`}
    />
  </main>;
}
