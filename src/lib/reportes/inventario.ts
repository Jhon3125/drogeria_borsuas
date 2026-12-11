import "server-only";

import { prisma } from "@/lib/prisma";
import { consultarInventarioRespaldado } from "@/lib/inventario/lotes-respaldados";

const TIPOS_MOVIMIENTO = [
  "ENTRADA_COMPRA",
  "SALIDA_VENTA",
  "AJUSTE_POSITIVO",
  "AJUSTE_NEGATIVO",
  "ENTRADA_DEVOLUCION",
] as const;

const ESTADOS_INVENTARIO = [
  "NORMAL",
  "BAJO_MINIMO",
  "SIN_DISPONIBLE",
  "LOTE_PROXIMO",
  "LOTE_VENCIDO",
  "INACTIVO",
] as const;

const ESTADOS_VENCIMIENTO = ["VENCIDO", "HASTA_30_DIAS", "31_A_60_DIAS", "VIGENTE"] as const;
const ESTADOS_CALIDAD = ["DISPONIBLE", "CUARENTENA", "BLOQUEADO"] as const;

export type FiltrosReporteInventario = {
  productoId?: string;
  categoriaId?: string;
  estadoInventario?: string;
  estadoLote?: string;
  vencimiento?: string;
  movimientosDesde?: string;
  movimientosHasta?: string;
  tipoMovimiento?: string;
};

export type ResultadoReporteInventario = {
  filtros: {
    productoId: string;
    categoriaId: string;
    estadoInventario: string;
    estadoLote: string;
    vencimiento: string;
    movimientosDesde: string;
    movimientosHasta: string;
    tipoMovimiento: string;
  };
  predeterminados: { movimientosDesde: string; movimientosHasta: string };
  rangoMovimientosInvalido: boolean;
  indicadores: {
    productosActivos: number;
    lotesRespaldados: number;
    unidadesRespaldadas: number;
    unidadesDisponibles: number;
    unidadesComprometidas: number;
    productosBajoMinimo: number;
    lotesVencidos: number;
    lotesHasta30Dias: number;
    lotes31a60Dias: number;
    unidadesVencidas: number;
    unidadesHasta30Dias: number;
    unidades31a60Dias: number;
  };
  resumenEstados: { estado: string; productos: number }[];
  productos: {
    id: number;
    codigo: string;
    nombre: string;
    categoria: string;
    activo: boolean;
    stockRespaldado: number;
    stockAptoVenta: number;
    stockComprometido: number;
    disponibleVenta: number;
    stockMinimo: number;
    diferenciaMinimo: number;
    estados: string[];
  }[];
  lotes: {
    id: number;
    productoId: number;
    producto: string;
    codigo: string;
    numeroLote: string;
    fechaIngreso: string;
    fechaVencimiento: string;
    cantidadInicial: number;
    cantidadRestante: number;
    cantidadRetenida: number;
    estadoCalidad: string;
    clasificacionVencimiento: string;
    diasRestantes: number;
  }[];
  movimientos: {
    id: number;
    fecha: string;
    tipo: (typeof TIPOS_MOVIMIENTO)[number];
    cantidad: number;
    producto: string;
    codigo: string;
    categoria: string;
    lote: string | null;
    usuario: string;
    referencia: string;
  }[];
  opciones?: {
    productos: { id: number; nombre: string; codigo: string }[];
    categorias: { id: number; nombre: string }[];
  };
};

function fechaHoyPeru(): string {
  const partes = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Lima",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const parte = (tipo: string) => partes.find((item) => item.type === tipo)?.value ?? "";
  return `${parte("year")}-${parte("month")}-${parte("day")}`;
}

function desplazarFecha(valor: string, dias: number): string {
  const fecha = new Date(`${valor}T00:00:00.000Z`);
  fecha.setUTCDate(fecha.getUTCDate() + dias);
  return fecha.toISOString().slice(0, 10);
}

function fechaISOValida(valor: string | undefined): valor is string {
  if (!valor || !/^\d{4}-\d{2}-\d{2}$/.test(valor)) return false;
  const fecha = new Date(`${valor}T00:00:00.000Z`);
  return !Number.isNaN(fecha.getTime()) && fecha.toISOString().slice(0, 10) === valor;
}

function inicioDiaPeru(valor: string): Date {
  // America/Lima utiliza UTC-05:00; el inicio de día local corresponde a 05:00 UTC.
  return new Date(`${valor}T05:00:00.000Z`);
}

