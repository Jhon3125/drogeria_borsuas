import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { esMesReporteValido } from "@/lib/reportes/periodo";
import { exportarReporteIndividual, type ReporteExportable } from "@/lib/reportes/exportacion-individual";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const reportes: ReporteExportable[] = ["resumen", "ventas", "compras", "inventario", "finanzas", "logistica"];

export async function GET(request: NextRequest) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Autenticación requerida." }, { status: 401 });
  const usuarioId = Number(session.user.id);
  const usuario = Number.isSafeInteger(usuarioId) && usuarioId > 0
    ? await prisma.usuario.findUnique({ where: { id: usuarioId }, select: { estado: true, rol: true } })
    : null;
  if (!usuario || usuario.estado !== "ACTIVO" || !["ADMIN", "SUPER_ADMIN"].includes(usuario.rol)) {
    return NextResponse.json({ error: "No autorizado." }, { status: 403 });
  }

  const params = request.nextUrl.searchParams;
  const reporte = params.get("reporte");
  const mes = params.get("mes") ?? "";
  const formato = params.get("formato");
  if (!reportes.includes(reporte as ReporteExportable) || !esMesReporteValido(mes) || (formato !== "xlsx" && formato !== "pdf")) {
    return NextResponse.json({ error: "Parámetros de exportación no válidos." }, { status: 400 });
  }

  try {
    const archivo = await exportarReporteIndividual(reporte as ReporteExportable, mes, formato, params);
    return new Response(archivo.bytes, { headers: {
      "Content-Type": archivo.contentType,
      "Content-Disposition": `attachment; filename="${archivo.filename}"`,
      "Cache-Control": "private, no-store",
    } });
  } catch (error) {
    if (error instanceof Error && /no v[aá]lido|no existe|no es v[aá]lido|supera el límite/i.test(error.message)) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    console.error("[api:reportes:exportar] No se pudo generar el documento.", error);
    return NextResponse.json({ error: "No se pudo generar la exportación solicitada." }, { status: 500 });
  }
}
