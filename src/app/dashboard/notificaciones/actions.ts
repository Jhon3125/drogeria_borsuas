"use server";

import { prisma } from "@/lib/prisma";
import { usuarioVigente } from "@/lib/guard";
import { exigirRol } from "@/lib/guard";
import { sincronizarAlertasStockMinimo } from "@/lib/notificaciones/sincronizar-alertas";

export async function obtenerResumenNotificaciones() {
    const usuario = await usuarioVigente();
    const usuarioId = Number(usuario.id);

    const puedeEjecutarPrueba =
        usuario.rol === "SUPER_ADMIN" || usuario.rol === "ADMIN";

    const [notificaciones, noLeidas] = await Promise.all([
        prisma.notificacion.findMany({
            where: { usuarioId },
            orderBy: { actualizadaEn: "desc" },
            take: 10,
            select: {
                id: true,
                categoria: true,
                prioridad: true,
                titulo: true,
                mensaje: true,
                enlace: true,
                leidaEn: true,
                resueltaEn: true,
                creadaEn: true,
                actualizadaEn: true,
            },
        }),

        prisma.notificacion.count({
            where: {
                usuarioId,
                leidaEn: null,
            },
        }),
    ]);

    return {
        notificaciones: notificaciones.map((notificacion) => ({
            ...notificacion,
            leidaEn: notificacion.leidaEn?.toISOString() ?? null,
            resueltaEn: notificacion.resueltaEn?.toISOString() ?? null,
            creadaEn: notificacion.creadaEn.toISOString(),
            actualizadaEn: notificacion.actualizadaEn.toISOString(),
        })),
        noLeidas,
        puedeEjecutarPrueba,
    };
}

export async function marcarNotificacionLeida(id: number) {
    const usuario = await usuarioVigente();
    const usuarioId = Number(usuario.id);

    if (!Number.isSafeInteger(id) || id <= 0) {
        throw new Error("El identificador de la notificación no es válido.");
    }

    const actualizado = await prisma.notificacion.updateMany({
        where: {
            id,
            usuarioId,
            leidaEn: null,
        },
        data: {
            leidaEn: new Date(),
        },
    });

    return { success: true, changed: actualizado.count === 1 };
}

export async function marcarTodasLeidas() {
    const usuario = await usuarioVigente();
    const usuarioId = Number(usuario.id);

    await prisma.notificacion.updateMany({
        where: {
            usuarioId,
            leidaEn: null,
        },
        data: {
            leidaEn: new Date(),
        },
    });

    return { success: true };
}

export async function ejecutarPruebaAlertasStock() {
    await exigirRol(["SUPER_ADMIN", "ADMIN"]);

    return await sincronizarAlertasStockMinimo();
}
