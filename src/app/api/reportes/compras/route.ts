import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { consultarReporteCompras } from "@/lib/reportes/compras";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Autenticación requerida." }, { status: 401 });
  }

  const usuarioId = Number(session.user.id);
  const usuario = Number.isSafeInteger(usuarioId) && usuarioId > 0
    ? await prisma.usuario.findUnique({ where: { id: usuarioId }, select: { estado: true, rol: true } })
    : null;
  if (!usuario || usuario.estado !== "ACTIVO" || (usuario.rol !== "ADMIN" && usuario.rol !== "SUPER_ADMIN")) {
    return NextResponse.json({ error: "No autorizado." }, { status: 403 });
  }

  try {
    const parametros = request.nextUrl.searchParams;
    const proveedorId = parametros.get("proveedorId");
    const productoId = parametros.get("productoId");
    if ([proveedorId, productoId].some((id) => id !== null && (!/^\d+$/.test(id) || !Number.isSafeInteger(Number(id)) || Number(id) <= 0))) {
      return NextResponse.json({ error: "El proveedor o producto seleccionado no es válido." }, { status: 400 });
    }
    const [proveedor, producto] = await Promise.all([
      proveedorId ? prisma.proveedor.findUnique({ where: { id: Number(proveedorId) }, select: { id: true } }) : null,
      productoId ? prisma.producto.findUnique({ where: { id: Number(productoId) }, select: { id: true } }) : null,
    ]);
    if ((proveedorId && !proveedor) || (productoId && !producto)) {
      return NextResponse.json({ error: "El proveedor o producto seleccionado ya no existe." }, { status: 400 });
    }
    const resultado = await consultarReporteCompras(parametros.get("mes") ?? undefined, {
      desde: parametros.get("desde") ?? undefined,
      hasta: parametros.get("hasta") ?? undefined,
      proveedorId: proveedorId ?? undefined,
      productoId: productoId ?? undefined,
      estado: parametros.get("estado") ?? undefined,
      moneda: parametros.get("moneda") ?? undefined,
    });
    return NextResponse.json(resultado, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("[api:reportes:compras] No se pudieron consultar los resultados.", error);
    return NextResponse.json({ error: "No se pudo actualizar el reporte de compras." }, { status: 500 });
  }
}