function idPositivo(valor: string | undefined): number | undefined {
  const id = Number(valor);
  return Number.isSafeInteger(id) && id > 0 ? id : undefined;
}

function claseVencimiento(dias: number): (typeof ESTADOS_VENCIMIENTO)[number] {
  if (dias < 0) return "VENCIDO";
  if (dias <= 30) return "HASTA_30_DIAS";
  if (dias <= 60) return "31_A_60_DIAS";
  return "VIGENTE";
}

function diasEntre(hoy: string, fecha: string): number {
  const actual = new Date(`${hoy}T00:00:00.000Z`).getTime();
  const vencimiento = new Date(`${fecha}T00:00:00.000Z`).getTime();
  return Math.floor((vencimiento - actual) / 86_400_000);
}

export async function consultarReporteInventario(
  filtrosSolicitados: FiltrosReporteInventario = {},
  opciones: { incluirOpciones?: boolean } = {},
): Promise<ResultadoReporteInventario> {
  const hoy = fechaHoyPeru();
  const predeterminados = { movimientosDesde: desplazarFecha(hoy, -29), movimientosHasta: hoy };
  const desdeValido = fechaISOValida(filtrosSolicitados.movimientosDesde);
  const hastaValido = fechaISOValida(filtrosSolicitados.movimientosHasta);
  const rangoMovimientosInvalido = Boolean(
    (filtrosSolicitados.movimientosDesde && !desdeValido) ||
    (filtrosSolicitados.movimientosHasta && !hastaValido) ||
    (desdeValido && hastaValido && filtrosSolicitados.movimientosDesde! > filtrosSolicitados.movimientosHasta!),
  );
  const movimientosDesde = rangoMovimientosInvalido || !desdeValido
    ? predeterminados.movimientosDesde
    : filtrosSolicitados.movimientosDesde!;
  const movimientosHasta = rangoMovimientosInvalido || !hastaValido
    ? predeterminados.movimientosHasta
    : filtrosSolicitados.movimientosHasta!;
  const productoId = idPositivo(filtrosSolicitados.productoId);
  const categoriaId = idPositivo(filtrosSolicitados.categoriaId);
  const estadoInventario = ESTADOS_INVENTARIO.includes(filtrosSolicitados.estadoInventario as (typeof ESTADOS_INVENTARIO)[number])
    ? filtrosSolicitados.estadoInventario!
    : "";
  const estadoLote = ESTADOS_CALIDAD.includes(filtrosSolicitados.estadoLote as (typeof ESTADOS_CALIDAD)[number])
    ? filtrosSolicitados.estadoLote!
    : "";
  const vencimiento = ESTADOS_VENCIMIENTO.includes(filtrosSolicitados.vencimiento as (typeof ESTADOS_VENCIMIENTO)[number])
    ? filtrosSolicitados.vencimiento!
    : "";
  const tipoMovimiento = TIPOS_MOVIMIENTO.includes(filtrosSolicitados.tipoMovimiento as (typeof TIPOS_MOVIMIENTO)[number])
    ? filtrosSolicitados.tipoMovimiento!
    : "";

  const inventario = await consultarInventarioRespaldado({ incluirSinLotes: true });
  const asignaciones = inventario.some((producto) => producto.lotes.length > 0)
    ? await prisma.asignacionLoteVenta.groupBy({
        by: ["loteId"],
        where: {
          detalleVenta: { venta: { estado: { in: ["CONFIRMADA", "EN_PREPARACION"] } } },
        },
        _sum: { cantidad: true },
      })
    : [];
  const comprometidoPorLote = new Map(asignaciones.map((asignacion) => [asignacion.loteId, asignacion._sum.cantidad ?? 0]));
  const hoyUTC = new Date(`${hoy}T00:00:00.000Z`).getTime();

  const productosCalculados = inventario.map((producto) => {
    const stockComprometido = producto.lotes.reduce((total, lote) => total + (comprometidoPorLote.get(lote.id) ?? 0), 0);
    const hoyISO = hoy;
    const stockComprometidoApto = producto.estado
      ? producto.lotes.reduce((total, lote) => {
          const fechaVencimiento = lote.fechaVencimiento.toISOString().slice(0, 10);
          const aptoVenta = lote.estadoCalidad === "DISPONIBLE" && fechaVencimiento >= hoyISO;
          return total + (aptoVenta ? (comprometidoPorLote.get(lote.id) ?? 0) : 0);
        }, 0)
      : 0;
    const disponibleVenta = Math.max(0, producto.stockAptoVenta - stockComprometidoApto);
    const lotes = producto.lotes.map((lote) => {
      const fechaVencimiento = lote.fechaVencimiento.toISOString().slice(0, 10);
      const diasRestantes = Math.floor((new Date(`${fechaVencimiento}T00:00:00.000Z`).getTime() - hoyUTC) / 86_400_000);
      return {
        id: lote.id,
        productoId: producto.id,
        producto: producto.nombre,
        codigo: producto.codigo,
        numeroLote: lote.numeroLote,
        fechaIngreso: lote.fechaIngreso.toISOString(),
        fechaVencimiento: lote.fechaVencimiento.toISOString(),
        cantidadInicial: lote.cantidadInicial,
        cantidadRestante: lote.cantidadDisponible,
        cantidadRetenida: lote.cantidadRetenida,
        estadoCalidad: lote.estadoCalidad,
        clasificacionVencimiento: claseVencimiento(diasRestantes),
        diasRestantes,
      };
    });
    const tieneVencido = lotes.some((lote) => lote.cantidadRestante > 0 && lote.diasRestantes < 0);
    const tieneProximo = lotes.some((lote) => lote.cantidadRestante > 0 && lote.diasRestantes >= 0 && lote.diasRestantes <= 60);
    const bajoMinimo = producto.estado && producto.stockMinimo > 0 && producto.stockAptoVenta <= producto.stockMinimo;
    const sinDisponible = producto.estado && disponibleVenta === 0;
    const estados: string[] = [];
    if (!producto.estado) estados.push("INACTIVO");
    else {
      if (sinDisponible) estados.push("SIN_DISPONIBLE");
      if (bajoMinimo) estados.push("BAJO_MINIMO");
    }
    if (tieneVencido) estados.push("LOTE_VENCIDO");
    if (tieneProximo) estados.push("LOTE_PROXIMO");
    if (producto.estado && !sinDisponible && !bajoMinimo && !tieneVencido && !tieneProximo) estados.push("NORMAL");
    return {
      id: producto.id,
      codigo: producto.codigo,
      nombre: producto.nombre,
      categoriaId: producto.categoriaId,
      categoria: producto.categoria.nombre,
      activo: producto.estado,
      stockRespaldado: producto.stockLotes,
      stockAptoVenta: producto.stockAptoVenta,
      stockComprometido,
      disponibleVenta,
      stockMinimo: producto.stockMinimo,
      diferenciaMinimo: producto.stockAptoVenta - producto.stockMinimo,
      estados,
      lotes,
    };
  });

  let productosFiltrados = productosCalculados.filter((producto) =>
    (!productoId || producto.id === productoId) &&
    (!categoriaId || producto.categoriaId === categoriaId),
  );
  if (estadoInventario) {
    productosFiltrados = productosFiltrados.filter((producto) => {
      if (estadoInventario === "NORMAL") return producto.estados.includes("NORMAL");
      if (estadoInventario === "BAJO_MINIMO") return producto.estados.includes("BAJO_MINIMO");
      if (estadoInventario === "SIN_DISPONIBLE") return producto.estados.includes("SIN_DISPONIBLE");
      if (estadoInventario === "LOTE_PROXIMO") return producto.estados.includes("LOTE_PROXIMO");
      if (estadoInventario === "LOTE_VENCIDO") return producto.estados.includes("LOTE_VENCIDO");
      return !producto.activo;
    });
  }
  const lotesCalculados = productosFiltrados.flatMap((producto) => producto.lotes)
    .filter((lote) => !estadoLote || lote.estadoCalidad === estadoLote)
    .filter((lote) => !vencimiento || lote.clasificacionVencimiento === vencimiento)
    .sort((a, b) => a.diasRestantes - b.diasRestantes || a.producto.localeCompare(b.producto) || a.id - b.id);

  const indicadorLotes = {
    lotesVencidos: lotesCalculados.filter((lote) => lote.cantidadRestante > 0 && lote.clasificacionVencimiento === "VENCIDO").length,
    lotesHasta30Dias: lotesCalculados.filter((lote) => lote.cantidadRestante > 0 && lote.clasificacionVencimiento === "HASTA_30_DIAS").length,
    lotes31a60Dias: lotesCalculados.filter((lote) => lote.cantidadRestante > 0 && lote.clasificacionVencimiento === "31_A_60_DIAS").length,
    unidadesVencidas: lotesCalculados.filter((lote) => lote.clasificacionVencimiento === "VENCIDO").reduce((suma, lote) => suma + lote.cantidadRestante, 0),
    unidadesHasta30Dias: lotesCalculados.filter((lote) => lote.clasificacionVencimiento === "HASTA_30_DIAS").reduce((suma, lote) => suma + lote.cantidadRestante, 0),
    unidades31a60Dias: lotesCalculados.filter((lote) => lote.clasificacionVencimiento === "31_A_60_DIAS").reduce((suma, lote) => suma + lote.cantidadRestante, 0),
  };

  const inicioMovimientos = inicioDiaPeru(movimientosDesde);
  const finMovimientos = new Date(inicioDiaPeru(movimientosHasta).getTime() + 86_400_000);
  const movimientos = await prisma.movimientoInventario.findMany({
    where: {
      fecha: { gte: inicioMovimientos, lt: finMovimientos },
      ...(tipoMovimiento ? { tipo: tipoMovimiento as (typeof TIPOS_MOVIMIENTO)[number] } : {}),
      ...(productoId ? { productoId } : {}),
      ...(categoriaId ? { producto: { categoriaId } } : {}),
    },
    orderBy: [{ fecha: "desc" }, { id: "desc" }],
    take: 100,
    select: {
      id: true,
      fecha: true,
      tipo: true,
      cantidad: true,
      motivo: true,
      producto: { select: { nombre: true, codigo: true, categoria: { select: { nombre: true } } } },
      lote: { select: { numeroLote: true } },
      usuario: { select: { nombre: true } },
    },
  });

  const totalPorEstado = new Map<string, number>();
  for (const producto of productosFiltrados) {
    for (const estado of producto.estados) totalPorEstado.set(estado, (totalPorEstado.get(estado) ?? 0) + 1);
  }

  const resultado: ResultadoReporteInventario = {
    filtros: {
      productoId: productoId?.toString() ?? "",
      categoriaId: categoriaId?.toString() ?? "",
      estadoInventario,
      estadoLote,
      vencimiento,
      movimientosDesde,
      movimientosHasta,
      tipoMovimiento,
    },
    predeterminados,
    rangoMovimientosInvalido,
    indicadores: {
      productosActivos: productosFiltrados.filter((producto) => producto.activo).length,
      lotesRespaldados: productosFiltrados.reduce((suma, producto) => suma + producto.lotes.length, 0),
      unidadesRespaldadas: productosFiltrados.reduce((suma, producto) => suma + producto.stockRespaldado, 0),
      unidadesDisponibles: productosFiltrados.reduce((suma, producto) => suma + producto.disponibleVenta, 0),
      unidadesComprometidas: productosFiltrados.reduce((suma, producto) => suma + producto.stockComprometido, 0),
      productosBajoMinimo: productosFiltrados.filter((producto) => producto.activo && producto.stockMinimo > 0 && producto.stockAptoVenta <= producto.stockMinimo).length,
      ...indicadorLotes,
    },
    resumenEstados: [...totalPorEstado].map(([estado, productos]) => ({ estado, productos }))
      .sort((a, b) => b.productos - a.productos || a.estado.localeCompare(b.estado)),
    productos: productosFiltrados.map(({ id, codigo, nombre, categoria, activo, stockRespaldado, stockAptoVenta, stockComprometido, disponibleVenta, stockMinimo, diferenciaMinimo, estados }) => ({
      id, codigo, nombre, categoria, activo, stockRespaldado, stockAptoVenta, stockComprometido, disponibleVenta, stockMinimo, diferenciaMinimo, estados,
    })),
    lotes: lotesCalculados,
    movimientos: movimientos.map((movimiento) => ({
      id: movimiento.id,
      fecha: movimiento.fecha.toISOString(),
      tipo: movimiento.tipo,
      cantidad: movimiento.cantidad,
      producto: movimiento.producto.nombre,
      codigo: movimiento.producto.codigo,
      categoria: movimiento.producto.categoria.nombre,
      lote: movimiento.lote?.numeroLote ?? null,
      usuario: movimiento.usuario?.nombre ?? "Usuario no disponible",
      referencia: movimiento.motivo ?? "Sin observación registrada",
    })),
    ...(opciones.incluirOpciones ? {
      opciones: {
        productos: inventario.map(({ id, nombre, codigo }) => ({ id, nombre, codigo })),
        categorias: [...new Map(inventario.map(({ categoriaId, categoria }) => [categoriaId, { id: categoriaId, nombre: categoria.nombre }])).values()]
          .sort((a, b) => a.nombre.localeCompare(b.nombre)),
      },
    } : {}),
  };

  return resultado;
}
