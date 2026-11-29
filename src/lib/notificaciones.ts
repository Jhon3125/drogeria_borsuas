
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
    reactivarResueltas?: boolean;
};

const ROLES_ADMIN: RolUsuario[] = ["SUPER_ADMIN", "ADMIN"];

export async function crearNotificaciones(
    tx: Prisma.TransactionClient,
    notificacion: NuevaNotificacion
) {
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

    const rolesDestino = [
        ...new Set<RolUsuario>([
            ...ROLES_ADMIN,
            ...notificacion.roles,
        ]),
    ];

    const usuarios = await tx.usuario.findMany({
        where: {
            estado: "ACTIVO",
            rol: { in: rolesDestino },
        },
        select: { id: true },
    });

    if (usuarios.length === 0) return;

    const prioridad = notificacion.prioridad ?? "INFO";

    // Reactivar únicamente notificaciones que ya estaban resueltas.
    if (notificacion.reactivarResueltas) {
        await tx.notificacion.updateMany({
            where: {
                usuarioId: {
                    in: usuarios.map((usuario) => usuario.id),
                },
                claveUnica,
                resueltaEn: { not: null },
            },
            data: {
                categoria: notificacion.categoria,
                prioridad,
                titulo,
                mensaje,
                enlace,
                leidaEn: null,
                resueltaEn: null,
                actualizadaEn: new Date(),
            },
        });
    }

    // Crear notificaciones nuevas sin duplicar las existentes.
    await tx.notificacion.createMany({
        data: usuarios.map((usuario) => ({
            usuarioId: usuario.id,
            categoria: notificacion.categoria,
            prioridad,
            titulo,
            mensaje,
            enlace,
            claveUnica,
            actualizadaEn: new Date(),
        })),
        skipDuplicates: true,
    });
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
