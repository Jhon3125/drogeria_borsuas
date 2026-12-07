import { NextResponse } from "next/server";
import { exigirRol } from "@/lib/guard";
import { consultarDetalleDespacho } from "@/lib/logistica/despachos";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const usuario = await exigirRol(["SUPER_ADMIN", "ADMIN", "ALMACEN", "CONDUCTOR"]);
  const { id: rawId } = await params;
  if (!/^\d+$/.test(rawId)) return NextResponse.json({ error: "Despacho no encontrado." }, { status: 404 });
  const resultado = await consultarDetalleDespacho(Number(rawId));
  if (!resultado || (usuario.rol === "CONDUCTOR" && resultado.conductorId !== Number(usuario.id))) {
    return NextResponse.json({ error: "Despacho no encontrado." }, { status: 404 });
  }
  const { conductorId: _conductorId, ...despacho } = resultado;
  return NextResponse.json(despacho, { headers: { "Cache-Control": "private, no-store" } });
}
