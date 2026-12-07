import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { consultarReporteInventario, type FiltrosReporteInventario } from "@/lib/reportes/inventario";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const estadosInventario = ["NORMAL", "BAJO_MINIMO", "SIN_DISPONIBLE", "LOTE_PROXIMO", "LOTE_VENCIDO", "INACTIVO"];
const estadosLote = ["DISPONIBLE", "CUARENTENA", "BLOQUEADO"];
const vencimientos = ["VENCIDO", "HASTA_30_DIAS", "31_A_60_DIAS", "VIGENTE"];
const tiposMovimiento = ["ENTRADA_COMPRA", "SALIDA_VENTA", "AJUSTE_POSITIVO", "AJUSTE_NEGATIVO", "ENTRADA_DEVOLUCION"];

function filtroValido(valor: string | null, permitidos: string[]) {
  return valor === null || valor === "" || permitidos.includes(valor);
}

function idTextoValido(valor: string | null) {
  return valor === null || valor === "" || (/^\d+$/.test(valor) && Number.isSafeInteger(Number(valor)) && Number(valor) > 0);
}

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

  const params = request.nextUrl.searchParams;
  const productoId = params.get("productoId");
  const categoriaId = params.get("categoriaId");
  const estadoInventario = params.get("estadoInventario");
  const estadoLote = params.get("estadoLote");
  const vencimiento = params.get("vencimiento");
  const tipoMovimiento = params.get("tipoMovimiento");
  if (
    !idTextoValido(productoId) || !idTextoValido(categoriaId) ||
    !filtroValido(estadoInventario, estadosInventario) ||
    !filtroValido(estadoLote, estadosLote) ||
    !filtroValido(vencimiento, vencimientos) ||
    !filtroValido(tipoMovimiento, tiposMovimiento)
  ) {
    return NextResponse.json({ error: "Uno o más filtros no son válidos." }, { status: 400 });
  }

  try {
    const [producto, categoria] = await Promise.all([
      productoId ? prisma.producto.findUnique({ where: { id: Number(productoId) }, select: { id: true } }) : null,
      categoriaId ? prisma.categoria.findUnique({ where: { id: Number(categoriaId) }, select: { id: true } }) : null,
    ]);
    if ((productoId && !producto) || (categoriaId && !categoria)) {
      return NextResponse.json({ error: "El producto o categoría seleccionado ya no existe." }, { status: 400 });
    }

    const filtros: FiltrosReporteInventario = {
      productoId: productoId ?? undefined,
      categoriaId: categoriaId ?? undefined,
      estadoInventario: estadoInventario ?? undefined,
      estadoLote: estadoLote ?? undefined,
      vencimiento: vencimiento ?? undefined,
      movimientosDesde: params.get("movimientosDesde") ?? undefined,
      movimientosHasta: params.get("movimientosHasta") ?? undefined,
      tipoMovimiento: tipoMovimiento ?? undefined,
    };
    const resultado = await consultarReporteInventario(filtros, { incluirOpciones: false });
    return NextResponse.json(resultado, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("[api:reportes:inventario] No se pudo consultar el reporte.", error);
    return NextResponse.json({ error: "No se pudo actualizar el reporte de inventario." }, { status: 500 });
  }
}
