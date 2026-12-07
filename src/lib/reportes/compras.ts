import "server-only";

import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { esMesReporteValido, limitesMesPeru, mesActualPeru } from "@/lib/reportes/periodo";

export type FiltrosReporteCompras = {
  desde?: string;
  hasta?: string;
  proveedorId?: string;
  productoId?: string;
  estado?: string;
  moneda?: string;
};

export type ResultadoReporteCompras = {
  mes: string;
  filtros: { desde: string; hasta: string; proveedorId: string; productoId: string; estado: string; moneda: string };
  predeterminados: { desde: string; hasta: string };
  rangoInvalido: boolean;
  estados: string[];
  resumen: Record<"PEN" | "USD", { ordenes: number; ordenado: string; recibido: string; desembolsado: string }>;
  porEstado: { estado: string; cantidad: number }[];
  compras: {
    id: number;
    proveedor: string;
    productos: string;
    fecha: string;
    estado: string;
    moneda: "PEN" | "USD";
    ordenado: string;
    recibido: string;
    desembolsado: string;
    porcentajeRecibido: number;
  }[];
};

function inicioDiaLima(valor: string | undefined): Date | null {
  if (!valor || !/^\d{4}-\d{2}-\d{2}$/.test(valor)) return null;
  // Medianoche de America/Lima equivale a las 05:00 UTC.
  const fecha = new Date(`${valor}T05:00:00.000Z`);
  return Number.isNaN(fecha.getTime()) || fecha.toISOString().slice(0, 10) !== valor ? null : fecha;
}

function fechaISO(fecha: Date) {
  return fecha.toISOString().slice(0, 10);
}

function siguienteDia(fecha: Date) {
  return new Date(fecha.getTime() + 24 * 60 * 60 * 1000);
}

const cero = () => new Prisma.Decimal(0);

