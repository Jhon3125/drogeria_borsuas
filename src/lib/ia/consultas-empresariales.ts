import "server-only";

import { Prisma } from "@/generated/prisma/client";
import { usuarioVigente } from "@/lib/guard";
import { consultarInventarioRespaldado } from "@/lib/inventario/lotes-respaldados";
import { prisma } from "@/lib/prisma";

const MAX_DIAS_PERIODO = 366;
const MAX_FILAS = 100;
type MonedaEmpresa = "PEN" | "USD";

type PeriodoInput = { desde: string; hasta: string };
type PeriodoValidado = { desde: Date; hasta: Date; dias: number };
type ImportesPorMoneda<T> = Record<MonedaEmpresa, T>;

const cero = () => new Prisma.Decimal(0);
const decimalTexto = (valor: Prisma.Decimal) => valor.toFixed(2);

function exigirTextoFecha(valor: string, campo: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(valor)) {
    throw new Error(`${campo} debe tener el formato AAAA-MM-DD.`);
  }

  const [anio, mes, dia] = valor.split("-").map(Number);
  const fecha = new Date(Date.UTC(anio, mes - 1, dia));
  if (
    fecha.getUTCFullYear() !== anio ||
    fecha.getUTCMonth() !== mes - 1 ||
    fecha.getUTCDate() !== dia
  ) {
    throw new Error(`${campo} no es una fecha válida.`);
  }

  // Medianoche de Lima equivale a las 05:00 UTC (Perú no observa DST).
  return new Date(Date.UTC(anio, mes - 1, dia, 5));
}

function validarPeriodo(input: PeriodoInput): PeriodoValidado {
  const desde = exigirTextoFecha(input.desde, "desde");
  const ultimoDia = exigirTextoFecha(input.hasta, "hasta");
  if (ultimoDia < desde) throw new Error("hasta debe ser igual o posterior a desde.");

  const finExclusivo = new Date(ultimoDia);
  finExclusivo.setUTCDate(finExclusivo.getUTCDate() + 1);
  const dias = Math.round((finExclusivo.getTime() - desde.getTime()) / 86_400_000);
  if (dias > MAX_DIAS_PERIODO) {
    throw new Error(`El periodo no puede superar ${MAX_DIAS_PERIODO} días.`);
  }
  return { desde, hasta: finExclusivo, dias };
}

function validarLimite(limite = 20): number {
  if (!Number.isInteger(limite) || limite < 1) {
    throw new Error("El límite debe ser un entero positivo.");
  }
  return Math.min(limite, MAX_FILAS);
}

function sumaDecimal(valores: Iterable<Prisma.Decimal>): Prisma.Decimal {
  let total = cero();
  for (const valor of valores) total = total.add(valor);
  return total;
}

function sumasVacias(): ImportesPorMoneda<Prisma.Decimal> {
  return { PEN: cero(), USD: cero() };
}

async function exigirAccesoEmpresarial() {
  const usuario = await usuarioVigente();
  if (usuario.rol !== "ADMIN" && usuario.rol !== "SUPER_ADMIN") {
    throw new Error("No tienes permiso para consultar información empresarial.");
  }
}

function mesActualPeru(): string {
  const partes = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Lima",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(new Date());
  const year = partes.find((parte) => parte.type === "year")?.value;
  const month = partes.find((parte) => parte.type === "month")?.value;
  if (!year || !month) throw new Error("No se pudo determinar el mes actual de Perú.");
  return `${year}-${month}`;
}

function hoyPeruISO(): string {
  const partes = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Lima",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const parte = (tipo: string) => partes.find((item) => item.type === tipo)?.value ?? "";
  return `${parte("year")}-${parte("month")}-${parte("day")}`;
}

function periodoMes(mes: string): PeriodoValidado {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(mes)) {
    throw new Error("El mes debe tener el formato AAAA-MM.");
  }
  const [anio, numeroMes] = mes.split("-").map(Number);
  const ultimoDia = new Date(Date.UTC(anio, numeroMes, 0)).getUTCDate();
  return validarPeriodo({
    desde: `${mes}-01`,
    hasta: `${mes}-${String(ultimoDia).padStart(2, "0")}`,
  });
}

function agruparVentasPorMoneda<T extends { moneda: MonedaEmpresa; importeTotal: Prisma.Decimal }>(
  ventas: T[]
) {
  const total = sumasVacias();
  const cantidad: ImportesPorMoneda<number> = { PEN: 0, USD: 0 };
  for (const venta of ventas) {
    total[venta.moneda] = total[venta.moneda].add(venta.importeTotal);
    cantidad[venta.moneda] += 1;
  }
  return {
    PEN: { total: decimalTexto(total.PEN), cantidad: cantidad.PEN },
    USD: { total: decimalTexto(total.USD), cantidad: cantidad.USD },
  };
}

