import { NextResponse } from "next/server";
import { consultarAsistenteIA } from "@/lib/ia/asistente";
import { obtenerConversacionIA } from "@/lib/ia/conversaciones";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_PREGUNTA = 8_000;

function esRedireccionAuth(error: unknown): boolean {
  return typeof error === "object" && error !== null &&
    "digest" in error && typeof error.digest === "string" &&
    error.digest.startsWith("NEXT_REDIRECT;");
}

function validarId(valor: string): number | null {
  if (!/^\d+$/.test(valor)) return null;
  const id = Number(valor);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function validarCuerpo(valor: unknown): { pregunta: string; reintentar: boolean } | null {
  if (typeof valor !== "object" || valor === null || Array.isArray(valor)) return null;
  const cuerpo = valor as Record<string, unknown>;
  if (Object.keys(cuerpo).some((clave) => clave !== "pregunta" && clave !== "reintentar") || !Object.hasOwn(cuerpo, "pregunta")) return null;
  if (cuerpo.reintentar !== undefined && typeof cuerpo.reintentar !== "boolean") return null;
  if (typeof cuerpo.pregunta !== "string") return null;
  const pregunta = cuerpo.pregunta.trim();
  if (!pregunta || pregunta.length > MAX_PREGUNTA) return null;
  return { pregunta, reintentar: cuerpo.reintentar === true };
}

async function resolverId(context: { params: Promise<{ id: string }> }): Promise<number | null> {
  const params = await context.params;
  return validarId(params.id);
}

function respuestaAuth(error: unknown) {
  if (esRedireccionAuth(error)) return NextResponse.json({ error: "Autenticación requerida." }, { status: 401 });
  if (error instanceof Error && error.message.includes("permiso")) return NextResponse.json({ error: "No autorizado." }, { status: 403 });
  return null;
}

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  let id: number | null;
  try {
    id = await resolverId(context);
  } catch {
    return NextResponse.json({ error: "No se pudieron leer los parámetros de la solicitud." }, { status: 400 });
  }
  if (id === null) return NextResponse.json({ error: "El ID de conversación no es válido." }, { status: 400 });

  try {
    const conversacion = await obtenerConversacionIA(id);
    if (!conversacion) return NextResponse.json({ error: "Conversación no encontrada." }, { status: 404 });
    return NextResponse.json({ success: true, conversacion }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const authError = respuestaAuth(error);
    if (authError) return authError;
    console.error("[api:ia:mensajes] No se pudo cargar la conversación.");
    return NextResponse.json({ error: "No se pudo cargar la conversación." }, { status: 500 });
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  let cuerpo: unknown;
  try {
    cuerpo = await request.json();
  } catch {
    return NextResponse.json({ error: "El cuerpo debe contener JSON válido." }, { status: 400 });
  }

  const entrada = validarCuerpo(cuerpo);
  if (!entrada) {
    return NextResponse.json(
      { error: `Envía únicamente una pregunta de texto de 1 a ${MAX_PREGUNTA} caracteres.` },
      { status: 400 }
    );
  }

  let conversacionId: number;
  try {
    const params = await context.params;
    const id = validarId(params.id);
    if (id === null) return NextResponse.json({ error: "El ID de conversación no es válido." }, { status: 400 });
    conversacionId = id;
  } catch {
    return NextResponse.json({ error: "No se pudieron leer los parámetros de la solicitud." }, { status: 400 });
  }

  try {
    const resultado = await consultarAsistenteIA(conversacionId, entrada.pregunta, { reintentar: entrada.reintentar });
    return NextResponse.json({ success: true, ...resultado }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (esRedireccionAuth(error)) {
      return NextResponse.json({ error: "Autenticación requerida." }, { status: 401 });
    }
    if (error instanceof Error && error.message.includes("permiso")) {
      return NextResponse.json({ error: "No autorizado." }, { status: 403 });
    }
    if (error instanceof Error && error.message === "Conversación no encontrada.") {
      return NextResponse.json({ error: "Conversación no encontrada." }, { status: 404 });
    }
    if (error instanceof Error && error.message === "No hay una pregunta pendiente coincidente para reintentar.") {
      return NextResponse.json({ error: "No existe una pregunta pendiente para reintentar." }, { status: 409 });
    }
    console.error("[api:ia:mensajes] No se pudo procesar la pregunta.");
    return NextResponse.json({ error: "No se pudo procesar la pregunta del asistente." }, { status: 500 });
  }
}
