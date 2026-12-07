import "server-only";

import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import ExcelJS from "exceljs";
import sharp from "sharp";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { Prisma } from "@/generated/prisma/client";
import type { MetodoPago } from "@/generated/prisma/enums";
import { prisma } from "@/lib/prisma";
import { calcularGasto } from "@/lib/gastos/calculos";
import { obtenerConfiguracionEmpresa } from "@/lib/configuracion/empresa";
import { cargarLogotipoPdf, dibujarEncabezadoPdf, INICIO_CONTENIDO_PDF } from "@/lib/documentos/encabezado-pdf";
import { consultarReporteCompras } from "@/lib/reportes/compras";
import { consultarReporteInventario, type FiltrosReporteInventario } from "@/lib/reportes/inventario";
import { limitesMesPeru } from "@/lib/reportes/periodo";

export type ReporteExportable = "resumen" | "ventas" | "compras" | "inventario" | "finanzas" | "logistica";
type Celda = string | number | Date | null;
type Tabla = { nombre: string; titulo: string; cabeceras: string[]; filas: Celda[][]; fechas?: number[]; fechaHora?: number[]; fechasCalendarioUTC?: number[]; importes?: number[]; porcentajes?: number[] };
type Grafico = { titulo: string; items: { etiqueta: string; valor: number }[]; color?: "azul" | "verde" | "ambar" };
type Indicador = { nombre: string; valor: string | number; detalle: string };
type SeccionDocumento = { nombre: string; titulo: string; indicadores: Indicador[]; tablas: Tabla[]; notas: string[]; graficos: Grafico[] };
type Documento = { reporte: ReporteExportable; periodo: string; filtros: string[]; indicadores: Indicador[]; tablas: Tabla[]; tablasPdf?: Tabla[]; notas: string[]; graficos?: Grafico[]; secciones?: SeccionDocumento[] };
type Query = URLSearchParams;
type GastoFila = {
  id: number; fecha: Date; categoriaNombreRegistrado: string; descripcion: string | null; monto: Prisma.Decimal; moneda: "PEN" | "USD";
  anuladoEn: Date | null; motivoAnulacion: string | null; flujoCajaLegacy: boolean; medioPagoLegacy: MetodoPago | null;
  pagos: { id: number; monto: Prisma.Decimal; fecha: Date; medioPago: MetodoPago; referencia: string | null; responsable: { nombre: string }; reversiones: { id: number; tipo: "DEVOLUCION_REAL" | "CORRECCION_ERROR"; monto: Prisma.Decimal; fecha: Date; motivo: string; medioReintegro: MetodoPago | null; referencia: string | null; responsable: { nombre: string } }[] }[];
};
const monedas = ["PEN", "USD"] as const;
const fmt = (valor: number) => new Intl.NumberFormat("es-PE").format(valor);
const money = (moneda: string, valor: number) => `${moneda} ${valor.toFixed(2)}`;
const sum = (valores: number[]) => valores.reduce((a, b) => a + b, 0);
const dentro = (fecha: Date, inicio: Date, fin: Date) => fecha >= inicio && fecha < fin;
const cero = () => new Prisma.Decimal(0);

function rangoMes(mes: string) { return limitesMesPeru(mes); }
function textoPeriodo(inicio: Date, fin: Date) {
  const fecha = (date: Date) => new Intl.DateTimeFormat("es-PE", { dateStyle: "medium", timeZone: "America/Lima" }).format(date);
  return `${fecha(inicio)} – ${fecha(new Date(fin.getTime() - 1))}`;
}

