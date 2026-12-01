import { NextResponse } from "next/server";
import { eliminarConversacionIA } from "@/lib/ia/conversaciones";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function esRedireccionAuth(error: unknown): boolean {
  return typeof error === "object" && error !== null &&
    "digest" in error && typeof error.digest === "string" &&
    error.digest.startsWith("NEXT_REDIRECT;");
}

export async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
  let id: number;
  try {
    const params = await context.params;
    if (!/^\d+$/.test(params.id)) throw new Error();
    id = Number(params.id);
    if (!Number.isSafeInteger(id) || id <= 0) throw new Error();
  } catch {
    return NextResponse.json({ error: "El ID de conversación no es válido." }, { status: 400 });
  }

  try {
    const eliminada = await eliminarConversacionIA(id);
    if (!eliminada) return NextResponse.json({ error: "Conversación no encontrada." }, { status: 404 });
    return NextResponse.json({ success: true, id }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (esRedireccionAuth(error)) return NextResponse.json({ error: "Autenticación requerida." }, { status: 401 });
    if (error instanceof Error && error.message.includes("permiso")) return NextResponse.json({ error: "No autorizado." }, { status: 403 });
    console.error("[api:ia:conversaciones] No se pudo eliminar la conversación.");
    return NextResponse.json({ error: "No se pudo eliminar la conversación." }, { status: 500 });
  }
}
