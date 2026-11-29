
import { prisma } from "@/lib/prisma";
import { consultarInventarioRespaldado } from "@/lib/inventario/lotes-respaldados";
import {
    crearNotificaciones,
    resolverNotificacion,
} from "@/lib/notificaciones";

const CLAVE_STOCK_MINIMO = "stock-minimo:";

export async function sincronizarAlertasStockMinimo() {
    // 1. Obtener el inventario respaldado, incluyendo productos sin lotes.
    const inventario = await consultarInventarioRespaldado({
        incluirSinLotes: true,
    });

    // 2. Identificar productos activos por debajo de su stock mínimo.
    const productosBajoMinimo = inventario.filter(
        (producto) =>
            producto.estado &&
            producto.stockMinimo > 0 &&
            producto.stockAptoVenta <= producto.stockMinimo
    );

    const clavesActivas = new Set(
        productosBajoMinimo.map(
            (producto) => `${CLAVE_STOCK_MINIMO}${producto.id}`
        )
    );

    let alertasResueltas = 0;

    // 3. Crear o reactivar las alertas correspondientes.
    await prisma.$transaction(async (tx) => {
        for (const producto of productosBajoMinimo) {
            await crearNotificaciones(tx, {
                categoria: "INVENTARIO",
                prioridad: "ADVERTENCIA",
                titulo: "Stock por debajo del mínimo",
                mensaje:
                    `${producto.nombre} (${producto.codigo}) tiene ` +
                    `${producto.stockAptoVenta} unidades aptas para venta. ` +
                    `El stock mínimo configurado es de ${producto.stockMinimo} unidades.`,
                enlace: "/dashboard/productos",
                claveUnica: `${CLAVE_STOCK_MINIMO}${producto.id}`,
                roles: ["ALMACEN"],
                reactivarResueltas: true,
            });
        }

        // 4. Buscar alertas anteriores que continúan sin resolverse.
        const alertasPendientes = await tx.notificacion.findMany({
            where: {
                claveUnica: {
                    startsWith: CLAVE_STOCK_MINIMO,
                },
                resueltaEn: null,
            },
            select: {
                claveUnica: true,
            },
            distinct: ["claveUnica"],
        });

        // 5. Resolver alertas cuyo producto ya no está bajo el mínimo.
        for (const alerta of alertasPendientes) {
            if (!clavesActivas.has(alerta.claveUnica)) {
                await resolverNotificacion(tx, alerta.claveUnica);
                alertasResueltas++;
            }
        }
    });

    return {
        productosEvaluados: inventario.length,
        productosBajoMinimo: productosBajoMinimo.length,
        alertasResueltas,
    };
}
