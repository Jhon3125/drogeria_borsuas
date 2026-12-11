"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { exigirRol } from "@/lib/guard";
import { crearNotificaciones } from "@/lib/notificaciones";
import { sincronizarAlertasStockMinimo } from "@/lib/notificaciones/sincronizar-alertas";

const ADMIN = ["SUPER_ADMIN", "ADMIN"] as const;
const GESTION = ["SUPER_ADMIN", "ADMIN", "ALMACEN"] as const;
function numero(d: FormData, clave: string) {
  const v = Number(d.get(clave));
  if (!Number.isSafeInteger(v) || v <= 0) throw new Error(`Valor inválido: ${clave}`);
  return v;
}
function texto(d: FormData, clave: string, max: number) {
  const v = String(d.get(clave) ?? "").trim();
  if (!v || v.length > max) throw new Error(`Valor inválido: ${clave}`);
  return v;
}

async function bloquearLote(
  tx: Prisma.TransactionClient,
  loteId: number
) {
  await tx.$queryRaw<{ adquirido: number }[]>`
    SELECT 1::integer AS adquirido
    FROM pg_advisory_xact_lock(847202, ${loteId})
  `;
}

function exito(path: string) {
  revalidatePath("/dashboard/logistica/vehiculos");
  revalidatePath("/dashboard/logistica/rutas");
  revalidatePath("/dashboard/logistica/despachos");
  redirect(path);
}

export async function guardarVehiculo(d: FormData) {
  await exigirRol([...ADMIN]);
  const placa = texto(d, "placa", 12).toUpperCase();
  if (!/^[A-Z0-9-]{5,12}$/.test(placa)) throw new Error("Placa inválida.");
  const modelo = texto(d, "modelo", 100);
  const capacidad = texto(d, "capacidad", 80);
  await prisma.vehiculo.create({ data: { placa, modelo, capacidad } });
  exito("/dashboard/logistica/vehiculos?ok=creado");
}
export async function cambiarVehiculo(d: FormData) {
  await exigirRol([...ADMIN]);
  const id = numero(d, "id");
  const vehiculo = await prisma.vehiculo.findUnique({ where: { id } });
  if (!vehiculo) throw new Error("Vehículo inexistente.");
  if (vehiculo.estado) {
    const asignadas = await prisma.hojaRuta.count({
      where: {
        vehiculoId: id,
        despachos: {
          some: {
            OR: [
              { estado: { in: ["PENDIENTE", "SALIDA_CONFIRMADA", "EN_RUTA"] } },
              {
                estado: "REPROGRAMADO",
                salidaInventarioEn: { not: null },
                devolucionInventarioEn: null,
              },
            ],
          },
        },
      },
    });
    if (asignadas) {
      redirect(
        "/dashboard/logistica/vehiculos?error=vehiculo-con-rutas-activas"
      );
    }
  }
  await prisma.vehiculo.update({ where: { id }, data: { estado: !vehiculo.estado } });
  exito("/dashboard/logistica/vehiculos?ok=actualizado");
}

export async function consultarRecursosOcupados(fechaRaw: string) {
  await exigirRol([...GESTION]);

  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(fechaRaw) ||
    Number.isNaN(Date.parse(`${fechaRaw}T12:00:00Z`))
  ) {
    throw new Error("Fecha inválida.");
  }

  const diaInicio = new Date(`${fechaRaw}T00:00:00.000Z`);
  const diaFin = new Date(diaInicio.getTime() + 86400000);

  const rutasActivas = await prisma.hojaRuta.findMany({
    where: {
      OR: [
        {
          fecha: { gte: diaInicio, lt: diaFin },
          despachos: {
            some: {
              estado: { in: ["PENDIENTE", "SALIDA_CONFIRMADA", "EN_RUTA"] },
            },
          },
        },
        {
          despachos: {
            some: {
              estado: "REPROGRAMADO",
              salidaInventarioEn: { not: null },
              devolucionInventarioEn: null,
            },
          },
        },
      ],
    },
    select: {
      conductorId: true,
      vehiculoId: true,
    },
  });

  return {
    conductoresOcupados: [
      ...new Set(rutasActivas.map((ruta) => ruta.conductorId)),
    ],
    vehiculosOcupados: [
      ...new Set(rutasActivas.map((ruta) => ruta.vehiculoId)),
    ],
  };
}

