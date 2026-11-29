
import { Prisma } from "@/generated/prisma/client";
import type {
    CategoriaNotificacion,
    PrioridadNotificacion,
    RolUsuario,
} from "@/generated/prisma/enums";

type NuevaNotificacion = {
    categoria: CategoriaNotificacion;
    prioridad?: PrioridadNotificacion;
    titulo: string;
    mensaje: string;
    enlace?: string | null;
    claveUnica: string;
    roles: readonly RolUsuario[];
    usuarioIds?: readonly number[];
    reactivarResueltas?: boolean;
};

const ROLES_ADMIN: RolUsuario[] = ["SUPER_ADMIN", "ADMIN"];

export async function crearNotificaciones(
    tx: Prisma.TransactionClient,
    notificacion: NuevaNotificacion
) {
    return crearNotificacionesEnLote(tx, [notificacion]);
}

export async function crearNotificacionesEnLote(
    tx: Prisma.TransactionClient,
    notificaciones: readonly NuevaNotificacion[]
) {
    if (notificaciones.length === 0) return;

    const preparadas = notificaciones.map((notificacion) => {
        const titulo = notificacion.titulo.trim();
        const mensaje = notificacion.mensaje.trim();
        const claveUnica = notificacion.claveUnica.trim();
        const enlace = notificacion.enlace?.trim() || null;

        if (enlace && enlace.length > 300) {
            throw new Error("El enlace de la notificación es demasiado largo.");
        }
        if (!titulo || titulo.length > 160) {
            throw new Error("El título de la notificación no es válido.");
        }
        if (!mensaje || !claveUnica || claveUnica.length > 191) {
            throw new Error("Los datos de la notificación no son válidos.");
        }

        return { ...notificacion, titulo, mensaje, claveUnica, enlace };
    });

    const rolesDestino = [...new Set<RolUsuario>([
        ...ROLES_ADMIN,
        ...preparadas.flatMap((notificacion) => notificacion.roles),
    ])];
    const usuarioIdsDestino = [...new Set(
        preparadas.flatMap((notificacion) => notificacion.usuarioIds ?? [])
            .filter((id) => Number.isSafeInteger(id) && id > 0)
    )];

    const usuarios = await tx.usuario.findMany({
        where: {
            estado: "ACTIVO",
            OR: [
                { rol: { in: rolesDestino } },
                ...(usuarioIdsDestino.length
                    ? [{ id: { in: usuarioIdsDestino } }]
                    : []),
            ],
        },
        select: { id: true, rol: true },
    });
    if (usuarios.length === 0) return;

    const ahora = new Date();
    const paraCrear = [];

    for (const notificacion of preparadas) {
        const rolesNotificacion = new Set<RolUsuario>([
            ...ROLES_ADMIN,
            ...notificacion.roles,
        ]);
        const idsNotificacion = new Set(notificacion.usuarioIds ?? []);
        const destinatarios = usuarios.filter((usuario) =>
            rolesNotificacion.has(usuario.rol) || idsNotificacion.has(usuario.id)
        );
        if (destinatarios.length === 0) continue;

        const prioridad = notificacion.prioridad ?? "INFO";
        const where = {
            usuarioId: { in: destinatarios.map((usuario) => usuario.id) },
            claveUnica: notificacion.claveUnica,
        };
        const contenido = {
            categoria: notificacion.categoria,
            prioridad,
            titulo: notificacion.titulo,
            mensaje: notificacion.mensaje,
            enlace: notificacion.enlace,
            actualizadaEn: ahora,
        };

        if (notificacion.reactivarResueltas) {
            await tx.notificacion.updateMany({
                where: { ...where, resueltaEn: { not: null } },
                data: { ...contenido, leidaEn: null, resueltaEn: null },
            });
        }

        // Actualiza el contenido activo sin cambiar su estado de lectura.
        await tx.notificacion.updateMany({
            where: { ...where, resueltaEn: null },
            data: contenido,
        });

        paraCrear.push(...destinatarios.map((usuario) => ({
            usuarioId: usuario.id,
            ...contenido,
            claveUnica: notificacion.claveUnica,
        })));
    }

    await tx.notificacion.createMany({ data: paraCrear, skipDuplicates: true });
}
export async function resolverNotificacion(
    tx: Prisma.TransactionClient,
    claveUnica: string
) {
    const clave = claveUnica.trim();

    if (!clave || clave.length > 191) {
        throw new Error("La clave de notificación no es válida.");
    }

    await tx.notificacion.updateMany({
        where: {
            claveUnica: clave,
            resueltaEn: null,
        },
        data: {
            resueltaEn: new Date(),
            actualizadaEn: new Date(),
        },
    });
}
