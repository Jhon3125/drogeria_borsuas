import { NextResponse } from "next/server";
import { buscarConversacionesIA, crearConversacionIA, listarConversacionesIA } from "@/lib/ia/conversaciones";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function esRedireccionAuth(error: unknown): boolean {
  return typeof error === "object" && error !== null &&
    "digest" in error && typeof error.digest === "string" &&
    error.digest.startsWith("NEXT_REDIRECT;");
}

export async function GET(request: Request) {
  try {
    const termino = new URL(request.url).searchParams.get("q")?.trim();
    const conversaciones = termino
      ? await buscarConversacionesIA(termino)
      : await listarConversacionesIA();
    return NextResponse.json({ success: true, conversaciones }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (esRedireccionAuth(error)) return NextResponse.json({ error: "Autenticación requerida." }, { status: 401 });
    if (error instanceof Error && error.message.includes("permiso")) return NextResponse.json({ error: "No autorizado." }, { status: 403 });
    if (error instanceof Error && error.message.startsWith("La búsqueda")) return NextResponse.json({ error: error.message }, { status: 400 });
    console.error("[api:ia:conversaciones] No se pudo listar el historial.");
    return NextResponse.json({ error: "No se pudo cargar el historial." }, { status: 500 });
  }
}

export async function POST() {
  try {
    const conversacion = await crearConversacionIA();
    return NextResponse.json({ success: true, conversacion }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (esRedireccionAuth(error)) {
      return NextResponse.json({ error: "Autenticación requerida." }, { status: 401 });
    }
    if (error instanceof Error && error.message.includes("permiso")) {
      return NextResponse.json({ error: "No autorizado." }, { status: 403 });
    }
    console.error("[api:ia:conversaciones] No se pudo crear la conversación.");
    return NextResponse.json({ error: "No se pudo crear la conversación." }, { status: 500 });
  }
}