async function consultarDocumento(reporte: ReporteExportable, mes: string, query: Query): Promise<Documento> {
  const { inicio, fin } = rangoMes(mes);
  if (reporte === "resumen") {
    const reportes: Exclude<ReporteExportable, "resumen">[] = ["ventas", "compras", "inventario", "finanzas", "logistica"];
    const ultimoDia = new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 0)).getUTCDate();
    const filtrosInventario = new URLSearchParams({ movimientosDesde: `${mes}-01`, movimientosHasta: `${mes}-${String(ultimoDia).padStart(2, "0")}` });
    const documentos = await Promise.all(reportes.map((nombre) => consultarDocumento(nombre, mes, nombre === "inventario" ? filtrosInventario : new URLSearchParams())));
    const secciones: SeccionDocumento[] = documentos.map((documento, indice) => ({
      nombre: ["Ventas", "Compras", "Inventario", "Gastos y finanzas", "Logística"][indice],
      titulo: ["Ventas", "Compras", "Inventario", "Gastos y finanzas", "Logística"][indice],
      indicadores: documento.indicadores,
      tablas: documento.tablas,
      notas: documento.notas,
      graficos: documento.graficos ?? [],
    }));
    const obtener = (seccion: string, prefijo: string) => secciones.find((item) => item.nombre === seccion)?.indicadores.filter((item) => item.nombre.startsWith(prefijo)) ?? [];
    const resumenEjecutivo = [
      ...obtener("Ventas", "Ventas emitidas"), ...obtener("Ventas", "Cobros efectivos"),
      ...obtener("Compras", "Importe ordenado"), ...obtener("Compras", "Mercadería recibida"), ...obtener("Compras", "Desembolsado"),
      ...obtener("Inventario", "Disponible para venta"), ...obtener("Gastos y finanzas", "Gasto efectivo"), ...obtener("Gastos y finanzas", "Saldo pendiente"),
      ...obtener("Logística", "Entregas confirmadas"), ...obtener("Logística", "Despachos pendientes"), ...obtener("Logística", "Salida confirmada"),
      ...obtener("Logística", "Despachos en ruta"), ...obtener("Logística", "Despachos reprogramados"),
    ];
    const tablasPdf = secciones.flatMap((seccion) => [
      { nombre: `${seccion.nombre} indicadores`, titulo: seccion.titulo, cabeceras: ["Indicador", "Valor", "Interpretación"], filas: seccion.indicadores.map((item) => [item.nombre, item.valor, item.detalle]) },
      ...seccion.tablas.map((tabla) => ({ ...tabla, titulo: `${seccion.titulo} · ${tabla.titulo}` })),
    ]);
    return {
      reporte, periodo: textoPeriodo(inicio, fin), filtros: [], indicadores: resumenEjecutivo,
      notas: ["Este resumen consolida los reportes individuales para el mismo período; cada área mantiene sus propios criterios y monedas.", ...secciones.flatMap((seccion) => seccion.notas.map((nota) => `${seccion.titulo}: ${nota}`))],
      tablas: tablasPdf,
      graficos: secciones.flatMap((seccion) => seccion.graficos.map((grafico) => ({ ...grafico, titulo: `${seccion.titulo} · ${grafico.titulo}` }))),
      secciones,
    };
  }
  if (reporte === "compras") {
    const proveedorId = query.get("proveedorId") ?? "";
    const productoId = query.get("productoId") ?? "";
    const moneda = query.get("moneda") ?? "";
    for (const id of [proveedorId, productoId]) if (id && (!/^\d+$/.test(id) || !Number.isSafeInteger(Number(id)) || Number(id) <= 0)) throw new Error("Filtro de proveedor o producto no válido.");
    if (moneda && moneda !== "PEN" && moneda !== "USD") throw new Error("Filtro de moneda no válido.");
    const [proveedor, producto] = await Promise.all([
      proveedorId ? prisma.proveedor.findUnique({ where: { id: Number(proveedorId) }, select: { id: true } }) : null,
      productoId ? prisma.producto.findUnique({ where: { id: Number(productoId) }, select: { id: true } }) : null,
    ]);
    if ((proveedorId && !proveedor) || (productoId && !producto)) throw new Error("El proveedor o producto seleccionado ya no existe.");
    const resultado = await consultarReporteCompras(mes, {
      desde: query.get("desde") ?? undefined, hasta: query.get("hasta") ?? undefined, proveedorId, productoId,
      estado: query.get("estado") ?? undefined, moneda,
    });
    if (resultado.rangoInvalido) throw new Error("El rango de fechas de compras no es válido.");
    if ((query.get("estado") ?? "") !== resultado.filtros.estado) throw new Error("El estado de compra seleccionado no es válido.");
    const resumen = monedas.flatMap((m) => [
      { nombre: `Órdenes registradas · ${m}`, valor: resultado.resumen[m].ordenes, detalle: "Órdenes en los filtros aplicados." },
      { nombre: `Importe ordenado · ${m}`, valor: money(m, Number(resultado.resumen[m].ordenado)), detalle: "Obligación registrada; no equivale a recepción ni pago." },
      { nombre: `Mercadería recibida · ${m}`, valor: money(m, Number(resultado.resumen[m].recibido)), detalle: "Valorizada por unidades recibidas." },
      { nombre: `Desembolsado · ${m}`, valor: money(m, Number(resultado.resumen[m].desembolsado)), detalle: "Desembolsos reales registrados." },
    ]);
    return {
      reporte, periodo: textoPeriodo(new Date(`${resultado.filtros.desde}T05:00:00.000Z`), new Date(new Date(`${resultado.filtros.hasta}T05:00:00.000Z`).getTime() + 86_400_000)),
      filtros: [`Desde: ${resultado.filtros.desde}`, `Hasta: ${resultado.filtros.hasta}`, `Proveedor ID: ${proveedorId || "Todos"}`, `Producto ID: ${productoId || "Todos"}`, `Estado: ${resultado.filtros.estado || "Todos"}`, `Moneda: ${moneda || "PEN y USD"}`],
      indicadores: resumen,
      graficos: [{ titulo: "Órdenes por estado", items: resultado.porEstado.map((e) => ({ etiqueta: e.estado, valor: e.cantidad })), color: "azul" }],
      tablas: [
        { nombre: "Órdenes", titulo: "Órdenes de compra", cabeceras: ["Orden", "Proveedor", "Productos", "Fecha", "Estado", "Moneda", "Ordenado", "Recibido", "% recibido", "Desembolsado"], fechas: [4], importes: [7, 8, 10], porcentajes: [9], filas: resultado.compras.map((c) => [c.id, c.proveedor, c.productos, new Date(c.fecha), c.estado, c.moneda, Number(c.ordenado), Number(c.recibido), c.porcentajeRecibido, Number(c.desembolsado)]) },
        { nombre: "Estados", titulo: "Órdenes por estado", cabeceras: ["Estado", "Cantidad"], filas: resultado.porEstado.map((e) => [e.estado, e.cantidad]) },
      ], notas: ["Órdenes, recepciones y desembolsos se presentan por separado.", "El valor recibido se calcula desde cantidades recibidas y precio por línea; los desembolsos son pagos registrados."] };
  }

  if (reporte === "inventario") {
    const allowed = {
      estadoInventario: ["NORMAL", "BAJO_MINIMO", "SIN_DISPONIBLE", "LOTE_PROXIMO", "LOTE_VENCIDO", "INACTIVO"],
      estadoLote: ["DISPONIBLE", "CUARENTENA", "BLOQUEADO"],
      vencimiento: ["VENCIDO", "HASTA_30_DIAS", "31_A_60_DIAS", "VIGENTE"],
      tipoMovimiento: ["ENTRADA_COMPRA", "SALIDA_VENTA", "AJUSTE_POSITIVO", "AJUSTE_NEGATIVO", "ENTRADA_DEVOLUCION"],
    } as const;
    const filtros: FiltrosReporteInventario = {
      productoId: query.get("productoId") ?? undefined, categoriaId: query.get("categoriaId") ?? undefined,
      estadoInventario: query.get("estadoInventario") ?? undefined, estadoLote: query.get("estadoLote") ?? undefined,
      vencimiento: query.get("vencimiento") ?? undefined, movimientosDesde: query.get("movimientosDesde") ?? undefined,
      movimientosHasta: query.get("movimientosHasta") ?? undefined, tipoMovimiento: query.get("tipoMovimiento") ?? undefined,
    };
    for (const key of ["productoId", "categoriaId"] as const) {
      const id = filtros[key];
      if (id && (!/^\d+$/.test(id) || !Number.isSafeInteger(Number(id)) || Number(id) <= 0)) throw new Error("Filtro de producto o categoría no válido.");
    }
    for (const key of Object.keys(allowed) as (keyof typeof allowed)[]) if (filtros[key] && !allowed[key].includes(filtros[key] as never)) throw new Error("Uno de los filtros de inventario no es válido.");
    const [producto, categoria] = await Promise.all([
      filtros.productoId ? prisma.producto.findUnique({ where: { id: Number(filtros.productoId) }, select: { id: true } }) : null,
      filtros.categoriaId ? prisma.categoria.findUnique({ where: { id: Number(filtros.categoriaId) }, select: { id: true } }) : null,
    ]);
    if ((filtros.productoId && !producto) || (filtros.categoriaId && !categoria)) throw new Error("El producto o categoría seleccionado ya no existe.");
    const resultado = await consultarReporteInventario(filtros);
    if (resultado.rangoMovimientosInvalido) throw new Error("El rango de fechas de movimientos no es válido.");
    const m = resultado.indicadores;
    return {
      reporte, periodo: `Inventario actual · consulta ${new Intl.DateTimeFormat("es-PE", { dateStyle: "medium", timeZone: "America/Lima" }).format(new Date())}`,
      filtros: [`Período global seleccionado: ${mes}`, `Producto: ${filtros.productoId || "Todos"}`, `Categoría: ${filtros.categoriaId || "Todas"}`, `Estado: ${resultado.filtros.estadoInventario || "Todos"}`, `Calidad: ${resultado.filtros.estadoLote || "Todas"}`, `Vencimiento: ${resultado.filtros.vencimiento || "Todos"}`, `Movimientos: ${resultado.filtros.movimientosDesde} a ${resultado.filtros.movimientosHasta}`, `Tipo: ${resultado.filtros.tipoMovimiento || "Todos"}`],
      indicadores: [
        { nombre: "Productos activos", valor: m.productosActivos, detalle: "Productos únicos." },
        { nombre: "Stock respaldado", valor: m.unidadesRespaldadas, detalle: `${m.lotesRespaldados} lotes; unidades físicas respaldadas.` },
        { nombre: "Disponible para venta", valor: m.unidadesDisponibles, detalle: "Stock apto menos compromisos activos." },
        { nombre: "Comprometido", valor: m.unidadesComprometidas, detalle: "Asignaciones de ventas activas." },
        { nombre: "Productos bajo mínimo", valor: m.productosBajoMinimo, detalle: "Según stock apto por lote." },
        { nombre: "Lotes vencidos / 0–30 / 31–60 días", valor: `${m.lotesVencidos} / ${m.lotesHasta30Dias} / ${m.lotes31a60Dias}`, detalle: "Conteo de lotes con saldo." },
      ],
      graficos: [{ titulo: "Productos por condición de inventario", items: resultado.resumenEstados.map((e) => ({ etiqueta: e.estado.replaceAll("_", " "), valor: e.productos })), color: "verde" }, { titulo: "Lotes por riesgo de vencimiento", items: [{ etiqueta: "Vencidos", valor: m.lotesVencidos }, { etiqueta: "0–30 días", valor: m.lotesHasta30Dias }, { etiqueta: "31–60 días", valor: m.lotes31a60Dias }], color: "ambar" }],
      tablas: [
        { nombre: "Stock", titulo: "Stock actual por producto", cabeceras: ["ID", "Código", "Producto", "Categoría", "Activo", "Respaldado", "Apto", "Comprometido", "Disponible", "Mínimo", "Apto - mínimo", "Estados"], filas: resultado.productos.map((p) => [p.id, p.codigo, p.nombre, p.categoria, p.activo ? "Sí" : "No", p.stockRespaldado, p.stockAptoVenta, p.stockComprometido, p.disponibleVenta, p.stockMinimo, p.diferenciaMinimo, p.estados.join(", ")]) },
        { nombre: "Lotes", titulo: "Lotes y vencimientos", cabeceras: ["Producto", "Código", "Lote", "Ingreso", "Vencimiento", "Inicial", "Restante", "Retenido", "Calidad", "Clasificación", "Días restantes"], fechas: [4, 5], fechasCalendarioUTC: [4, 5], filas: resultado.lotes.map((l) => [l.producto, l.codigo, l.numeroLote, new Date(l.fechaIngreso), new Date(l.fechaVencimiento), l.cantidadInicial, l.cantidadRestante, l.cantidadRetenida, l.estadoCalidad, l.clasificacionVencimiento, l.diasRestantes]) },
        { nombre: "Movimientos", titulo: "Movimientos (máximo 100 recientes)", cabeceras: ["Fecha y hora", "Tipo", "Producto", "Código", "Categoría", "Lote", "Cantidad", "Responsable", "Referencia"], fechas: [1], fechaHora: [1], filas: resultado.movimientos.map((x) => [new Date(x.fecha), x.tipo, x.producto, x.codigo, x.categoria, x.lote, x.cantidad, x.usuario, x.referencia]) },
      ], notas: ["Los indicadores de stock son actuales. Los filtros de fechas y tipo solo restringen movimientos.", "Se reutiliza el inventario respaldado por lotes; el stock disponible excluye vencidos, bloqueados, retenidos y compromisos activos.", "El historial incluye como máximo los 100 movimientos más recientes que coinciden con los filtros."] };
  }

  const inicioMes = inicio;
  const inicioEvolucion = limitesMesPeru(shiftMonth(mes, -5)).inicio;
  if (reporte === "ventas") {
    const [ventas, pagos, cartera] = await Promise.all([
      prisma.venta.findMany({ where: { fecha: { gte: inicioEvolucion, lt: fin }, estado: { not: "ANULADA" } }, orderBy: [{ fecha: "asc" }, { id: "asc" }], select: { id: true, fecha: true, estado: true, moneda: true, importeTotal: true, saldoPendiente: true, clienteId: true, cliente: { select: { id: true, razonSocial: true, documento: true } }, detalles: { select: { cantidad: true, precioUnitario: true, descuento: true, producto: { select: { id: true, codigo: true, nombre: true, precioCompra: true } } } } } }),
      prisma.pago.findMany({ where: { fecha: { gte: inicioEvolucion, lt: fin }, venta: { estado: { not: "ANULADA" } } }, select: { monto: true, fecha: true, metodoPago: true, venta: { select: { moneda: true } } } }),
      prisma.venta.groupBy({ by: ["moneda", "clienteId"], where: { estado: { not: "ANULADA" }, saldoPendiente: { gt: 0 } }, _sum: { saldoPendiente: true }, _count: { id: true } }),
    ]);
    const ventasMes = ventas.filter((v) => dentro(v.fecha, inicioMes, fin));
    const pagosMes = pagos.filter((p) => dentro(p.fecha, inicioMes, fin));
    const acumulado = Object.fromEntries(monedas.map((moneda) => [moneda, { ventas: ventasMes.filter((v) => v.moneda === moneda), sales: sum(ventasMes.filter((v) => v.moneda === moneda).map((v) => Number(v.importeTotal))), cobros: sum(pagosMes.filter((p) => p.venta.moneda === moneda).map((p) => Number(p.monto))) }])) as Record<"PEN" | "USD", { ventas: typeof ventasMes; sales: number; cobros: number }>;
    const indicadores = monedas.flatMap((moneda) => [
      { nombre: `Ventas emitidas · ${moneda}`, valor: money(moneda, acumulado[moneda].sales), detalle: `${acumulado[moneda].ventas.length} ventas no anuladas por fecha de emisión.` },
      { nombre: `Cobros efectivos · ${moneda}`, valor: money(moneda, acumulado[moneda].cobros), detalle: "Pagos por fecha efectiva; pueden pertenecer a ventas de meses anteriores." },
      { nombre: `Cartera pendiente · ${moneda}`, valor: money(moneda, sum(cartera.filter((c) => c.moneda === moneda).map((c) => Number(c._sum.saldoPendiente ?? 0)))), detalle: `${cartera.filter((c) => c.moneda === moneda).length} clientes con ventas de saldo positivo.` },
    ]);
    const clientes = new Map<number, { id: number; nombre: string; documento: string | null; PEN: number; USD: number; ventasPEN: number; ventasUSD: number }>();
    const productos = new Map<number, { id: number; codigo: string; nombre: string; unidades: number; lineas: number }>();
    for (const v of ventasMes) {
      const c = clientes.get(v.cliente.id) ?? { id: v.cliente.id, nombre: v.cliente.razonSocial, documento: v.cliente.documento, PEN: 0, USD: 0, ventasPEN: 0, ventasUSD: 0 };
      c[v.moneda] += Number(v.importeTotal); if (v.moneda === "PEN") c.ventasPEN++; else c.ventasUSD++; clientes.set(v.cliente.id, c);
      for (const d of v.detalles) { const p = productos.get(d.producto.id) ?? { id: d.producto.id, codigo: d.producto.codigo, nombre: d.producto.nombre, unidades: 0, lineas: 0 }; p.unidades += d.cantidad; p.lineas++; productos.set(p.id, p); }
    }
    const clientesRows = monedas.flatMap((moneda) => [...clientes.values()].filter((c) => c[moneda] > 0).sort((a, b) => b[moneda] - a[moneda]).slice(0, 5).map((c) => [moneda, c.id, c.nombre, c.documento ?? "", moneda === "PEN" ? c.ventasPEN : c.ventasUSD, c[moneda]]));
    const trend = Array.from({ length: 6 }, (_, i) => shiftMonth(mes, i - 5)).map((periodo) => {
      const limits = limitesMesPeru(periodo);
      const sales = ventas.filter((v) => dentro(v.fecha, limits.inicio, limits.fin)); const collections = pagos.filter((p) => dentro(p.fecha, limits.inicio, limits.fin));
      return [periodo, ...monedas.flatMap((moneda) => [sum(sales.filter((v) => v.moneda === moneda).map((v) => Number(v.importeTotal))), sum(collections.filter((p) => p.venta.moneda === moneda).map((p) => Number(p.monto)))])];
    });
    const prevRange = limitesMesPeru(shiftMonth(mes, -1));
    const previousSales = ventas.filter((v) => dentro(v.fecha, prevRange.inicio, prevRange.fin));
    const previousCollections = pagos.filter((p) => dentro(p.fecha, prevRange.inicio, prevRange.fin));
    const comparisonRows = monedas.flatMap((m) => [
      ["Ventas emitidas", m, acumulado[m].sales, sum(previousSales.filter((v) => v.moneda === m).map((v) => Number(v.importeTotal)))],
      ["Cobros efectivos", m, acumulado[m].cobros, sum(previousCollections.filter((p) => p.venta.moneda === m).map((p) => Number(p.monto)))],
    ]);
    const rent = new Map<number, { codigo: string; nombre: string; unidades: number; ingreso: number; costo: number; falta: boolean }>();
    for (const v of ventasMes.filter((venta) => venta.moneda === "PEN")) {
      const weights = v.detalles.map((d) => Math.max(0, d.cantidad * Number(d.precioUnitario) - Number(d.descuento))); const weightTotal = sum(weights);
      v.detalles.forEach((d, i) => { const r = rent.get(d.producto.id) ?? { codigo: d.producto.codigo, nombre: d.producto.nombre, unidades: 0, ingreso: 0, costo: 0, falta: false }; r.unidades += d.cantidad; r.ingreso += weightTotal > 0 ? Number(v.importeTotal) * weights[i] / weightTotal : 0; const costo = Number(d.producto.precioCompra); if (costo <= 0) r.falta = true; else r.costo += costo * d.cantidad; rent.set(d.producto.id, r); });
    }
    const reciente = [...ventasMes].sort((a, b) => b.fecha.getTime() - a.fecha.getTime()).slice(0, 10);
    return { reporte, periodo: textoPeriodo(inicioMes, fin), filtros: [], indicadores, notas: ["Las ventas anuladas se excluyen.", "Ventas emitidas se cuentan por fecha de emisión; cobros, por fecha efectiva.", "Rentabilidad: estimación PEN con Producto.precioCompra actual; no es costo histórico ni utilidad contable."], tablas: [
      { nombre: "Evolución", titulo: "Ventas emitidas y cobros por mes", cabeceras: ["Mes", "Ventas PEN", "Cobros PEN", "Ventas USD", "Cobros USD"], importes: [2, 3, 4, 5], filas: trend.map((r) => [String(r[0]), r[1] as number, r[2] as number, r[3] as number, r[4] as number]) },
      { nombre: "Comparativo", titulo: "Comparación con el mes anterior", cabeceras: ["Indicador", "Moneda", "Período actual", "Mes anterior", "Variación %"], importes: [3, 4], filas: comparisonRows.map(([label, moneda, actual, anterior]) => [label as string, moneda as string, actual as number, anterior as number, (anterior as number) > 0 ? `${(((actual as number) - (anterior as number)) / (anterior as number) * 100).toFixed(1)}%` : "Sin base"]) },
      { nombre: "Clientes", titulo: "Clientes destacados por moneda", cabeceras: ["Moneda", "ID cliente", "Cliente", "Documento", "Ventas", "Importe"], importes: [6], filas: clientesRows },
      { nombre: "Productos", titulo: "Productos más vendidos", cabeceras: ["ID producto", "Código", "Producto", "Unidades", "Líneas de venta"], filas: [...productos.values()].sort((a, b) => b.unidades - a.unidades || a.id - b.id).slice(0, 5).map((p) => [p.id, p.codigo, p.nombre, p.unidades, p.lineas]) },
      { nombre: "Rentabilidad PEN", titulo: "Rentabilidad estimada por producto · PEN", cabeceras: ["Código", "Producto", "Unidades", "Ingreso asignado PEN", "Costo actual estimado PEN", "Margen estimado PEN"], importes: [4, 5, 6], filas: [...rent.entries()].sort((a, b) => b[1].ingreso - a[1].ingreso).slice(0, 10).map(([, r]) => [r.codigo, r.nombre, r.unidades, r.ingreso, r.falta ? "Costo incompleto" : r.costo, r.falta ? "No disponible" : r.ingreso - r.costo]) },
      { nombre: "Ventas recientes", titulo: "Últimas ventas emitidas del período", cabeceras: ["ID", "Fecha", "Cliente", "Estado", "Moneda", "Total", "Saldo actual"], fechas: [2], importes: [6, 7], filas: reciente.map((v) => [v.id, v.fecha, v.cliente.razonSocial, v.estado, v.moneda, Number(v.importeTotal), Number(v.saldoPendiente)]) },
    ], graficos: monedas.flatMap((m) => [{ titulo: `Ventas emitidas · ${m}`, items: trend.map((row) => ({ etiqueta: String(row[0]), valor: row[m === "PEN" ? 1 : 3] as number })), color: "azul" as const }, { titulo: `Cobros efectivos · ${m}`, items: trend.map((row) => ({ etiqueta: String(row[0]), valor: row[m === "PEN" ? 2 : 4] as number })), color: "verde" as const }]) };
  }

  if (reporte === "finanzas") {
    const [gastos, pagosVentas] = await Promise.all([
      prisma.gasto.findMany({ where: { fecha: { gte: inicioEvolucion, lt: fin } }, orderBy: [{ fecha: "desc" }, { id: "desc" }], select: { id: true, fecha: true, descripcion: true, monto: true, moneda: true, categoriaNombreRegistrado: true, anuladoEn: true, motivoAnulacion: true, flujoCajaLegacy: true, medioPagoLegacy: true, pagos: { select: { id: true, monto: true, fecha: true, medioPago: true, referencia: true, responsable: { select: { nombre: true } }, reversiones: { select: { id: true, tipo: true, monto: true, fecha: true, motivo: true, medioReintegro: true, referencia: true, responsable: { select: { nombre: true } } } } } } } }),
      prisma.pago.findMany({ where: { fecha: { gte: inicioMes, lt: fin }, venta: { estado: { not: "ANULADA" } } }, select: { fecha: true, monto: true, metodoPago: true, venta: { select: { moneda: true } } } }),
    ]);
    const thisMonth = gastos.filter((g) => dentro(g.fecha, inicioMes, fin)) as GastoFila[];
    const active = thisMonth.filter((g) => !g.anuladoEn);
    const resultByCurrency = Object.fromEntries(monedas.map((m) => [m, { efectivo: cero(), original: cero(), neto: cero(), saldo: cero(), anulados: cero(), pendientes: 0, parciales: 0 }])) as Record<"PEN" | "USD", { efectivo: Prisma.Decimal; original: Prisma.Decimal; neto: Prisma.Decimal; saldo: Prisma.Decimal; anulados: Prisma.Decimal; pendientes: number; parciales: number }>;
    const pagosFilas: Celda[][] = [];
    for (const g of thisMonth) {
      const pagoCompat = g.flujoCajaLegacy && g.pagos.length === 0 && g.medioPagoLegacy && g.medioPagoLegacy !== "CREDITO" ? [{ monto: g.monto, reversiones: [] }] : g.pagos;
      const c = calcularGasto({ monto: g.monto, anuladoEn: g.anuladoEn, fechaVencimiento: null, pagos: pagoCompat });
      const x = resultByCurrency[g.moneda];
      if (g.anuladoEn) x.anulados = x.anulados.add(g.monto);
      else { x.original = x.original.add(g.monto); x.efectivo = x.efectivo.add(c.efectivo); x.neto = x.neto.add(c.netoPagado); x.saldo = x.saldo.add(c.saldo); if (c.estado === "PENDIENTE") x.pendientes++; if (c.estado === "PARCIAL") x.parciales++; }
      for (const p of g.pagos) {
        pagosFilas.push([g.id, p.id, g.categoriaNombreRegistrado, g.moneda, p.monto.toNumber(), p.fecha, p.medioPago, p.referencia ?? "", p.responsable.nombre, "PAGO"]);
        for (const r of p.reversiones) pagosFilas.push([g.id, p.id, g.categoriaNombreRegistrado, g.moneda, r.monto.toNumber(), r.fecha, r.medioReintegro ?? "", r.referencia ?? r.motivo, r.responsable.nombre, r.tipo]);
      }
    }
    const methods = new Map<string, number>(); for (const p of pagosVentas) { const key = `${p.venta.moneda} · ${p.metodoPago}`; methods.set(key, (methods.get(key) ?? 0) + Number(p.monto)); }
    const indicators = monedas.flatMap((m) => [
      { nombre: `Gasto efectivo · ${m}`, valor: money(m, resultByCurrency[m].efectivo.toNumber()), detalle: "Gastos activos por fecha del gasto; menos devoluciones reales." },
      { nombre: `Neto pagado · ${m}`, valor: money(m, resultByCurrency[m].neto.toNumber()), detalle: "Pagos menos devoluciones reales y correcciones." },
      { nombre: `Saldo pendiente · ${m}`, valor: money(m, resultByCurrency[m].saldo.toNumber()), detalle: `${resultByCurrency[m].pendientes} pendientes · ${resultByCurrency[m].parciales} parciales.` },
      { nombre: `Gastos anulados · ${m}`, valor: money(m, resultByCurrency[m].anulados.toNumber()), detalle: "Importe original histórico; excluido del activo." },
    ]);
    const byCategory = new Map<string, { original: number; efectivo: number; neto: number; saldo: number }>();
    for (const g of active) { const pay = g.flujoCajaLegacy && g.pagos.length === 0 && g.medioPagoLegacy && g.medioPagoLegacy !== "CREDITO" ? [{ monto: g.monto, reversiones: [] }] : g.pagos; const c = calcularGasto({ monto: g.monto, anuladoEn: null, fechaVencimiento: null, pagos: pay }); const key = `${g.moneda} · ${g.categoriaNombreRegistrado}`; const x = byCategory.get(key) ?? { original: 0, efectivo: 0, neto: 0, saldo: 0 }; x.original += g.monto.toNumber(); x.efectivo += c.efectivo.toNumber(); x.neto += c.netoPagado.toNumber(); x.saldo += c.saldo.toNumber(); byCategory.set(key, x); }
    const trends = Array.from({ length: 6 }, (_, i) => shiftMonth(mes, i - 5)).map((periodo) => { const limits = limitesMesPeru(periodo); const rows = gastos.filter((g) => dentro(g.fecha, limits.inicio, limits.fin)); const sums = monedas.map((m) => { const items = rows.filter((g) => g.moneda === m && !g.anuladoEn); return sum(items.map((g) => g.monto.toNumber())); }); return [periodo, sums[0], sums[1]]; });
    return { reporte, periodo: textoPeriodo(inicioMes, fin), filtros: [], indicadores: indicators, notas: ["Gasto efectivo = importe original menos devoluciones reales. Corrección de error reduce el neto pagado, pero no genera flujo de caja.", "Gastos anulados no forman parte de importes activos. Compatibilidad de caja legado solo se infiere para medio real y sin pagos importados.", "Cobros de ventas se muestran como pagos efectivos agrupados por moneda y medio."], graficos: monedas.map((m) => ({ titulo: `Gasto efectivo del período · ${m}`, items: [...byCategory].filter(([key]) => key.startsWith(`${m} ·`)).map(([key, value]) => ({ etiqueta: key.split(" · ")[1], valor: value.efectivo })).sort((a, b) => b.valor - a.valor).slice(0, 8), color: "verde" as const })), tablas: [
      { nombre: "Resumen", titulo: "Evolución de gastos registrados", cabeceras: ["Mes", "Gastos originales PEN", "Gastos originales USD"], importes: [2, 3], filas: trends },
      { nombre: "Gastos", titulo: "Gastos registrados en el período", cabeceras: ["ID", "Fecha", "Categoría", "Descripción", "Moneda", "Original", "Efectivo", "Neto pagado", "Saldo", "Estado"], fechas: [2], importes: [6, 7, 8, 9], filas: thisMonth.map((g) => { const pay = g.flujoCajaLegacy && g.pagos.length === 0 && g.medioPagoLegacy && g.medioPagoLegacy !== "CREDITO" ? [{ monto: g.monto, reversiones: [] }] : g.pagos; const c = calcularGasto({ monto: g.monto, anuladoEn: g.anuladoEn, fechaVencimiento: null, pagos: pay }); return [g.id, g.fecha, g.categoriaNombreRegistrado, g.descripcion ?? "", g.moneda, g.monto.toNumber(), c.efectivo.toNumber(), c.netoPagado.toNumber(), c.saldo.toNumber(), c.estado]; }) },
      { nombre: "Pagos", titulo: "Pagos, devoluciones y correcciones de gastos", cabeceras: ["Gasto", "Pago original", "Categoría", "Moneda", "Importe afectado", "Fecha", "Medio", "Referencia / motivo", "Responsable", "Operación"], fechas: [6], fechaHora: [6], importes: [5], filas: pagosFilas },
      { nombre: "Categorías", titulo: "Gastos activos por categoría", cabeceras: ["Moneda / categoría", "Original", "Efectivo", "Neto pagado", "Saldo"], importes: [2, 3, 4, 5], filas: [...byCategory].map(([name, v]) => [name, v.original, v.efectivo, v.neto, v.saldo]) },
      { nombre: "Cobros por medio", titulo: "Cobros de ventas por medio de pago", cabeceras: ["Moneda · medio de pago", "Cobrado"], importes: [2], filas: [...methods].map(([method, value]) => [method, value]) },
    ] };
  }

  const despachos = await prisma.despacho.findMany({ where: { OR: [{ hojaRuta: { fecha: { gte: inicioMes, lt: fin } } }, { entregadoEn: { gte: inicioMes, lt: fin } }] }, orderBy: [{ hojaRuta: { fecha: "asc" } }, { id: "asc" }], select: { id: true, estado: true, fechaCreacion: true, entregadoEn: true, salidaInventarioEn: true, venta: { select: { id: true, importeTotal: true, moneda: true, cliente: { select: { razonSocial: true, documento: true } } } }, hojaRuta: { select: { id: true, fecha: true, conductor: { select: { nombre: true } }, vehiculo: { select: { placa: true, modelo: true } } } } } });
  const entregas = despachos.filter((d) => d.estado === "ENTREGADO" && d.entregadoEn && dentro(d.entregadoEn, inicioMes, fin)).length;
  const rutas = despachos.filter((d) => d.hojaRuta && dentro(d.hojaRuta.fecha, inicioMes, fin));
  const openCounts = { PENDIENTE: rutas.filter((d) => d.estado === "PENDIENTE").length, SALIDA_CONFIRMADA: rutas.filter((d) => d.estado === "SALIDA_CONFIRMADA").length, EN_RUTA: rutas.filter((d) => d.estado === "EN_RUTA").length, REPROGRAMADO: rutas.filter((d) => d.estado === "REPROGRAMADO").length };
  const summary = [
    { nombre: "Entregas confirmadas", valor: entregas, detalle: "Entregadas por fecha de confirmación en el período." },
    { nombre: "Despachos pendientes", valor: openCounts.PENDIENTE, detalle: "Despachos en rutas del período." },
    { nombre: "Salida confirmada", valor: openCounts.SALIDA_CONFIRMADA, detalle: "Mercadería entregada físicamente al conductor." },
    { nombre: "Despachos en ruta", valor: openCounts.EN_RUTA, detalle: "Despachos en rutas del período." },
    { nombre: "Despachos reprogramados", valor: openCounts.REPROGRAMADO, detalle: "Despachos en rutas del período." },
  ];
  return { reporte, periodo: textoPeriodo(inicioMes, fin), filtros: [], indicadores: summary, notas: ["Entregas se cuentan por fecha de confirmación; pendientes, en ruta y reprogramados corresponden a hojas de ruta del período.", "Importes son de la venta relacionada y no representan un pago o cobro."], graficos: [{ titulo: "Despachos por estado de ruta", items: Object.entries(openCounts).map(([etiqueta, valor]) => ({ etiqueta: etiqueta.replaceAll("_", " "), valor })), color: "ambar" }], tablas: [
    { nombre: "Despachos", titulo: "Despachos vinculados al período", cabeceras: ["Despacho", "Ruta", "Fecha ruta", "Fecha creación", "Estado", "Cliente", "Documento", "Venta", "Moneda", "Importe venta", "Conductor", "Vehículo", "Salida inventario", "Entregado"], fechas: [3, 4, 13, 14], fechaHora: [3, 4, 13, 14], importes: [10], filas: despachos.map((d) => [d.id, d.hojaRuta?.id ?? "Sin ruta", d.hojaRuta?.fecha ?? null, d.fechaCreacion, d.estado, d.venta.cliente.razonSocial, d.venta.cliente.documento ?? "", d.venta.id, d.venta.moneda, Number(d.venta.importeTotal), d.hojaRuta?.conductor.nombre ?? "Sin asignar", d.hojaRuta ? `${d.hojaRuta.vehiculo.placa} · ${d.hojaRuta.vehiculo.modelo}` : "Sin asignar", d.salidaInventarioEn, d.entregadoEn]) },
    { nombre: "Estados", titulo: "Despachos por estado (rutas del período)", cabeceras: ["Estado", "Cantidad"], filas: Object.entries(openCounts).map(([s, n]) => [s, n]).concat([["Entregado en el período", entregas]]) },
  ] };
}