/** Totales de ventas emitidas; no representan cobros de caja. */
export async function consultarVentasPorPeriodo(periodo: PeriodoInput) {
  await exigirAccesoEmpresarial();
  const rango = validarPeriodo(periodo);
  const ventas = await prisma.venta.findMany({
    where: { fecha: { gte: rango.desde, lt: rango.hasta }, estado: { not: "ANULADA" } },
    select: { moneda: true, importeTotal: true },
  });
  return { desde: periodo.desde, hasta: periodo.hasta, ventas: agruparVentasPorMoneda(ventas) };
}

/** Total de ventas emitidas durante el mes calendario de Lima (o el mes indicado). */
export async function consultarTotalVentasDelMes(mes = mesActualPeru()) {
  await exigirAccesoEmpresarial();
  const rango = periodoMes(mes);
  const ventas = await prisma.venta.findMany({
    where: { fecha: { gte: rango.desde, lt: rango.hasta }, estado: { not: "ANULADA" } },
    select: { moneda: true, importeTotal: true },
  });
  return { mes, ventas: agruparVentasPorMoneda(ventas) };
}

async function consultarUnidadesVendidas(rango: PeriodoValidado) {
  const detalles = await prisma.detalleVenta.groupBy({
    by: ["productoId"],
    where: {
      venta: {
        fecha: { gte: rango.desde, lt: rango.hasta },
        estado: { not: "ANULADA" },
      },
    },
    _sum: { cantidad: true },
  });
  return new Map(detalles.map((detalle) => [detalle.productoId, detalle._sum.cantidad ?? 0]));
}

/** Ranking por unidades incluidas en ventas no anuladas. */
// Unidades brutas: el esquema y los flujos actuales no registran devoluciones de ventas.
export async function consultarTopProductosVendidos(periodo: PeriodoInput, limite = 5) {
  await exigirAccesoEmpresarial();
  const rango = validarPeriodo(periodo);
  const maxFilas = Math.min(validarLimite(limite), 5);
  const unidades = await consultarUnidadesVendidas(rango);
  const ids = [...unidades.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, maxFilas)
    .map(([id]) => id);
  const productos = await prisma.producto.findMany({
    where: { id: { in: ids } },
    select: { id: true, codigo: true, nombre: true },
  });
  const porId = new Map(productos.map((producto) => [producto.id, producto]));
  return {
    desde: periodo.desde,
    hasta: periodo.hasta,
    productos: ids.flatMap((id) => {
      const producto = porId.get(id);
      return producto ? [{ ...producto, unidades: unidades.get(id) ?? 0 }] : [];
    }),
  };
}

/** Compara periodos contiguos o separados de igual duración; devuelve caídas, no predicciones. */
export async function consultarProductosConDisminucion(
  anterior: PeriodoInput,
  actual: PeriodoInput,
  limite = 20
) {
  await exigirAccesoEmpresarial();
  const rangoAnterior = validarPeriodo(anterior);
  const rangoActual = validarPeriodo(actual);
  if (rangoAnterior.dias !== rangoActual.dias) {
    throw new Error("Los periodos comparados deben tener la misma cantidad de días.");
  }
  if (rangoAnterior.hasta > rangoActual.desde) {
    throw new Error("El periodo anterior debe terminar antes de que comience el periodo actual; no se permiten periodos superpuestos o invertidos.");
  }
  const [ventasAnteriores, ventasActuales] = await Promise.all([
    consultarUnidadesVendidas(rangoAnterior),
    consultarUnidadesVendidas(rangoActual),
  ]);
  const ids = [...new Set([...ventasAnteriores.keys(), ...ventasActuales.keys()])];
  const conCaida = ids.flatMap((id) => {
    const previo = ventasAnteriores.get(id) ?? 0;
    const reciente = ventasActuales.get(id) ?? 0;
    return previo > reciente ? [{ id, unidadesAnteriores: previo, unidadesActuales: reciente, disminucion: previo - reciente }] : [];
  }).sort((a, b) => b.disminucion - a.disminucion).slice(0, validarLimite(limite));
  const productos = await prisma.producto.findMany({
    where: { id: { in: conCaida.map((item) => item.id) } },
    select: { id: true, codigo: true, nombre: true },
  });
  const porId = new Map(productos.map((producto) => [producto.id, producto]));
  return {
    anterior,
    actual,
    productos: conCaida.flatMap((item) => {
      const producto = porId.get(item.id);
      return producto ? [{ ...producto, unidadesAnteriores: item.unidadesAnteriores, unidadesActuales: item.unidadesActuales, disminucion: item.disminucion }] : [];
    }),
  };
}

