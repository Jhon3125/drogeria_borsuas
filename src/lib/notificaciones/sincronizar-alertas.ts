import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { crearNotificacionesEnLote, resolverNotificacion } from "@/lib/notificaciones";

const CLAVE_STOCK_MINIMO = "stock-minimo:";
const CLAVE_VENCIMIENTO = "lote-por-vencer:";

function obtenerHoyPeru(): string {
    const partes = new Intl.DateTimeFormat("en-US", {
        timeZone: "America/Lima",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
    }).formatToParts(new Date());
    const parte = (tipo: string) => partes.find((item) => item.type === tipo)?.value ?? "";
    return `${parte("year")}-${parte("month")}-${parte("day")}`;
}

async function sincronizarDentroDeTransaccion(
    tx: Prisma.TransactionClient,
    productoIds?: readonly number[]
) {
    if (productoIds && productoIds.length === 0) {
        return { productosEvaluados: 0, productosBajoMinimo: 0, lotesPorVencer: 0, alertasResueltas: 0 };
    }

    const [productos, configuracion] = await Promise.all([
      tx.producto.findMany({
        where: productoIds ? { id: { in: [...new Set(productoIds)] } } : undefined,
        select: {
            id: true,
            codigo: true,
            nombre: true,
            estado: true,
            stockMinimo: true,
            lotes: {
                select: {
                    fechaVencimiento: true,
                    cantidadInicial: true,
                    cantidadDisponible: true,
                    estadoCalidad: true,
                    recepciones: { select: { cantidad: true } },
                    retenciones: {
                        where: { estado: "ACTIVA" },
                        select: { cantidad: true },
                    },
                },
            },
        },
      }),
      tx.configuracionSistema.findUnique({ where: { id: 1 }, select: { diasAlertaVencimiento: true } }),
    ]);

    const hoy = obtenerHoyPeru();
    const bajoMinimo = productos.flatMap((producto) => {
        const stockAptoVenta = producto.lotes.reduce((total, lote) => {
            const recibido = lote.recepciones.reduce((suma, recepcion) => suma + recepcion.cantidad, 0);
            const retenido = lote.retenciones.reduce((suma, retencion) => suma + retencion.cantidad, 0);
            const respaldado = lote.recepciones.length > 0 &&
                lote.cantidadInicial <= recibido &&
                lote.cantidadDisponible >= 0 &&
                lote.cantidadDisponible <= lote.cantidadInicial &&
                retenido <= lote.cantidadDisponible;
            if (!respaldado) return total;

            const vencimiento = lote.fechaVencimiento.toISOString().slice(0, 10);
            const apto = producto.estado && lote.estadoCalidad === "DISPONIBLE" && vencimiento >= hoy;
            return total + (apto ? Math.max(0, lote.cantidadDisponible - retenido) : 0);
        }, 0);

        return producto.estado && producto.stockMinimo > 0 && stockAptoVenta <= producto.stockMinimo
            ? [{ ...producto, stockAptoVenta }]
            : [];
    });

    const clavesActivas = new Set(bajoMinimo.map((producto) => `${CLAVE_STOCK_MINIMO}${producto.id}`));
    await crearNotificacionesEnLote(tx, bajoMinimo.map((producto) => ({
            categoria: "INVENTARIO",
            prioridad: "ADVERTENCIA",
            titulo: "Stock por debajo del mínimo",
            mensaje: `${producto.nombre} (${producto.codigo}) tiene ${producto.stockAptoVenta} unidades aptas para venta; su mínimo es ${producto.stockMinimo}.`,
            enlace: "/dashboard/productos",
            claveUnica: `${CLAVE_STOCK_MINIMO}${producto.id}`,
            roles: ["ALMACEN"],
            reactivarResueltas: true,
        })));

    const diasAlerta = configuracion?.diasAlertaVencimiento ?? 30;
    const limiteVencimiento = new Date(`${hoy}T00:00:00.000Z`);
    limiteVencimiento.setUTCDate(limiteVencimiento.getUTCDate() + diasAlerta);
    const lotes = await tx.lote.findMany({
      where: {
        ...(productoIds ? { productoId: { in: [...new Set(productoIds)] } } : {}),
        cantidadDisponible: { gt: 0 },
        fechaVencimiento: { lte: limiteVencimiento },
        producto: { estado: true },
      },
      select: {
        id: true,
        numeroLote: true,
        cantidadDisponible: true,
        fechaVencimiento: true,
        producto: { select: { id: true, codigo: true, nombre: true } },
      },
    });
    const clavesVencimientoActivas = new Set(lotes.map((lote) => `${CLAVE_VENCIMIENTO}${lote.id}`));
    await crearNotificacionesEnLote(tx, lotes.map((lote) => ({
      categoria: "INVENTARIO",
      prioridad: "ADVERTENCIA",
      titulo: "Lote próximo a vencer",
      mensaje: `${lote.producto.nombre} (${lote.producto.codigo}), lote ${lote.numeroLote}: ${lote.cantidadDisponible} unidades; vence el ${lote.fechaVencimiento.toISOString().slice(0, 10)}.`,
      enlace: `/dashboard/lotes`,
      claveUnica: `${CLAVE_VENCIMIENTO}${lote.id}`,
      roles: ["ALMACEN"],
      reactivarResueltas: true,
    })));

    const clavesStock = productoIds
      ? [...new Set(productoIds.map((id) => `${CLAVE_STOCK_MINIMO}${id}`))]
      : undefined;
    const clavesLoteConciliables = productoIds
      ? (await tx.lote.findMany({
          where: { productoId: { in: [...new Set(productoIds)] } },
          select: { id: true },
        })).map(({ id }) => `${CLAVE_VENCIMIENTO}${id}`)
      : undefined;
    const alertasPendientes = (productoIds && productoIds.length === 0)
        ? []
        : await tx.notificacion.findMany({
            where: {
                OR: [
                  { claveUnica: clavesStock ? { in: clavesStock } : { startsWith: CLAVE_STOCK_MINIMO } },
                  { claveUnica: clavesLoteConciliables ? { in: clavesLoteConciliables } : { startsWith: CLAVE_VENCIMIENTO } },
                ],
                resueltaEn: null,
            },
            select: { claveUnica: true },
            distinct: ["claveUnica"],
        });

    let alertasResueltas = 0;
    for (const alerta of alertasPendientes) {
        if (
          (alerta.claveUnica.startsWith(CLAVE_STOCK_MINIMO) && !clavesActivas.has(alerta.claveUnica)) ||
          (alerta.claveUnica.startsWith(CLAVE_VENCIMIENTO) && !clavesVencimientoActivas.has(alerta.claveUnica))
        ) {
            await resolverNotificacion(tx, alerta.claveUnica);
            alertasResueltas++;
        }
    }

    return {
        productosEvaluados: productos.length,
        productosBajoMinimo: bajoMinimo.length,
        lotesPorVencer: lotes.length,
        alertasResueltas,
    };
}

export async function sincronizarAlertasStockMinimo(
    tx?: Prisma.TransactionClient,
    productoIds?: readonly number[]
) {
    if (tx) return sincronizarDentroDeTransaccion(tx, productoIds);

    return prisma.$transaction(
        (transaccion) => sincronizarDentroDeTransaccion(transaccion, productoIds),
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
    );
}