export async function consultarReporteLogistica(mes: string) {
  return consultarDocumento("logistica", mes, new URLSearchParams());
}

function shiftMonth(mes: string, offset: number) { const [year, month] = mes.split("-").map(Number); const date = new Date(Date.UTC(year, month - 1 + offset, 1)); return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`; }

function hojaSegura(name: string) { return name.slice(0, 31).replace(/[\\/*?:[\]]/g, " "); }

async function generarExcel(doc: Documento, empresa: Awaited<ReturnType<typeof obtenerConfiguracionEmpresa>>) {
  const workbook = new ExcelJS.Workbook(); workbook.creator = empresa?.nombreComercial || empresa?.razonSocial || "Borsuas ERP"; workbook.company = empresa?.razonSocial || ""; workbook.created = new Date();
  const companyLine = [empresa?.razonSocial, empresa?.nombreComercial, empresa?.ruc ? `RUC ${empresa.ruc}` : null, empresa?.direccionFiscal, empresa?.telefono, empresa?.correo].filter(Boolean).join(" | ");
  let logoBase64: string | null = null; let logoSize = { width: 72, height: 42 };
  try { const svg = await readFile(resolve(process.cwd(), "public", "branding", "borsuas-logo.svg")); const meta = await sharp(svg).metadata(); const png = await sharp(svg).png().toBuffer(); logoBase64 = `data:image/png;base64,${png.toString("base64")}`; if (meta.width && meta.height) { const s = Math.min(100 / meta.width, 42 / meta.height); logoSize = { width: meta.width * s, height: meta.height * s }; } } catch { /* El documento conserva su encabezado textual si el recurso no está disponible. */ }
  const createSheet = (name: string, title: string, headers: string[], rows: Celda[][], fechas: number[] = [], importes: number[] = [], fechaHora: number[] = [], porcentajes: number[] = []) => {
    const sheet = workbook.addWorksheet(hojaSegura(name), { views: [{ state: "frozen", ySplit: 6, showGridLines: false }] });
    const totalColumns = Math.max(1, headers.length); for (let i = 1; i <= totalColumns; i++) sheet.getColumn(i).width = Math.min(42, Math.max(14, Math.max((headers[i - 1] ?? "").length + 2, ...rows.slice(0, 80).map((r) => String(r[i - 1] ?? "").length + 2))));
    const titleStart = (name === "Resumen" || name === "Resumen ejecutivo") && logoBase64 ? Math.min(3, totalColumns) : 1;
    sheet.mergeCells(1, titleStart, 1, totalColumns); sheet.getRow(1).height = 34; const heading = sheet.getCell(1, titleStart); heading.value = title.toUpperCase(); heading.font = { name: "Aptos Display", size: 15, bold: true, color: { argb: "FFFFFFFF" } }; heading.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF123E70" } }; heading.alignment = { vertical: "middle" };
    for (let i = 1; i < titleStart; i++) sheet.getCell(1, i).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF123E70" } };
    sheet.mergeCells(2, 1, 2, totalColumns); sheet.getCell(2, 1).value = companyLine || "Borsuas ERP"; sheet.getCell(2, 1).font = { name: "Aptos", size: 9, color: { argb: "FF334155" } };
    sheet.mergeCells(3, 1, 3, totalColumns); sheet.getCell(3, 1).value = `Período: ${doc.periodo} · Generado: ${new Intl.DateTimeFormat("es-PE", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Lima" }).format(new Date())} (America/Lima)`; sheet.getCell(3, 1).font = { name: "Aptos", size: 9, color: { argb: "FF475569" } };
    sheet.mergeCells(4, 1, 4, totalColumns); sheet.getCell(4, 1).value = `Filtros: ${doc.filtros.join(" · ") || "Ninguno"}`; sheet.getCell(4, 1).font = { name: "Aptos", size: 8, italic: true, color: { argb: "FF64748B" } };
    sheet.addRow([]); const header = sheet.addRow(headers); header.height = 25; header.font = { name: "Aptos", size: 9, bold: true, color: { argb: "FFFFFFFF" } }; header.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF123E70" } }; header.alignment = { wrapText: true, vertical: "middle" };
    const safeRows = rows.length ? rows : [["Sin registros para el período y filtros seleccionados", ...headers.slice(1).map(() => null)]];
    for (const data of safeRows) { const row = sheet.addRow(data.map((x) => typeof x === "string" && /^[\s]*[=+@]/.test(x) ? `'${x}` : x)); row.eachCell((cell, col) => { cell.font = { name: "Aptos", size: 9, color: { argb: "FF1E293B" } }; cell.alignment = { vertical: "top", wrapText: true }; if (fechas.includes(col)) cell.numFmt = fechaHora.includes(col) ? "dd/mm/yyyy hh:mm" : "dd/mm/yyyy"; if (importes.includes(col)) cell.numFmt = "#,##0.00;[Red]-#,##0.00"; if (porcentajes.includes(col)) cell.numFmt = '0.0"%"'; }); }
    if (rows.length) sheet.autoFilter = { from: { row: 6, column: 1 }, to: { row: sheet.rowCount, column: totalColumns } };
    if (logoBase64 && (name === "Resumen" || name === "Resumen ejecutivo")) { const id = workbook.addImage({ base64: logoBase64, extension: "png" }); sheet.addImage(id, { tl: { col: 0, row: 0 }, ext: logoSize }); }
    return sheet;
  };
  const appendTable = (sheet: ExcelJS.Worksheet, table: Tabla) => {
    const start = sheet.rowCount + 2;
    const columns = Math.max(table.cabeceras.length, sheet.columnCount);
    sheet.mergeCells(start, 1, start, table.cabeceras.length);
    const title = sheet.getCell(start, 1); title.value = table.titulo; title.font = { name: "Aptos", size: 11, bold: true, color: { argb: "FF123E70" } };
    const header = sheet.addRow(table.cabeceras); header.height = 24; header.font = { name: "Aptos", size: 9, bold: true, color: { argb: "FFFFFFFF" } }; header.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF123E70" } }; header.alignment = { wrapText: true, vertical: "middle" };
    for (const data of table.filas.length ? table.filas : [["Sin registros para los filtros seleccionados", ...table.cabeceras.slice(1).map(() => null)]]) {
      const row = sheet.addRow(data.map((value) => typeof value === "string" && /^[\s]*[=+@]/.test(value) ? `'${value}` : value));
      row.eachCell((cell, col) => { cell.font = { name: "Aptos", size: 9, color: { argb: "FF1E293B" } }; cell.alignment = { vertical: "top", wrapText: true }; if (table.fechas?.includes(col)) cell.numFmt = table.fechaHora?.includes(col) ? "dd/mm/yyyy hh:mm" : "dd/mm/yyyy"; if (table.importes?.includes(col)) cell.numFmt = "#,##0.00;[Red]-#,##0.00"; if (table.porcentajes?.includes(col)) cell.numFmt = '0.0"%"'; });
    }
    for (let i = 1; i <= columns; i++) sheet.getColumn(i).width = Math.min(42, Math.max(sheet.getColumn(i).width ?? 14, 14));
  };
  if (doc.secciones) {
    const executive = createSheet("Resumen ejecutivo", "Reporte general · Resumen ejecutivo", ["Indicador", "Valor", "Interpretación"], doc.indicadores.map((i) => [i.nombre, i.valor, i.detalle]));
    for (const note of doc.notas) executive.addRow(["Nota", note]);
    executive.getColumn(1).width = 38; executive.getColumn(2).width = 28; executive.getColumn(3).width = 82;
    for (const section of doc.secciones) {
      const sheet = createSheet(section.nombre, `Reporte general · ${section.titulo}`, ["Indicador", "Valor", "Interpretación"], section.indicadores.map((i) => [i.nombre, i.valor, i.detalle]));
      for (const table of section.tablas) appendTable(sheet, table);
      for (const note of section.notas) sheet.addRow(["Nota", note]);
      for (const grafico of section.graficos) sheet.addRow(["Gráfico", grafico.titulo, grafico.items.map((item) => `${item.etiqueta}: ${item.valor}`).join(" · ")]);
    }
    return new Uint8Array(await workbook.xlsx.writeBuffer());
  }
  createSheet("Resumen", `Reporte ${doc.reporte} · Resumen`, ["Indicador", "Valor", "Interpretación"], doc.indicadores.map((i) => [i.nombre, i.valor, i.detalle]));
  const summary = workbook.getWorksheet("Resumen"); if (summary) { for (const note of doc.notas) summary.addRow(["Nota", note]); summary.getColumn(1).width = 38; summary.getColumn(2).width = 28; summary.getColumn(3).width = 82; }
  for (const table of doc.tablas) createSheet(table.nombre, table.titulo, table.cabeceras, table.filas, table.fechas, table.importes, table.fechaHora, table.porcentajes);
  return new Uint8Array(await workbook.xlsx.writeBuffer());
}

function safePdfText(value: unknown) { return String(value ?? "").replace(/[\r\n\t]+/g, " ").replace(/\s+/g, " ").trim().replace(/[–—]/g, "-").replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/[^\u0020-\u00ff]/g, "?"); }
function wrap(value: unknown, font: PDFFont, size: number, max: number) { const words = safePdfText(value).split(" "); const lines: string[] = []; let line = ""; for (const word of words) { let next = line ? `${line} ${word}` : word; if (font.widthOfTextAtSize(next, size) <= max) { line = next; continue; } if (line) lines.push(line); line = ""; if (font.widthOfTextAtSize(word, size) <= max) line = word; else { let chunk = ""; for (const char of word) { if (font.widthOfTextAtSize(chunk + char, size) > max && chunk) { lines.push(chunk); chunk = char; } else chunk += char; } line = chunk; } } if (line) lines.push(line); return lines.length ? lines : [""]; }
function tablasPdf(doc: Documento): Tabla[] {
  const crear = (base: Tabla, titulo: string, cabeceras: string[], indices: number[], filas?: Celda[][], fechas?: number[], fechaHora?: number[], fechasCalendarioUTC?: number[]) => ({
    nombre: `${base.nombre} ${titulo}`.slice(0, 31), titulo, cabeceras, filas: filas ?? base.filas.map((fila) => indices.map((i) => fila[i])), fechas, fechaHora, fechasCalendarioUTC,
  });
  return doc.tablas.flatMap((tabla) => {
    if (doc.reporte === "compras" && tabla.nombre === "Órdenes") return [
      crear(tabla, "Órdenes y proveedores", ["Orden", "Proveedor", "Fecha", "Estado", "Moneda"], [0, 1, 3, 4, 5], undefined, [3]),
      crear(tabla, "Importes por orden", ["Orden", "Moneda", "Ordenado", "Recibido", "% recibido", "Desembolsado"], [0, 5, 6, 7, 8, 9], tabla.filas.map((fila) => [fila[0], fila[5], fila[6], fila[7], `${fila[8]}%`, fila[9]])),
      crear(tabla, "Productos por orden", ["Orden", "Proveedor", "Productos"], [0, 1, 2]),
    ];
    if (doc.reporte === "inventario" && tabla.nombre === "Stock") return [
      crear(tabla, "Stock e identificación", ["Código", "Producto", "Categoría", "Activo", "Estados"], [1, 2, 3, 4, 11]),
      crear(tabla, "Disponibilidad por producto", ["Código", "Producto", "Respaldado", "Apto", "Comprometido", "Disponible", "Mínimo", "Apto - mínimo"], [1, 2, 5, 6, 7, 8, 9, 10]),
    ];
    if (doc.reporte === "inventario" && tabla.nombre === "Lotes") return [
      crear(tabla, "Lote y vencimiento", ["Producto", "Código", "Lote", "Ingreso", "Vencimiento", "Clasificación", "Días restantes"], [0, 1, 2, 3, 4, 9, 10], undefined, [4, 5], undefined, [4, 5]),
      crear(tabla, "Cantidades y calidad", ["Producto", "Código", "Lote", "Inicial", "Restante", "Retenido", "Calidad"], [0, 1, 2, 5, 6, 7, 8]),
    ];
    if (doc.reporte === "inventario" && tabla.nombre === "Movimientos") return [crear(tabla, "Movimientos recientes", ["Fecha y hora", "Tipo", "Producto / código / categoría", "Lote", "Cantidad", "Responsable", "Referencia"], [0, 1, 2, 5, 6, 7, 8], tabla.filas.map((fila) => [fila[0], fila[1], `${fila[2]} / ${fila[3]} / ${fila[4]}`, fila[5], fila[6], fila[7], fila[8]]), [1], [1])];
    if (doc.reporte === "logistica" && tabla.nombre === "Despachos") return [
      crear(tabla, "Despachos y ventas asociadas", ["Despacho", "Ruta", "Fecha de ruta", "Estado", "Cliente", "Venta", "Moneda", "Importe"], [0, 1, 2, 4, 5, 7, 8, 9], undefined, [3]),
      crear(tabla, "Asignación y marcas de tiempo", ["Despacho", "Fecha de creación", "Conductor", "Vehículo", "Salida de inventario", "Entregado"], [0, 3, 10, 11, 12, 13], undefined, [2, 5, 6], [2, 5, 6]),
    ];
    if (doc.reporte === "finanzas" && tabla.nombre === "Pagos") return [crear(tabla, "Operaciones de gastos", ["Gasto / pago", "Categoría / moneda", "Importe", "Fecha", "Medio", "Referencia o motivo", "Responsable / operación"], [0, 2, 4, 5, 6, 7, 8], tabla.filas.map((fila) => [fila[0] === fila[1] ? fila[0] : `${fila[0]} / ${fila[1]}`, `${fila[2]} / ${fila[3]}`, fila[4], fila[5], fila[6], fila[7], `${fila[8]} / ${fila[9]}`]), [4], [4])];
    return [tabla];
  });
}