/** Stock apto de lotes respaldados; conserva el criterio de inventario vigente. */
export async function consultarProductosBajoMinimo(limite = 50) {
  await exigirAccesoEmpresarial();
  const inventario = await consultarInventarioRespaldado({ incluirSinLotes: true });
  return inventario
    .filter((producto) => producto.estado && producto.stockMinimo > 0 && producto.stockAptoVenta < producto.stockMinimo)
    .sort((a, b) => (a.stockAptoVenta - a.stockMinimo) - (b.stockAptoVenta - b.stockMinimo))
    .slice(0, validarLimite(limite))
    .map(({ id, codigo, nombre, stockAptoVenta, stockMinimo }) => ({ id, codigo, nombre, stockDisponible: stockAptoVenta, stockMinimo }));
}

/** Lotes respaldados disponibles que vencen dentro de los próximos 30 o 60 días. */
export async function consultarLotesProximosAVencer(horizonteDias: 30 | 60, limite = 50) {
  await exigirAccesoEmpresarial();
  if (horizonteDias !== 30 && horizonteDias !== 60) throw new Error("El horizonte debe ser de 30 o 60 días.");
  const hoy = exigirTextoFecha(hoyPeruISO(), "hoy");
  const limiteFecha = new Date(hoy);
  limiteFecha.setUTCDate(limiteFecha.getUTCDate() + horizonteDias);
  const hoyISO = hoy.toISOString().slice(0, 10);
  const limiteISO = limiteFecha.toISOString().slice(0, 10);
  const inventario = await consultarInventarioRespaldado({ incluirSinLotes: true });
  return inventario.flatMap((producto) => producto.lotes
    .filter((lote) => {
      const fechaISO = lote.fechaVencimiento.toISOString().slice(0, 10);
      return producto.estado && lote.estadoCalidad === "DISPONIBLE" && fechaISO >= hoyISO && fechaISO <= limiteISO && lote.cantidadDisponible > lote.cantidadRetenida;
    })
    .map((lote) => ({
      productoId: producto.id,
      codigo: producto.codigo,
      producto: producto.nombre,
      loteId: lote.id,
      numeroLote: lote.numeroLote,
      vence: lote.fechaVencimiento.toISOString().slice(0, 10),
      unidadesDisponibles: Math.max(0, lote.cantidadDisponible - lote.cantidadRetenida),
    })))
    .sort((a, b) => a.vence.localeCompare(b.vence))
    .slice(0, validarLimite(limite));
}

/** Ranking estimativo: compara stock apto con unidades vendidas durante la ventana indicada. */
export async function consultarCandidatosReposicion(periodo: PeriodoInput, limite = 30) {
  await exigirAccesoEmpresarial();
  const rango = validarPeriodo(periodo);
  const [inventario, unidadesVendidas] = await Promise.all([
    consultarInventarioRespaldado({ incluirSinLotes: true }),
    consultarUnidadesVendidas(rango),
  ]);
  const porId = new Map(inventario.map((producto) => [producto.id, producto]));
  const candidatos = [...unidadesVendidas.entries()].flatMap(([id, unidades]) => {
    const producto = porId.get(id);
    if (!producto || !producto.estado || unidades <= 0) return [];
    const promedioDiario = unidades / rango.dias;
    const diasCobertura = promedioDiario > 0 ? producto.stockAptoVenta / promedioDiario : null;
    // Señal estimativa: el stock actual no cubre las unidades vendidas en una ventana histórica equivalente.
    if (producto.stockAptoVenta >= unidades) return [];
    return [{
      id,
      codigo: producto.codigo,
      nombre: producto.nombre,
      stockDisponible: producto.stockAptoVenta,
      unidadesVendidasEnPeriodo: unidades,
      promedioDiario: Number(promedioDiario.toFixed(2)),
      diasCoberturaEstimados: diasCobertura === null ? null : Number(diasCobertura.toFixed(1)),
    }];
  });
  return {
    desde: periodo.desde,
    hasta: periodo.hasta,
    nota: "Estimación basada en ventas históricas y stock apto disponible; no es una predicción ni una orden de compra.",
    productos: candidatos.sort((a, b) => (a.diasCoberturaEstimados ?? Infinity) - (b.diasCoberturaEstimados ?? Infinity)).slice(0, validarLimite(limite)),
  };
}

