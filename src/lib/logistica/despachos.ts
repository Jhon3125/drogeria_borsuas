import "server-only";

import { prisma } from "@/lib/prisma";

const formatoFecha = new Intl.DateTimeFormat("es-PE", { dateStyle: "medium", timeZone: "UTC" });
const formatoFechaHora = new Intl.DateTimeFormat("es-PE", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Lima" });

export async function consultarDetalleDespacho(id: number) {
  const despacho = await prisma.despacho.findUnique({
    where: { id },
    include: {
      hojaRuta: { include: { conductor: { select: { id: true, nombre: true } }, vehiculo: { select: { placa: true, modelo: true, capacidad: true } } } },
      venta: { include: {
        cliente: { select: { razonSocial: true, direccion: true } },
        detalles: { orderBy: { id: "asc" }, include: {
          producto: { select: { nombre: true, codigo: true } },
          asignacionesLote: { include: { lote: { select: { numeroLote: true, fechaVencimiento: true, estadoCalidad: true } } } },
        } },
      } },
      detalles: { select: { id: true } },
      evidencia: { select: { id: true, fecha: true, tipoMime: true, nombre: true } },
      historial: { orderBy: { fecha: "asc" }, include: { usuario: { select: { nombre: true } } } },
    },
  });
  if (!despacho) return null;
  return {
    id: despacho.id, ventaId: despacho.ventaId, estado: despacho.estado,
    fechaCreacion: despacho.fechaCreacion.toISOString(), fechaCreacionTexto: formatoFechaHora.format(despacho.fechaCreacion),
    fechaActualizacion: despacho.fechaActualizacion.toISOString(),
    salidaInventarioEn: despacho.salidaInventarioEn?.toISOString() ?? null,
    salidaInventarioTexto: despacho.salidaInventarioEn ? formatoFechaHora.format(despacho.salidaInventarioEn) : null,
    entregadoEn: despacho.entregadoEn?.toISOString() ?? null,
    entregadoEnTexto: despacho.entregadoEn ? formatoFechaHora.format(despacho.entregadoEn) : null,
    receptor: despacho.receptor, observacion: despacho.observacion,
    devolucionInventarioEn: despacho.devolucionInventarioEn?.toISOString() ?? null,
    devolucionInventarioTexto: despacho.devolucionInventarioEn ? formatoFechaHora.format(despacho.devolucionInventarioEn) : null,
    devolucionMotivo: despacho.devolucionMotivo,
    gestionCompleta: Boolean(despacho.hojaRuta) && despacho.detalles.length === 0,
    importeTotal: Number(despacho.venta.importeTotal.toString()), saldoPendiente: Number(despacho.venta.saldoPendiente.toString()), moneda: despacho.venta.moneda,
    cliente: { razonSocial: despacho.venta.cliente.razonSocial, direccion: despacho.venta.cliente.direccion },
    ruta: despacho.hojaRuta ? {
      id: despacho.hojaRuta.id, fecha: despacho.hojaRuta.fecha.toISOString(), fechaTexto: formatoFecha.format(despacho.hojaRuta.fecha),
      conductor: despacho.hojaRuta.conductor.nombre, vehiculo: despacho.hojaRuta.vehiculo.placa,
      modeloVehiculo: despacho.hojaRuta.vehiculo.modelo, capacidadVehiculo: despacho.hojaRuta.vehiculo.capacidad,
    } : null,
    productos: despacho.venta.detalles.map((detalle) => ({
      id: detalle.id, nombre: detalle.producto.nombre, codigo: detalle.producto.codigo, cantidad: detalle.cantidad,
      lotes: detalle.asignacionesLote.map((asignacion) => ({
        loteId: asignacion.loteId, numero: asignacion.lote.numeroLote, cantidad: asignacion.cantidad,
        vencimiento: asignacion.lote.fechaVencimiento.toISOString(), vencimientoTexto: formatoFecha.format(asignacion.lote.fechaVencimiento), calidad: asignacion.lote.estadoCalidad,
      })),
    })),
    evidencia: despacho.evidencia ? { fecha: despacho.evidencia.fecha.toISOString(), tipoMime: despacho.evidencia.tipoMime, nombre: despacho.evidencia.nombre } : null,
    historial: despacho.historial.map((evento) => ({
      id: evento.id, estadoAnterior: evento.estadoAnterior, estadoNuevo: evento.estadoNuevo, observacion: evento.observacion,
      fecha: evento.fecha.toISOString(), fechaTexto: formatoFechaHora.format(evento.fecha), usuario: evento.usuario.nombre,
    })),
    conductorId: despacho.hojaRuta?.conductorId ?? null,
  };
}