export async function consultarReporteCompras(
  mesSolicitado: string | undefined,
  filtrosSolicitados: FiltrosReporteCompras = {},
): Promise<ResultadoReporteCompras> {
  const mes = esMesReporteValido(mesSolicitado) ? mesSolicitado : mesActualPeru();
  const { inicio, fin } = limitesMesPeru(mes);
  const predeterminados = {
    desde: fechaISO(inicio),
    hasta: fechaISO(new Date(fin.getTime() - 24 * 60 * 60 * 1000)),
  };
  const fechaDesdeSolicitada = inicioDiaLima(filtrosSolicitados.desde);
  const fechaHastaSolicitada = inicioDiaLima(filtrosSolicitados.hasta);
  const rangoInvalido = Boolean(
    (filtrosSolicitados.desde && !fechaDesdeSolicitada) ||
    (filtrosSolicitados.hasta && !fechaHastaSolicitada) ||
    (fechaDesdeSolicitada && fechaHastaSolicitada && fechaDesdeSolicitada > fechaHastaSolicitada),
  );
  const desde = rangoInvalido || !fechaDesdeSolicitada ? predeterminados.desde : filtrosSolicitados.desde!;
  const hasta = rangoInvalido || !fechaHastaSolicitada ? predeterminados.hasta : filtrosSolicitados.hasta!;
  const fechaInicio = inicioDiaLima(desde)!;
  const fechaFin = siguienteDia(inicioDiaLima(hasta)!);
  const proveedorIdSolicitado = Number(filtrosSolicitados.proveedorId);
  const proveedorId = Number.isSafeInteger(proveedorIdSolicitado) && proveedorIdSolicitado > 0 ? proveedorIdSolicitado : undefined;
  const productoIdSolicitado = Number(filtrosSolicitados.productoId);
  const productoId = Number.isSafeInteger(productoIdSolicitado) && productoIdSolicitado > 0 ? productoIdSolicitado : undefined;
  const monedaSolicitada = filtrosSolicitados.moneda === "PEN" || filtrosSolicitados.moneda === "USD"
    ? filtrosSolicitados.moneda
    : "";

  const estadosRegistrados = await prisma.compra.findMany({
    distinct: ["estado"],
    select: { estado: true },
    orderBy: { estado: "asc" },
  });
  const estados = estadosRegistrados.map(({ estado }) => estado);
  const estado = estados.includes(filtrosSolicitados.estado ?? "") ? filtrosSolicitados.estado! : "";

  const where: Prisma.CompraWhereInput = {
    fecha: { gte: fechaInicio, lt: fechaFin },
    ...(estado ? { estado } : {}),
    ...(monedaSolicitada ? { moneda: monedaSolicitada } : {}),
    ...(proveedorId ? { proveedorId } : {}),
    ...(productoId ? { detalles: { some: { productoId } } } : {}),
  };

  const compras = await prisma.compra.findMany({
    where,
    orderBy: [{ fecha: "desc" }, { id: "desc" }],
    select: {
      id: true,
      fecha: true,
      estado: true,
      moneda: true,
      importeTotal: true,
      proveedor: { select: { razonSocial: true } },
      detalles: { select: {
        cantidad: true,
        precioUnitario: true,
        producto: { select: { codigo: true, nombre: true } },
        recepciones: { select: { cantidad: true } },
      } },
      ordenesPago: { select: { desembolsos: { select: { monto: true } } } },
    },
  });

  const resumen: ResultadoReporteCompras["resumen"] = {
    PEN: { ordenes: 0, ordenado: "0.00", recibido: "0.00", desembolsado: "0.00" },
    USD: { ordenes: 0, ordenado: "0.00", recibido: "0.00", desembolsado: "0.00" },
  };
  const sumas = {
    PEN: { ordenado: cero(), recibido: cero(), desembolsado: cero() },
    USD: { ordenado: cero(), recibido: cero(), desembolsado: cero() },
  };

  const filas = compras.map((compra) => {
    const recibido = compra.detalles.reduce((total, detalle) => {
      const cantidad = detalle.recepciones.reduce((suma, recepcion) => suma + recepcion.cantidad, 0);
      return total.add(detalle.precioUnitario.mul(cantidad));
    }, cero());
    const desembolsado = compra.ordenesPago.reduce(
      (total, orden) => orden.desembolsos.reduce((suma, desembolso) => suma.add(desembolso.monto), total),
      cero(),
    );
    const monedas = sumas[compra.moneda];
    monedas.ordenado = monedas.ordenado.add(compra.importeTotal);
    monedas.recibido = monedas.recibido.add(recibido);
    monedas.desembolsado = monedas.desembolsado.add(desembolsado);
    resumen[compra.moneda].ordenes += 1;

    return {
      id: compra.id,
      proveedor: compra.proveedor.razonSocial,
      productos: [...new Set(compra.detalles.map((detalle) => `${detalle.producto.nombre} (${detalle.producto.codigo})`))].join(", "),
      fecha: compra.fecha.toISOString(),
      estado: compra.estado,
      moneda: compra.moneda,
      ordenado: compra.importeTotal.toFixed(2),
      recibido: recibido.toFixed(2),
      desembolsado: desembolsado.toFixed(2),
      porcentajeRecibido: compra.importeTotal.gt(0)
        ? recibido.div(compra.importeTotal).mul(100).toDecimalPlaces(1).toNumber()
        : 0,
    };
  });

  for (const moneda of ["PEN", "USD"] as const) {
    resumen[moneda].ordenado = sumas[moneda].ordenado.toFixed(2);
    resumen[moneda].recibido = sumas[moneda].recibido.toFixed(2);
    resumen[moneda].desembolsado = sumas[moneda].desembolsado.toFixed(2);
  }
  const conteos = new Map<string, number>();
  for (const compra of compras) conteos.set(compra.estado, (conteos.get(compra.estado) ?? 0) + 1);

  return {
    mes,
    filtros: { desde, hasta, proveedorId: proveedorId?.toString() ?? "", productoId: productoId?.toString() ?? "", estado, moneda: monedaSolicitada },
    predeterminados,
    rangoInvalido,
    estados,
    resumen,
    porEstado: [...conteos].map(([estadoCompra, cantidad]) => ({ estado: estadoCompra, cantidad }))
      .sort((a, b) => b.cantidad - a.cantidad || a.estado.localeCompare(b.estado)),
    compras: filas,
  };
}