/** Saldos calculados a partir de pagos reales, siguiendo la lógica de Cuentas por cobrar. */
export async function consultarCuentasPorCobrar() {
  await exigirAccesoEmpresarial();
  const ventas = await prisma.venta.findMany({
    where: { estado: { not: "ANULADA" } },
    select: {
      id: true,
      moneda: true,
      importeTotal: true,
      cliente: { select: { id: true, razonSocial: true } },
      pagos: { select: { monto: true } },
    },
  });
  const saldos = sumasVacias();
  const cantidades: ImportesPorMoneda<number> = { PEN: 0, USD: 0 };
  for (const venta of ventas) {
    const cobrado = sumaDecimal(venta.pagos.map((pago) => pago.monto));
    const saldo = Prisma.Decimal.max(cero(), venta.importeTotal.sub(cobrado));
    if (saldo.gt(0)) {
      saldos[venta.moneda] = saldos[venta.moneda].add(saldo);
      cantidades[venta.moneda] += 1;
    }
  }
  return {
    PEN: { saldo: decimalTexto(saldos.PEN), ventasConSaldo: cantidades.PEN },
    USD: { saldo: decimalTexto(saldos.USD), ventasConSaldo: cantidades.USD },
  };
}

/** Clientes con saldo positivo calculado desde importe de venta menos pagos recibidos. */
export async function consultarClientesConPagosPendientes(limite = 50) {
  await exigirAccesoEmpresarial();
  const ventas = await prisma.venta.findMany({
    where: { estado: { not: "ANULADA" } },
    select: {
      moneda: true,
      importeTotal: true,
      cliente: { select: { id: true, razonSocial: true } },
      pagos: { select: { monto: true } },
    },
  });
  const porCliente = new Map<number, {
    cliente: string;
    PEN: Prisma.Decimal;
    USD: Prisma.Decimal;
    ventasConSaldo: number;
  }>();
  for (const venta of ventas) {
    const saldo = Prisma.Decimal.max(cero(), venta.importeTotal.sub(sumaDecimal(venta.pagos.map((pago) => pago.monto))));
    if (saldo.lte(0)) continue;
    const resumen = porCliente.get(venta.cliente.id) ?? { cliente: venta.cliente.razonSocial, PEN: cero(), USD: cero(), ventasConSaldo: 0 };
    resumen[venta.moneda] = resumen[venta.moneda].add(saldo);
    resumen.ventasConSaldo += 1;
    porCliente.set(venta.cliente.id, resumen);
  }
  return [...porCliente.entries()]
    .sort((a, b) => b[1].ventasConSaldo - a[1].ventasConSaldo || a[1].cliente.localeCompare(b[1].cliente, "es-PE"))
    .slice(0, validarLimite(limite))
    .map(([clienteId, resumen]) => ({
      clienteId,
      cliente: resumen.cliente,
      PEN: decimalTexto(resumen.PEN),
      USD: decimalTexto(resumen.USD),
      ventasConSaldo: resumen.ventasConSaldo,
    }));
}

/** Compras registradas en el periodo; no representa pagos ni mercadería efectivamente recibida. */
// El módulo utiliza PENDIENTE, PARCIAL y RECIBIDO; no implementa un estado de anulación.
export async function consultarComprasPorPeriodo(periodo: PeriodoInput) {
  await exigirAccesoEmpresarial();
  const rango = validarPeriodo(periodo);
  const compras = await prisma.compra.findMany({
    where: { fecha: { gte: rango.desde, lt: rango.hasta } },
    select: { moneda: true, importeTotal: true, estado: true },
  });
  const importes = sumasVacias();
  const cantidad: ImportesPorMoneda<number> = { PEN: 0, USD: 0 };
  const estados = new Map<string, number>();
  for (const compra of compras) {
    importes[compra.moneda] = importes[compra.moneda].add(compra.importeTotal);
    cantidad[compra.moneda] += 1;
    estados.set(compra.estado, (estados.get(compra.estado) ?? 0) + 1);
  }
  return {
    desde: periodo.desde,
    hasta: periodo.hasta,
    compras: {
      PEN: { totalRegistrado: decimalTexto(importes.PEN), cantidad: cantidad.PEN },
      USD: { totalRegistrado: decimalTexto(importes.USD), cantidad: cantidad.USD },
    },
    cantidadPorEstado: Object.fromEntries(estados),
  };
}