export async function crearRuta(d: FormData) {
  await exigirRol([...GESTION]);
  const conductorId = numero(d, "conductorId");
  const vehiculoId = numero(d, "vehiculoId");
  const ids = [...new Set(d.getAll("ventaIds").map(Number))];
  if (!ids.length || ids.length > 50 || ids.some(id => !Number.isSafeInteger(id) || id <= 0)) throw new Error("Selecciona entre 1 y 50 órdenes válidas.");
  const fechaRaw = texto(d, "fecha", 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fechaRaw) || Number.isNaN(Date.parse(`${fechaRaw}T12:00:00Z`))) throw new Error("Fecha inválida.");
  const resultado = await prisma.$transaction(async tx => {
    const [conductor, vehiculo, ventas] = await Promise.all([
      tx.usuario.findFirst({ where: { id: conductorId, rol: "CONDUCTOR", estado: "ACTIVO" } }),
      tx.vehiculo.findFirst({ where: { id: vehiculoId, estado: true } }),
      tx.venta.findMany({
        where: { id: { in: ids }, estado: { not: "ANULADA" }, saldoPendiente: { lte: 0 }, importeTotal: { gt: 0 }, despachos: { every: { estado: "REPROGRAMADO", devolucionInventarioEn: { not: null } } } }, select: {
          id: true,
          importeTotal: true,
          pagos: {
            select: { monto: true },
          },
          detalles: {
            select: {
              cantidad: true,
              asignacionesLote: {
                select: { cantidad: true },
              },
            },
          },
        }
      })
    ]);
    if (!conductor || !vehiculo) throw new Error("Conductor o vehículo no disponible.");
    if (ventas.length !== ids.length) {
      throw new Error("Hay ventas anuladas, sin importe válido o con un despacho sin devolución confirmada.");
    }

    const hayVentasConDeuda = ventas.some((venta) => {
      const totalPagado = venta.pagos.reduce(
        (total, pago) => total.add(pago.monto),
        new Prisma.Decimal(0)
      );

      return totalPagado.lessThan(venta.importeTotal);
    });

    if (hayVentasConDeuda) {
      throw new Error("Hay ventas con saldo pendiente. Registra los cobros antes de programar la ruta.");
    }
    if (ventas.some(v => v.detalles.length === 0 || v.detalles.some(det => det.asignacionesLote.reduce((n, a) => n + a.cantidad, 0) < det.cantidad))) throw new Error("Hay ventas sin lotes suficientes asignados.");
    const fecha = new Date(`${fechaRaw}T12:00:00.000Z`);
    const diaInicio = new Date(`${fechaRaw}T00:00:00.000Z`);
    const diaFin = new Date(diaInicio.getTime() + 86400000);
    const duplicados = await tx.hojaRuta.count({
      where: {
        AND: [
          { OR: [{ conductorId }, { vehiculoId }] },
          {
            OR: [
              {
                fecha: { gte: diaInicio, lt: diaFin },
                despachos: {
                  some: {
                    estado: { in: ["PENDIENTE", "SALIDA_CONFIRMADA", "EN_RUTA"] },
                  },
                },
              },
              {
                despachos: {
                  some: {
                    estado: "REPROGRAMADO",
                    salidaInventarioEn: { not: null },
                    devolucionInventarioEn: null,
                  },
                },
              },
            ],
          },
        ],
      },
    });
    if (duplicados) {
      return "conductor-o-vehiculo-ocupado" as const;
    }
    const hojaRuta = await tx.hojaRuta.create({
      data: {
        conductorId,
        vehiculoId,
        fecha,
        despachos: {
          create: ids.map((ventaId) => ({ ventaId })),
        },
      },
    });

    await crearNotificaciones(tx, {
      categoria: "LOGISTICA",
      prioridad: "INFO",
      titulo: "Nueva ruta programada",
      mensaje: `Se programó la ruta #${hojaRuta.id} con ${ids.length} venta(s).`,
      enlace: "/dashboard/logistica/rutas",
      claveUnica: `logistica:ruta:${hojaRuta.id}:programada`,
      roles: ["ALMACEN"],
    });
    return "creada" as const;
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

  if (resultado === "conductor-o-vehiculo-ocupado") {
    redirect(
      "/dashboard/logistica/rutas?error=conductor-o-vehiculo-ocupado"
    );
  }

  if (resultado !== "creada") {
    throw new Error("No se pudo programar la ruta.");
  }

  exito("/dashboard/logistica/rutas?ok=creada");
}

/** Acción específica para confirmar la salida física desde Almacén. */
export async function confirmarSalidaDespacho(d: FormData) {
  d.set("estado", "SALIDA_CONFIRMADA");
  return procesarEstadoDespacho(d);
}

/** El conductor inicia el recorrido después de que Almacén confirmó la salida. */
export async function iniciarRecorridoDespacho(d: FormData) {
  const usuario = await exigirRol(["CONDUCTOR"]);
  const id = numero(d, "id");
  await prisma.$transaction(async tx => {
    const despacho = await tx.despacho.findUnique({
      where: { id },
      include: { hojaRuta: true, detalles: { select: { id: true } }, venta: true },
    });
    if (!despacho) throw new Error("Despacho inexistente.");
    if (despacho.hojaRuta?.conductorId !== Number(usuario.id)) throw new Error("No es tu despacho.");
    if (!despacho.hojaRuta || despacho.detalles.length > 0) {
      throw new Error("Despacho parcial o sin hoja de ruta: gestiona el recorrido desde su flujo específico.");
    }
    if (despacho.estado !== "SALIDA_CONFIRMADA" || !despacho.salidaInventarioEn) {
      throw new Error("Almacén debe confirmar la salida física antes de iniciar el recorrido.");
    }
    if (despacho.venta.estado === "ANULADA") throw new Error("La venta está anulada.");
    const actualizado = await tx.despacho.updateMany({
      where: { id, estado: "SALIDA_CONFIRMADA", salidaInventarioEn: { not: null } },
      data: { estado: "EN_RUTA" },
    });
    if (actualizado.count !== 1) throw new Error("Otro usuario modificó el despacho. Recarga la pantalla.");
    await tx.historialDespacho.create({
      data: {
        despachoId: id,
        usuarioId: Number(usuario.id),
        estadoAnterior: "SALIDA_CONFIRMADA",
        estadoNuevo: "EN_RUTA",
      },
    });
    await crearNotificaciones(tx, {
      categoria: "LOGISTICA",
      prioridad: "INFO",
      titulo: "Despacho iniciado",
      mensaje: `El despacho #${id} de la venta #${despacho.ventaId} inició su recorrido.`,
      enlace: `/dashboard/logistica/despachos/${id}`,
      claveUnica: `logistica:despacho:${id}:EN_RUTA`,
      roles: ["ALMACEN"],
    });
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 20000 });
  revalidatePath("/dashboard/logistica/despachos");
  revalidatePath("/dashboard/logistica/rutas");
  redirect(destinoDespacho(d, id) + "?ok=en-ruta");
}

/** Registra entrega o reprogramación; no modifica existencias. */
export async function actualizarDespacho(d: FormData) {
  const estado = String(d.get("estado"));
  if (!["ENTREGADO", "REPROGRAMADO"].includes(estado)) {
    throw new Error("Esta acción solo permite registrar una entrega o reprogramación.");
  }
  return procesarEstadoDespacho(d);
}

async function procesarEstadoDespacho(d: FormData) {
  const estado = String(d.get("estado"));
  const usuario = estado === "SALIDA_CONFIRMADA"
    ? await exigirRol(["ALMACEN", "ADMIN", "SUPER_ADMIN"])
    : estado === "ENTREGADO"
      ? await exigirRol(["CONDUCTOR"])
      : await exigirRol(["SUPER_ADMIN", "ADMIN", "ALMACEN", "CONDUCTOR"]);
  const id = numero(d, "id");
  if (!["SALIDA_CONFIRMADA", "ENTREGADO", "REPROGRAMADO"].includes(estado)) throw new Error("Estado inválido.");
  const observacion = String(d.get("observacion") ?? "").trim().slice(0, 500);
  if (estado === "REPROGRAMADO" && !observacion) throw new Error("Indica el motivo de la reprogramación.");
  const receptor = estado === "ENTREGADO" ? texto(d, "receptor", 120) : null;
  const adjunto = d.get("foto");
  let foto: { contenido: Uint8Array<ArrayBuffer>; tipoMime: string; nombre: string } | null = null;
  if (estado === "ENTREGADO") {
    if (!(adjunto instanceof File) || adjunto.size === 0) throw new Error("Adjunta una fotografía de la entrega.");
    if (adjunto.size > 3 * 1024 * 1024) throw new Error("La fotografía no puede superar 3 MB.");
    if (!["image/jpeg", "image/png", "image/webp"].includes(adjunto.type)) throw new Error("Solo se admiten imágenes JPG, PNG o WEBP.");
    const contenido = new Uint8Array<ArrayBuffer>(await adjunto.arrayBuffer());
    const jpg = contenido.length > 3 && contenido[0] === 0xff && contenido[1] === 0xd8 && contenido[2] === 0xff;
    const png = contenido.length > 8 && [137, 80, 78, 71, 13, 10, 26, 10].every((x, i) => contenido[i] === x);
    const webp = contenido.length > 12 && String.fromCharCode(...contenido.slice(0, 4)) === "RIFF" && String.fromCharCode(...contenido.slice(8, 12)) === "WEBP";
    if (!((adjunto.type === "image/jpeg" && jpg) || (adjunto.type === "image/png" && png) || (adjunto.type === "image/webp" && webp))) throw new Error("El contenido no corresponde a una imagen válida.");
    foto = { contenido, tipoMime: adjunto.type, nombre: adjunto.name.slice(0, 150) || "entrega" };
  }
  await prisma.$transaction(async tx => {
    const despacho = await tx.despacho.findUnique({
      where: { id }, include: {
        hojaRuta: true, detalles: { select: { id: true } },
        venta: {
          include: {
            pagos: {
              select: { monto: true },
            },
            detalles: {
              include: {
                asignacionesLote: true,
              },
            },
          },
        },
      },
    });
    if (!despacho) throw new Error("Despacho inexistente.");
    if (usuario.rol === "CONDUCTOR" && despacho.hojaRuta?.conductorId !== Number(usuario.id)) throw new Error("No es tu despacho.");
    // Esta acción trabaja con pedidos completos. Los despachos parciales/sin ruta
    // de main requieren su propio flujo para no descontar toda la venta dos veces.
    if (!despacho.hojaRuta || despacho.detalles.length > 0) {
      throw new Error("Despacho parcial o sin hoja de ruta: gestiona la entrega desde su flujo específico. No se modificó el inventario.");
    }
    if ((estado === "SALIDA_CONFIRMADA" && despacho.estado !== "PENDIENTE") ||
      (estado === "ENTREGADO" && despacho.estado !== "EN_RUTA") ||
      (estado === "REPROGRAMADO" && !["SALIDA_CONFIRMADA", "EN_RUTA"].includes(despacho.estado))) throw new Error("Transición de estado no permitida.");
    if (despacho.venta.estado === "ANULADA") throw new Error("La venta está anulada.");
    if (estado === "SALIDA_CONFIRMADA") {
      const totalPagado = despacho.venta.pagos.reduce(
        (total, pago) => total.add(pago.monto),
        new Prisma.Decimal(0)
      );

      if (totalPagado.lessThan(despacho.venta.importeTotal)) {
        throw new Error("La venta tiene saldo pendiente. No se puede confirmar la salida.");
      }
    }
    const resultado = await tx.despacho.updateMany({
      where: { id, estado: despacho.estado },
      data: {
        estado: estado as "SALIDA_CONFIRMADA" | "ENTREGADO" | "REPROGRAMADO", observacion: observacion || null,
        ...(estado === "SALIDA_CONFIRMADA" ? { salidaInventarioEn: new Date() } : {}),
        ...(estado === "ENTREGADO" ? { receptor, entregadoEn: new Date() } : {})
      },
    });
    if (resultado.count !== 1) throw new Error("Otro usuario modificó el despacho. Recarga la pantalla.");
    if (estado === "SALIDA_CONFIRMADA") {
      if (despacho.salidaInventarioEn) throw new Error("Este despacho ya registró salida de inventario.");
      if (despacho.venta.saldoPendiente.greaterThan(0)) throw new Error("La venta tiene saldo pendiente.");
      if (!despacho.venta.detalles.length) throw new Error("La venta no tiene productos.");
      const cantidades = new Map<number, { productoId: number; cantidad: number }>();
      for (const detalle of despacho.venta.detalles) {
        const asignado = detalle.asignacionesLote.reduce((n, a) => n + a.cantidad, 0);
        if (asignado !== detalle.cantidad) throw new Error("Los lotes asignados no coinciden con la venta.");
        for (const a of detalle.asignacionesLote) {
          const previo = cantidades.get(a.loteId);
          if (previo && previo.productoId !== detalle.productoId) throw new Error("Lote inconsistente.");
          cantidades.set(a.loteId, { productoId: detalle.productoId, cantidad: (previo?.cantidad ?? 0) + a.cantidad });
        }
      }

      const idsLotesOrdenados = [...cantidades.keys()].sort(
        (a, b) => a - b
      );

      for (const loteId of idsLotesOrdenados) {
        await bloquearLote(tx, loteId);
      }

      const ahora = new Date();

      for (const [loteId, item] of cantidades) {
        const descontado = await tx.lote.updateMany({
          where: {
            id: loteId,
            productoId: item.productoId,
            estadoCalidad: "DISPONIBLE",
            fechaVencimiento: { gt: ahora },
            cantidadDisponible: { gte: item.cantidad },
          },
          data: {
            cantidadDisponible: { decrement: item.cantidad },
          },
        });

        if (descontado.count !== 1) {
          throw new Error(
            `Stock insuficiente, lote vencido o bloqueado: ${loteId}.`
          );
        }

        const producto = await tx.producto.updateMany({
          where: {
            id: item.productoId,
            stockActual: { gte: item.cantidad },
          },
          data: {
            stockActual: { decrement: item.cantidad },
          },
        });

        if (producto.count !== 1) {
          throw new Error(`Stock global insuficiente: ${item.productoId}.`);
        }

        await tx.movimientoInventario.create({
          data: {
            loteId,
            productoId: item.productoId,
            usuarioId: Number(usuario.id),
            tipo: "SALIDA_VENTA",
            cantidad: item.cantidad,
            motivo: `Salida despacho #${id}, venta #${despacho.ventaId}`,
          },
        });
      }

      await tx.venta.update({
        where: { id: despacho.ventaId },
        data: { estado: "DESPACHADA" },
      });
      await sincronizarAlertasStockMinimo(
        tx,
        [...new Set([...cantidades.values()].map((item) => item.productoId))]
      );
    }

    if (estado === "ENTREGADO") {
      if (!despacho.salidaInventarioEn) throw new Error("La salida física no está registrada.");
      await tx.evidenciaEntrega.create({ data: { despachoId: id, ...foto! } });
      await tx.venta.update({ where: { id: despacho.ventaId }, data: { estado: "COMPLETADA" } });
    }
    await tx.historialDespacho.create({
      data: {
        despachoId: id, usuarioId: Number(usuario.id), estadoAnterior: despacho.estado,
        estadoNuevo: estado as "SALIDA_CONFIRMADA" | "ENTREGADO" | "REPROGRAMADO", observacion: observacion || null,
      }
    });
    if (estado === "SALIDA_CONFIRMADA") {
      await crearNotificaciones(tx, {
        categoria: "LOGISTICA",
        prioridad: "INFO",
        titulo: "Salida de mercadería confirmada",
        mensaje: `Almacén confirmó la salida física del despacho #${id} de la venta #${despacho.ventaId}.`,
        enlace: `/dashboard/logistica/despachos/${id}`,
        claveUnica: `logistica:despacho:${id}:SALIDA_CONFIRMADA`,
        roles: [],
        usuarioIds: despacho.hojaRuta ? [despacho.hojaRuta.conductorId] : [],
      });
    }

    if (estado === "ENTREGADO") {
      await crearNotificaciones(tx, {
        categoria: "VENTAS",
        prioridad: "INFO",
        titulo: "Venta entregada",
        mensaje: `El despacho #${id} de la venta #${despacho.ventaId} fue entregado correctamente.`,
        enlace: `/dashboard/ventas/${despacho.ventaId}`,
        claveUnica: `logistica:despacho:${id}:ENTREGADO`,
        roles: ["COMERCIAL"],
      });
    }

    if (estado === "REPROGRAMADO") {
      await crearNotificaciones(tx, {
        categoria: "LOGISTICA",
        prioridad: "ADVERTENCIA",
        titulo: "Despacho reprogramado",
        mensaje: `El despacho #${id} de la venta #${despacho.ventaId} fue reprogramado. Motivo: ${observacion}`,
        enlace: "/dashboard",
        claveUnica: `logistica:despacho:${id}:REPROGRAMADO`,
        roles: ["ALMACEN", "COMERCIAL"],
      });
    }
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 20000 });
  revalidatePath("/dashboard/ventas");
  revalidatePath(`/dashboard/logistica/despachos`);
  revalidatePath("/dashboard/logistica/rutas");
  revalidatePath("/dashboard/inventario");
  revalidatePath("/dashboard/inventario/movimientos");
  redirect(destinoDespacho(d, id) + "?ok=actualizado");
}


/** Reintegro físico de un despacho REPROGRAMADO, una sola vez y previa conformidad del almacén.
 * No reprograma automáticamente una nueva ruta ni modifica pagos.
 */
export async function recibirDevolucionDespacho(d: FormData) {
  const usuario = await exigirRol(["SUPER_ADMIN", "ADMIN", "ALMACEN"]);
  const id = numero(d, "id");
  const motivo = texto(d, "motivo", 500);

  if (d.get("inspeccion") !== "confirmada") throw new Error("Confirma que se recibieron y revisaron físicamente todas las unidades.");
  await prisma.$transaction(async tx => {
    const despacho = await tx.despacho.findUnique({
      where: { id },
      include: { detalles: { select: { id: true } }, venta: { include: { detalles: { include: { asignacionesLote: true } } } } },
    });
    if (!despacho || despacho.estado !== "REPROGRAMADO" || !despacho.salidaInventarioEn || despacho.devolucionInventarioEn) {
      throw new Error("Solo se reciben devoluciones de despachos reprogramados, con salida y sin devolución previa.");
    }
    if (despacho.detalles.length > 0 || !despacho.hojaRutaId) {
      throw new Error("La devolución parcial o sin ruta requiere su flujo específico; no se modificó el inventario.");
    }
    const cantidades = new Map<number, { productoId: number; cantidad: number }>();
    for (const det of despacho.venta.detalles) {
      const suma = det.asignacionesLote.reduce((n, a) => n + a.cantidad, 0);
      if (suma !== det.cantidad) throw new Error("Las asignaciones no coinciden con la venta.");
      for (const a of det.asignacionesLote) {
        const anterior = cantidades.get(a.loteId);
        if (anterior && anterior.productoId !== det.productoId) throw new Error("Lote inconsistente.");
        cantidades.set(a.loteId, { productoId: det.productoId, cantidad: (anterior?.cantidad ?? 0) + a.cantidad });
      }
    }
    if (!cantidades.size) throw new Error("El despacho no tiene unidades para reintegrar.");
    // Comprueba las salidas registradas: evita reintegrar mercadería sin salida auditable.
    const salidas = await tx.movimientoInventario.findMany({
      where: { tipo: "SALIDA_VENTA", motivo: `Salida despacho #${id}, venta #${despacho.ventaId}` },
      select: { loteId: true, productoId: true, cantidad: true },
    });
    const salidasAgrupadas = new Map<number, number>();
    for (const m of salidas) {
      if (m.loteId === null) throw new Error("La salida no contiene lote.");
      if (cantidades.get(m.loteId)?.productoId !== m.productoId) throw new Error("El producto de la salida no coincide.");
      salidasAgrupadas.set(m.loteId, (salidasAgrupadas.get(m.loteId) ?? 0) + m.cantidad);
    }
    if (salidasAgrupadas.size !== cantidades.size || [...cantidades].some(([loteId, item]) => salidasAgrupadas.get(loteId) !== item.cantidad)) {
      throw new Error("No se puede conciliar la devolución con las salidas originales. Revisión manual necesaria.");
    }
    const actualizado = await tx.despacho.updateMany({
      where: { id, estado: "REPROGRAMADO", devolucionInventarioEn: null },
      data: { devolucionInventarioEn: new Date(), devolucionMotivo: motivo },
    });
    if (actualizado.count !== 1) throw new Error("La devolución ya fue procesada.");
    for (const [loteId, item] of cantidades) {
      const lote = await tx.lote.findFirst({
        where: { id: loteId, productoId: item.productoId, estadoCalidad: "DISPONIBLE", fechaVencimiento: { gt: new Date() } },
      });
      if (!lote) throw new Error(`Lote ${loteId} vencido, bloqueado o no disponible. Revisar devolución manualmente.`);
      // No reintegrar por encima de lo originalmente ingresado al lote.
      const loteActualizado = await tx.lote.updateMany({
        where: { id: loteId, productoId: item.productoId, cantidadDisponible: { lte: lote.cantidadInicial - item.cantidad } },
        data: { cantidadDisponible: { increment: item.cantidad } },
      });
      if (loteActualizado.count !== 1) throw new Error(`El lote ${loteId} excedería su cantidad inicial.`);
      await tx.producto.update({ where: { id: item.productoId }, data: { stockActual: { increment: item.cantidad } } });
      await tx.movimientoInventario.create({
        data: {
          loteId, productoId: item.productoId, usuarioId: Number(usuario.id), tipo: "ENTRADA_DEVOLUCION",
          cantidad: item.cantidad, motivo: `Devolución despacho #${id}, venta #${despacho.ventaId}: ${motivo}`,
        }
      });
    }
    await sincronizarAlertasStockMinimo(
      tx,
      [...new Set([...cantidades.values()].map((item) => item.productoId))]
    );
    await tx.venta.update({ where: { id: despacho.ventaId }, data: { estado: "EN_PREPARACION" } });
    await crearNotificaciones(tx, {
      categoria: "INVENTARIO",
      prioridad: "INFO",
      titulo: "Devolución de mercadería recibida",
      mensaje: `Se registró la devolución del despacho #${id} correspondiente a la venta #${despacho.ventaId}.`,
      enlace: "/dashboard",
      claveUnica: `inventario:devolucion-despacho:${id}`,
      roles: ["ALMACEN", "COMERCIAL"],
    });
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 20000 });
  for (const ruta of ["/dashboard/logistica/despachos", "/dashboard/logistica/panel", "/dashboard/logistica/movimientos", "/dashboard/inventario", "/dashboard/ventas"]) revalidatePath(ruta);
  redirect(destinoDespacho(d, id) + "?ok=devuelto");
}

function destinoDespacho(d: FormData, id: number) {
  const solicitado = String(d.get("returnTo") ?? "");

  if (solicitado === `/dashboard/logistica/despachos/${id}`) {
    return solicitado;
  }

  if (solicitado.startsWith("/dashboard/logistica/despachos?") && !solicitado.startsWith("//") && !solicitado.includes("#")) {
    try {
      const url = new URL(solicitado, "http://borsuas.local");
      if (url.origin !== "http://borsuas.local" || url.pathname !== "/dashboard/logistica/despachos") return "/dashboard/logistica/despachos";
      const permitidos = new URLSearchParams();
      const vista = url.searchParams.get("vista");
      const despacho = url.searchParams.get("despacho");
      const busqueda = url.searchParams.get("busqueda");
      const estado = url.searchParams.get("estado");
      const fecha = url.searchParams.get("fecha");
      const pagina = url.searchParams.get("pagina");
      if (vista && ["monitoreo", "tabla", "calendario"].includes(vista)) permitidos.set("vista", vista);
      if (despacho && /^\d{1,10}$/.test(despacho)) permitidos.set("despacho", despacho);
      if (busqueda && busqueda.length <= 100) permitidos.set("busqueda", busqueda);
      if (estado && ["TODOS", "PENDIENTE", "SALIDA_CONFIRMADA", "EN_RUTA", "ENTREGADO", "REPROGRAMADO", "CANCELADO"].includes(estado)) permitidos.set("estado", estado);
      if (fecha && /^\d{4}-\d{2}-\d{2}$/.test(fecha)) permitidos.set("fecha", fecha);
      if (pagina && /^\d{1,5}$/.test(pagina)) permitidos.set("pagina", pagina);
      const query = permitidos.toString();
      return `/dashboard/logistica/despachos${query ? `?${query}` : ""}`;
    } catch {
      return "/dashboard/logistica/despachos";
    }
  }

  return "/dashboard/logistica/despachos";
}
