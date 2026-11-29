import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { sincronizarAlertasStockMinimo } from "@/lib/notificaciones/sincronizar-alertas";

export const runtime = "nodejs";

export async function POST(request: Request) {
    const secreto = process.env.CRON_SECRET;
    const autorizacion = request.headers.get("authorization") ?? "";
    const esperado = secreto ? `Bearer ${secreto}` : "";
    const recibidoBuffer = Buffer.from(autorizacion);
    const esperadoBuffer = Buffer.from(esperado);

    if (
        !secreto ||
        recibidoBuffer.length !== esperadoBuffer.length ||
        !timingSafeEqual(recibidoBuffer, esperadoBuffer)
    ) {
        console.warn("[cron:notificaciones] Solicitud no autorizada.");
        return NextResponse.json({ error: "No autorizado." }, { status: 401 });
    }

    const inicio = Date.now();
    try {
        const resultado = await sincronizarAlertasStockMinimo();
        console.info("[cron:notificaciones] Sincronización completada.", {
            ...resultado,
            duracionMs: Date.now() - inicio,
        });
        return NextResponse.json({ success: true, ...resultado });
    } catch (error) {
        console.error("[cron:notificaciones] Error al sincronizar alertas.", error);
        return NextResponse.json({ error: "No se pudieron sincronizar las alertas." }, { status: 500 });
    }
}