async function generarPdf(doc: Documento, empresa: Awaited<ReturnType<typeof obtenerConfiguracionEmpresa>>) {
  const pdf = await PDFDocument.create(); const logo = await cargarLogotipoPdf(pdf); const regular = await pdf.embedFont(StandardFonts.Helvetica); const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const width = 595.28, height = 841.89, margin = 40, bottom = 48, navy = rgb(0.055, 0.16, 0.29), ink = rgb(0.12, 0.17, 0.23), muted = rgb(0.4, 0.46, 0.53), pale = rgb(0.95, 0.97, 0.99), green = rgb(0.04, 0.48, 0.34), white = rgb(1, 1, 1);
  let pages: PDFPage[] = []; let page = null as unknown as PDFPage; let y = 0;
  const tituloDocumento = doc.reporte === "resumen" ? "REPORTE GENERAL" : `REPORTE ${doc.reporte.toUpperCase()}`;
  const newPage = (continuation = false) => { page = pdf.addPage([width, height]); pages.push(page); dibujarEncabezadoPdf({ pagina: page, logotipo: logo, ancho: width, alto: height, margen: margin, regular, negrita: bold, empresa, titulo: tituloDocumento, periodo: doc.periodo, detalle: continuation ? "CONTINUACIÓN" : undefined }); y = height - INICIO_CONTENIDO_PDF; };
  const text = (value: unknown, x: number, baseline: number, font = regular, size = 8, color = ink) => page.drawText(safePdfText(value), { x, y: baseline, font, size, color });
  const ensure = (needed: number, continuation = true) => { if (!page || y - needed < bottom) newPage(continuation); };
  newPage(false);
  text(`Período: ${doc.periodo}`, margin, y, bold, 9, navy); y -= 18;
  if (doc.filtros.length) { for (const f of doc.filtros) { for (const line of wrap(f, regular, 7.2, width - margin * 2)) { ensure(12); text(line, margin, y, regular, 7.2, muted); y -= 10; } } y -= 5; }
  text("Indicadores", margin, y, bold, 11, navy); y -= 16;
  for (const indicador of doc.indicadores) { ensure(28); page.drawRectangle({ x: margin, y: y - 22, width: width - margin * 2, height: 25, color: pale }); text(indicador.nombre, margin + 7, y - 7, bold, 7.5, navy); text(indicador.valor, width - margin - 145, y - 7, bold, 8, navy); text(indicador.detalle, margin + 7, y - 17, regular, 6.2, muted); y -= 30; }
  if (doc.notas.length) { y -= 4; for (const note of doc.notas) for (const line of wrap(`• ${note}`, regular, 7, width - margin * 2)) { ensure(11); text(line, margin, y, regular, 7, muted); y -= 9; } y -= 6; }
  if (doc.graficos?.length) {
    text("Gráficos ejecutivos", margin, y, bold, 11, navy); y -= 17;
    for (const chart of doc.graficos) {
      const usable = width - margin * 2;
      const color = chart.color === "verde" ? green : chart.color === "ambar" ? rgb(0.82, 0.45, 0.08) : navy;
      ensure(28);
      text(chart.titulo, margin, y, bold, 8.5, navy); y -= 13;
      const max = Math.max(0, ...chart.items.map((item) => item.valor));
      if (!max) { text("Sin registros para mostrar.", margin + 5, y, regular, 7, muted); y -= 14; continue; }
      for (const item of chart.items) {
        ensure(13);
        text(wrap(item.etiqueta, regular, 6.2, 110)[0], margin, y, regular, 6.2, ink);
        const barX = margin + 118, barMax = usable - 164, barWidth = Math.max(item.valor > 0 ? 1 : 0, barMax * item.valor / max);
        page.drawRectangle({ x: barX, y: y - 2, width: barMax, height: 5, color: pale });
        if (barWidth > 0) page.drawRectangle({ x: barX, y: y - 2, width: barWidth, height: 5, color });
        text(fmt(item.valor), barX + barMax + 5, y, regular, 6.2, muted);
        y -= 11;
      }
      y -= 8;
    }
  }
  for (const table of tablasPdf(doc)) {
    ensure(38); text(table.titulo, margin, y, bold, 10, navy); y -= 15;
    const columns = table.cabeceras.length; const usable = width - margin * 2; const colWidth = usable / columns; const fontSize = columns > 9 ? 5.5 : columns > 6 ? 6.2 : 7;
    const drawHeaders = () => { page.drawRectangle({ x: margin, y: y - 17, width: usable, height: 18, color: navy }); table.cabeceras.forEach((header, index) => { const lines = wrap(header, bold, fontSize, colWidth - 6); text(lines[0], margin + index * colWidth + 3, y - 11, bold, fontSize, white); }); y -= 19; };
    drawHeaders();
    if (!table.filas.length) { ensure(20); text("Sin registros para los filtros seleccionados.", margin + 4, y - 8, regular, 7, muted); y -= 18; continue; }
    for (const row of table.filas) {
      const cells = table.cabeceras.map((_, index) => wrap(row[index] instanceof Date ? new Intl.DateTimeFormat("es-PE", { dateStyle: "short", ...(table.fechaHora?.includes(index + 1) ? { timeStyle: "short" as const } : {}), timeZone: table.fechasCalendarioUTC?.includes(index + 1) ? "UTC" : "America/Lima" }).format(row[index] as Date) : row[index], regular, fontSize, colWidth - 6));
      const rowHeight = Math.max(17, Math.max(...cells.map((lines) => lines.length)) * (fontSize + 2) + 5);
      if (y - rowHeight < bottom) { newPage(true); text(table.titulo, margin, y, bold, 9, navy); y -= 13; drawHeaders(); }
      if (Math.floor(y / rowHeight) % 2 === 0) page.drawRectangle({ x: margin, y: y - rowHeight + 2, width: usable, height: rowHeight, color: pale });
      cells.forEach((lines, col) => lines.forEach((line, lineIndex) => text(line, margin + col * colWidth + 3, y - 8 - lineIndex * (fontSize + 2), regular, fontSize, ink)));
      y -= rowHeight;
    }
    y -= 12;
  }
  pages.forEach((p, index) => { p.drawLine({ start: { x: margin, y: 38 }, end: { x: width - margin, y: 38 }, thickness: 0.5, color: green }); p.drawText(`${empresa?.pieDocumento || "Borsuas ERP"} · ${index + 1} / ${pages.length}`, { x: margin, y: 25, font: regular, size: 7, color: muted }); });
  return new Uint8Array(await pdf.save());
}

export async function exportarReporteIndividual(reporte: ReporteExportable, mes: string, formato: "xlsx" | "pdf", query: Query) {
  const [doc, empresa] = await Promise.all([consultarDocumento(reporte, mes, query), obtenerConfiguracionEmpresa()]);
  const filas = doc.tablas.reduce((total, tabla) => total + tabla.filas.length, 0);
  if (filas > 5000) throw new Error("El resultado supera el límite de 5,000 filas; aplique filtros para exportar el reporte completo.");
  const filename = `BORSUAS-${reporte}-${mes}.${formato}`;
  if (formato === "xlsx") return { bytes: await generarExcel(doc, empresa), filename, contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" };
  return { bytes: await generarPdf(doc, empresa), filename, contentType: "application/pdf" };
}
