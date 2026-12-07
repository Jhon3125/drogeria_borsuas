import Link from "next/link";
import { Prisma } from "@/generated/prisma/client";
import type { MetodoPago } from "@/generated/prisma/enums";
import { prisma } from "@/lib/prisma";
import { exigirRol } from "@/lib/guard";
import { calcularGasto } from "@/lib/gastos/calculos";
import { desplazarMesReporte, esMesReporteValido, limitesMesPeru, mesActualPeru } from "@/lib/reportes/periodo";
import { consultarReporteCompras } from "@/lib/reportes/compras";
import { consultarReporteInventario } from "@/lib/reportes/inventario";
import { consultarReporteLogistica } from "@/lib/reportes/exportacion-individual";
import { ReporteComprasClient } from "./reporte-compras-client";
import { ReporteInventarioClient } from "./reporte-inventario-client";
import { AccionesExportacion } from "./acciones-exportacion";
import { AccesoReporte, PestanasReportes } from "./pestanas-reportes";
import { ArrowDownRight, CalendarDays, CreditCard, Download, FileSpreadsheet, PackageCheck, ReceiptText, ShoppingCart, TrendingDown, TrendingUp, Truck, Wallet } from "lucide-react";

export const dynamic = "force-dynamic";
type Props = { searchParams: Promise<{ mes?: string; comprasDesde?: string; comprasHasta?: string; comprasProveedorId?: string; comprasProductoId?: string; comprasEstado?: string; comprasMoneda?: string }> };
const pen = (n: number) => new Intl.NumberFormat("es-PE", { style: "currency", currency: "PEN" }).format(n);
const formatoMoneda = (moneda: "PEN" | "USD", importe: number) => new Intl.NumberFormat("es-PE", { style: "currency", currency: moneda }).format(importe);
const entero = (n: number) => new Intl.NumberFormat("es-PE").format(n);
const mesNombre = (d: Date) => new Intl.DateTimeFormat("es-PE", { month: "short", year: "numeric", timeZone: "UTC" }).format(d);
const fechaPE = (d: Date) => d.toLocaleDateString("es-PE", { timeZone: "America/Lima" });
const sumar = (valores: number[]) => valores.reduce((a, b) => a + b, 0);
const pct = (v: number, total: number) => total > 0 ? Math.min(100, Math.max(0, 100 * v / total)) : 0;
type MonedaGasto = "PEN" | "USD";
type GastoReporte = {
 id: number;
 fecha: Date;
 monto: Prisma.Decimal;
 moneda: MonedaGasto;
 categoriaNombreRegistrado: string;
 anuladoEn: Date | null;
 motivoAnulacion: string | null;
 fechaVencimiento: Date | null;
 flujoCajaLegacy: boolean;
 medioPagoLegacy: MetodoPago | null;
 pagos: { monto: Prisma.Decimal; reversiones: { tipo: "DEVOLUCION_REAL" | "CORRECCION_ERROR"; monto: Prisma.Decimal }[] }[];
};
type ResumenGasto = { original: Prisma.Decimal; efectivo: Prisma.Decimal; netoPagado: Prisma.Decimal; saldo: Prisma.Decimal; cantidad: number; anuladosOriginal: Prisma.Decimal; anuladosCantidad: number };
const cero = () => new Prisma.Decimal(0);
const nuevoResumenGasto = (): ResumenGasto => ({ original: cero(), efectivo: cero(), netoPagado: cero(), saldo: cero(), cantidad: 0, anuladosOriginal: cero(), anuladosCantidad: 0 });
function resumirGastos(gastos: GastoReporte[]) {
 const resumen: Record<MonedaGasto, ResumenGasto> = { PEN: nuevoResumenGasto(), USD: nuevoResumenGasto() };
 for (const gasto of gastos) {
  const moneda = resumen[gasto.moneda];
  if (gasto.anuladoEn) {
   moneda.anuladosOriginal = moneda.anuladosOriginal.add(gasto.monto);
   moneda.anuladosCantidad += 1;
   continue;
  }
  const calculo = calcularGastoReporte(gasto);
  moneda.original = moneda.original.add(gasto.monto);
  moneda.efectivo = moneda.efectivo.add(calculo.efectivo);
  moneda.netoPagado = moneda.netoPagado.add(calculo.netoPagado);
  moneda.saldo = moneda.saldo.add(calculo.saldo);
  moneda.cantidad += 1;
 }
 return resumen;
}
const dineroGasto = (moneda: MonedaGasto, importe: Prisma.Decimal) => new Intl.NumberFormat("es-PE", { style: "currency", currency: moneda }).format(importe.toNumber());
const alturaDecimal = (valor: Prisma.Decimal, maximo: Prisma.Decimal) => maximo.lte(0) || valor.lte(0) ? 0 : Math.max(2, Math.min(100, valor.div(maximo).mul(100).toNumber()));
function calcularGastoReporte(gasto: GastoReporte) {
 const sinPagosRegistrados = gasto.flujoCajaLegacy && gasto.pagos.length === 0;
 const tienePagoLegado = sinPagosRegistrados && gasto.medioPagoLegacy !== null && gasto.medioPagoLegacy !== "CREDITO";
 // En compatibilidad con Caja, un gasto legado con medio real cuenta como pagado solo si no fue backfilleado.
 return calcularGasto(tienePagoLegado ? { ...gasto, pagos: [{ monto: gasto.monto, reversiones: [] }] } : gasto);
}

function Tarjeta({ titulo, valor, subtitulo, icono: Icono, tono = "blue" }: { titulo: string; valor: string; subtitulo: string; icono: typeof Wallet; tono?: "blue" | "green" | "amber" | "violet" }) {
 const colores = { blue: "bg-sky-50 text-sky-700", green: "bg-emerald-50 text-emerald-700", amber: "bg-amber-50 text-amber-700", violet: "bg-violet-50 text-violet-700" };
 return <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
  <div className="flex items-start justify-between gap-3"><p className="text-sm font-medium text-slate-500">{titulo}</p><span className={`rounded-xl p-2.5 ${colores[tono]}`}><Icono className="h-5 w-5"/></span></div>
  <p className="mt-3 text-2xl font-bold tracking-tight text-[#123E70]">{valor}</p><p className="mt-2 text-xs text-slate-500">{subtitulo}</p>
 </article>;
}
function Seccion({ titulo, subtitulo, children }: { titulo: string; subtitulo?: string; children: React.ReactNode }) {
 return <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6"><div className="mb-5"><h2 className="text-lg font-bold text-[#123E70]">{titulo}</h2>{subtitulo && <p className="mt-1 text-sm text-slate-500">{subtitulo}</p>}</div>{children}</section>;
}
function IndicadorResumen({ titulo, valor, detalle, color = "blue" }: { titulo: string; valor: string; detalle: string; color?: "blue" | "green" | "amber" | "violet" }) {
 const tonos = { blue: "border-sky-200 bg-sky-50", green: "border-emerald-200 bg-emerald-50", amber: "border-amber-200 bg-amber-50", violet: "border-violet-200 bg-violet-50" };
 return <article className={`min-w-0 rounded-xl border p-4 ${tonos[color]}`}><p className="text-xs font-semibold text-slate-600">{titulo}</p><p className="mt-2 truncate text-xl font-bold text-[#123E70]">{valor}</p><p className="mt-1 text-xs leading-5 text-slate-500">{detalle}</p></article>;
}
function BarrasResumen({ titulo, datos, color = "bg-sky-600", formato = (valor: number) => entero(valor) }: { titulo: string; datos: { etiqueta: string; valor: number }[]; color?: string; formato?: (valor: number) => string }) {
 const maximo = Math.max(0, ...datos.map((dato) => dato.valor));
 return <section className="min-w-0 rounded-xl border border-slate-200 p-4"><h3 className="mb-3 text-sm font-bold text-[#123E70]">{titulo}</h3>{maximo > 0 ? <div className="space-y-3">{datos.map((dato) => <div key={dato.etiqueta}><div className="mb-1 flex items-center justify-between gap-2 text-xs"><span className="truncate text-slate-600">{dato.etiqueta}</span><b className="shrink-0 text-slate-700">{formato(dato.valor)}</b></div><div className="h-2 overflow-hidden rounded-full bg-slate-100"><div className={`h-full rounded-full ${color}`} style={{ width: `${Math.max(2, dato.valor / maximo * 100)}%` }} /></div></div>)}</div> : <p className="py-3 text-sm text-slate-500">Sin datos para mostrar en el período.</p>}</section>;
}

export default async function ReportesPage({ searchParams }: Props) {
 await exigirRol(["SUPER_ADMIN", "ADMIN"]);
 const params = await searchParams;
 const ahora = new Date();
 const mes = esMesReporteValido(params.mes) ? params.mes : mesActualPeru(ahora);
 const { inicio, fin } = limitesMesPeru(mes);
 const mesAnteriorReporte = desplazarMesReporte(mes, -1);
 const inicioMesAnterior = limitesMesPeru(mesAnteriorReporte).inicio;
 const mesInicioEvolucion = desplazarMesReporte(mes, -5);
 const inicioEvolucion = limitesMesPeru(mesInicioEvolucion).inicio;
 const meses = Array.from({length:6}, (_,i)=>{
  const periodo = desplazarMesReporte(mes, i - 5);
  const rango = limitesMesPeru(periodo);
  return { label: mesNombre(rango.inicio), ...rango };
 });
 const filtrosCompras = {
  desde: params.comprasDesde,
  hasta: params.comprasHasta,
  proveedorId: params.comprasProveedorId,
  productoId: params.comprasProductoId,
  estado: params.comprasEstado,
  moneda: params.comprasMoneda,
 };
 const hayFiltrosCompra = Object.values(filtrosCompras).some((valor) => Boolean(valor));
 const reporteComprasPromise = consultarReporteCompras(mes, filtrosCompras);
 const reporteComprasResumenPromise = hayFiltrosCompra ? consultarReporteCompras(mes) : reporteComprasPromise;
 const reporteInventarioPromise = consultarReporteInventario({}, { incluirOpciones: true });
 const reporteLogisticaPromise = consultarReporteLogistica(mes);
 const [ventas, cobros, gastos, despachos, carteraAgrupada, reporteCompras, reporteComprasResumen, reporteInventario, proveedoresReporte, productosReporte, reporteLogistica] = await Promise.all([
  prisma.venta.findMany({where:{fecha:{gte:inicioEvolucion,lt:fin},estado:{not:"ANULADA"}},select:{id:true,fecha:true,importeTotal:true,saldoPendiente:true,estado:true,moneda:true,cliente:{select:{id:true,razonSocial:true,documento:true}},detalles:{select:{cantidad:true,precioUnitario:true,descuento:true,producto:{select:{id:true,codigo:true,nombre:true,precioCompra:true}}}}}}),
  prisma.pago.findMany({where:{fecha:{gte:inicioEvolucion,lt:fin},venta:{estado:{not:"ANULADA"}}},select:{monto:true,fecha:true,metodoPago:true,venta:{select:{moneda:true}}}}),
  prisma.gasto.findMany({where:{fecha:{gte:inicioEvolucion,lt:fin}},select:{id:true,monto:true,moneda:true,fecha:true,categoriaNombreRegistrado:true,anuladoEn:true,motivoAnulacion:true,fechaVencimiento:true,flujoCajaLegacy:true,medioPagoLegacy:true,pagos:{select:{monto:true,reversiones:{select:{tipo:true,monto:true}}}}}}),
  prisma.despacho.findMany({where:{OR:[{estado:{in:["PENDIENTE","SALIDA_CONFIRMADA","EN_RUTA","REPROGRAMADO"]}},{estado:"ENTREGADO",entregadoEn:{gte:inicio,lt:fin}},{hojaRuta:{fecha:{gte:inicio,lt:fin}}}]},select:{id:true,estado:true,entregadoEn:true,hojaRuta:{select:{fecha:true}}}}),
  prisma.venta.groupBy({by:["moneda","clienteId"],where:{estado:{not:"ANULADA"},saldoPendiente:{gt:0}},_sum:{saldoPendiente:true},_count:{id:true}}),
  reporteComprasPromise,
  reporteComprasResumenPromise,
  reporteInventarioPromise,
  prisma.proveedor.findMany({ orderBy: { razonSocial: "asc" }, select: { id: true, razonSocial: true } }),
  prisma.producto.findMany({ orderBy: [{ nombre: "asc" }, { codigo: "asc" }], select: { id: true, nombre: true, codigo: true } }),
  reporteLogisticaPromise,
 ]);
 const gastosReporte = gastos as GastoReporte[];
 const cartera = { PEN: { saldo: 0, ventas: 0, clientes: 0 }, USD: { saldo: 0, ventas: 0, clientes: 0 } };
 for (const cuenta of carteraAgrupada) {
  cartera[cuenta.moneda].saldo += Number(cuenta._sum.saldoPendiente ?? 0);
  cartera[cuenta.moneda].ventas += cuenta._count.id;
  cartera[cuenta.moneda].clientes += 1;
 }
 const dentro = (d:Date, desde = inicio, hasta = fin)=> d >= desde && d < hasta;
 const ventasMes=ventas.filter(v=>dentro(v.fecha));
 const ventasMesPEN=ventasMes.filter(v=>v.moneda==="PEN");
 const ventasMesUSD=ventasMes.filter(v=>v.moneda==="USD");
 const cobrosMes=cobros.filter(p=>dentro(p.fecha));
 const cobrosMesPEN=cobrosMes.filter(p=>p.venta.moneda==="PEN");
 const cobrosMesUSD=cobrosMes.filter(p=>p.venta.moneda==="USD");
 const gastosMes=gastosReporte.filter(g=>dentro(g.fecha));
 const gastosMesAnterior=gastosReporte.filter(g=>dentro(g.fecha,inicioMesAnterior,inicio));
 const facturado={PEN:sumar(ventasMesPEN.map(v=>Number(v.importeTotal))),USD:sumar(ventasMesUSD.map(v=>Number(v.importeTotal)))};
 const cobrado={PEN:sumar(cobrosMesPEN.map(p=>Number(p.monto))),USD:sumar(cobrosMesUSD.map(p=>Number(p.monto)))};
 const resumenGastosMes=resumirGastos(gastosMes);
 const estadosGastoPendiente = { PEN: { pendientes: 0, parciales: 0 }, USD: { pendientes: 0, parciales: 0 } };
 for (const gasto of gastosMes) {
  if (gasto.anuladoEn) continue;
  const estado = calcularGastoReporte(gasto).estado;
  if (estado === "PENDIENTE") estadosGastoPendiente[gasto.moneda].pendientes += 1;
  if (estado === "PARCIAL") estadosGastoPendiente[gasto.moneda].parciales += 1;
 }
 const resumenGastosAnterior=resumirGastos(gastosMesAnterior);
 const saldoVentasMes=sumar(ventasMesPEN.map(v=>Number(v.saldoPendiente)));
 const progreso={PEN:pct(cobrado.PEN,facturado.PEN),USD:pct(cobrado.USD,facturado.USD)};
 const entregados=despachos.filter(d=>d.estado==="ENTREGADO" && d.entregadoEn && dentro(d.entregadoEn)).length;
 const rutasMes=despachos.filter(d=>d.hojaRuta && dentro(d.hojaRuta.fecha));
 const programados=rutasMes.filter(d=>d.estado==="PENDIENTE").length;
 const enRuta=rutasMes.filter(d=>d.estado==="EN_RUTA").length;
 const reprogramados=rutasMes.filter(d=>d.estado==="REPROGRAMADO").length;
 const despachosAbiertos = {
  PENDIENTE: despachos.filter((d) => d.estado === "PENDIENTE").length,
  SALIDA_CONFIRMADA: despachos.filter((d) => d.estado === "SALIDA_CONFIRMADA").length,
  EN_RUTA: despachos.filter((d) => d.estado === "EN_RUTA").length,
  REPROGRAMADO: despachos.filter((d) => d.estado === "REPROGRAMADO").length,
 };
 const tablaDespachosLogistica = reporteLogistica.tablas.find((tabla) => tabla.nombre === "Despachos");
 const tablaEstadosLogistica = reporteLogistica.tablas.find((tabla) => tabla.nombre === "Estados");
 const filasDespachosLogistica = tablaDespachosLogistica?.filas ?? [];
 const filasEstadosLogistica = tablaEstadosLogistica?.filas ?? [];
 const contarEstadoLogistica = (estado: string) => Number(filasEstadosLogistica.find((fila) => fila[0] === estado)?.[1] ?? 0);
 const entregasLogistica = Number(reporteLogistica.indicadores.find((item) => item.nombre === "Entregas confirmadas")?.valor ?? 0);
 const estadosRutaLogistica = [
  { etiqueta: "Pendiente", valor: contarEstadoLogistica("PENDIENTE") },
  { etiqueta: "Salida confirmada", valor: contarEstadoLogistica("SALIDA_CONFIRMADA") },
  { etiqueta: "En ruta", valor: contarEstadoLogistica("EN_RUTA") },
  { etiqueta: "Reprogramado", valor: contarEstadoLogistica("REPROGRAMADO") },
 ];
 const formatoFechaLogistica = (valor: unknown, hora = false) => valor instanceof Date
  ? new Intl.DateTimeFormat("es-PE", { dateStyle: "short", ...(hora ? { timeStyle: "short" as const } : {}), timeZone: "America/Lima" }).format(valor)
  : valor ? String(valor) : "—";
 const evolucion=meses.map(periodo=>{
  const ventasPeriodo=ventas.filter(v=>dentro(v.fecha,periodo.inicio,periodo.fin));
  const cobrosPeriodo=cobros.filter(p=>dentro(p.fecha,periodo.inicio,periodo.fin));
  const resumenGasto=resumirGastos(gastosReporte.filter(g=>dentro(g.fecha,periodo.inicio,periodo.fin)));
  return {label:periodo.label,ventas:{PEN:sumar(ventasPeriodo.filter(v=>v.moneda==="PEN").map(v=>Number(v.importeTotal))),USD:sumar(ventasPeriodo.filter(v=>v.moneda==="USD").map(v=>Number(v.importeTotal)))},cobros:{PEN:sumar(cobrosPeriodo.filter(p=>p.venta.moneda==="PEN").map(p=>Number(p.monto))),USD:sumar(cobrosPeriodo.filter(p=>p.venta.moneda==="USD").map(p=>Number(p.monto)))},gastosPEN:resumenGasto.PEN,gastosUSD:resumenGasto.USD};
 });
 const maximoGastoPEN=evolucion.reduce((max,t)=>Prisma.Decimal.max(max,t.gastosPEN.original,t.gastosPEN.efectivo),cero());
 const maximoGastoUSD=evolucion.reduce((max,t)=>Prisma.Decimal.max(max,t.gastosUSD.original,t.gastosUSD.efectivo),cero());
 const cobrosMetodos: Record<"PEN"|"USD",Map<string,number>>={PEN:new Map(),USD:new Map()};
 for(const p of cobrosMes) cobrosMetodos[p.venta.moneda].set(p.metodoPago,(cobrosMetodos[p.venta.moneda].get(p.metodoPago)??0)+Number(p.monto));
 const metodos={PEN:[...cobrosMetodos.PEN.entries()].sort((a,b)=>b[1]-a[1]),USD:[...cobrosMetodos.USD.entries()].sort((a,b)=>b[1]-a[1])};
 const clientes=new Map<number,{id:number,nombre:string,documento:string|null,ventasPEN:number,ventasUSD:number,PEN:number,USD:number}>();
 const productos=new Map<number,{id:number,codigo:string,nombre:string,unidades:number,ventas:number}>();
 for(const v of ventasMes){
  const actual=clientes.get(v.cliente.id)??{id:v.cliente.id,nombre:v.cliente.razonSocial,documento:v.cliente.documento,ventasPEN:0,ventasUSD:0,PEN:0,USD:0};actual[v.moneda]+=Number(v.importeTotal);if(v.moneda==="PEN")actual.ventasPEN++;else actual.ventasUSD++;clientes.set(v.cliente.id,actual);
  for(const d of v.detalles){const p=productos.get(d.producto.id)??{id:d.producto.id,codigo:d.producto.codigo,nombre:d.producto.nombre,unidades:0,ventas:0};p.unidades+=d.cantidad;p.ventas++;productos.set(d.producto.id,p);}
 }
 const mejoresClientes={PEN:[...clientes.values()].filter(c=>c.PEN>0).sort((a,b)=>b.PEN-a.PEN).slice(0,5),USD:[...clientes.values()].filter(c=>c.USD>0).sort((a,b)=>b.USD-a.USD).slice(0,5)};
 const mejoresProductos=[...productos.values()].sort((a,b)=>b.unidades-a.unidades||a.id-b.id).slice(0,5);
 const categoriasPorMoneda: Record<MonedaGasto, Map<string, { original: Prisma.Decimal; efectivo: Prisma.Decimal; netoPagado: Prisma.Decimal; saldo: Prisma.Decimal }>> = { PEN: new Map(), USD: new Map() };
 for (const gasto of gastosMes) {
  if (gasto.anuladoEn) continue;
  const calculo = calcularGastoReporte(gasto);
  const categorias = categoriasPorMoneda[gasto.moneda];
  const actual = categorias.get(gasto.categoriaNombreRegistrado) ?? { original: cero(), efectivo: cero(), netoPagado: cero(), saldo: cero() };
  actual.original = actual.original.add(gasto.monto);
  actual.efectivo = actual.efectivo.add(calculo.efectivo);
  actual.netoPagado = actual.netoPagado.add(calculo.netoPagado);
  actual.saldo = actual.saldo.add(calculo.saldo);
  categorias.set(gasto.categoriaNombreRegistrado, actual);
 }
 const principalesGastos = (moneda: MonedaGasto) => [...categoriasPorMoneda[moneda].entries()].sort((a,b)=>b[1].efectivo.comparedTo(a[1].efectivo)).slice(0,5);
 // Estimación comercial; NO equivale a costo histórico de los lotes despachados.
 // Se distribuye el importe neto de cada venta entre sus líneas proporcionalmente
 // a su valor de lista, evitando contar descuentos globales más de una vez.
 const rentabilidad = new Map<number, { id:number,codigo:string,nombre:string,unidades: number; ingresos: number; costo: number; faltanCostos: boolean }>();
 for (const v of ventasMesPEN) {
  const pesos = v.detalles.map(d => Math.max(0, d.cantidad * Number(d.precioUnitario) - Number(d.descuento)));
  const totalPesos = sumar(pesos);
  v.detalles.forEach((d, i) => {
   const dato = rentabilidad.get(d.producto.id) ?? { id:d.producto.id,codigo:d.producto.codigo,nombre:d.producto.nombre,unidades: 0, ingresos: 0, costo: 0, faltanCostos: false };
   dato.unidades += d.cantidad;
   dato.ingresos += totalPesos > 0 ? Number(v.importeTotal) * pesos[i] / totalPesos : 0;
   const costoUnit = Number(d.producto.precioCompra);
   if (costoUnit <= 0) dato.faltanCostos = true;
   else dato.costo += costoUnit * d.cantidad;
   rentabilidad.set(d.producto.id, dato);
  });
 }
 const rentables = [...rentabilidad.values()].sort((a,b)=>b.ingresos-a.ingresos).slice(0,10);
 const ingresosConCosto = [...rentabilidad.values()].filter(d=>!d.faltanCostos);
 const margenEstimado = sumar(ingresosConCosto.map(x=>x.ingresos-x.costo));
 const productosSinCosto = [...rentabilidad.values()].filter(x=>x.faltanCostos).length;
 const mesAnterior = evolucion[evolucion.length-2];
 const diferencia = (actual:number, anterior:number) => anterior > 0 ? ((actual - anterior) / anterior) * 100 : null;
 const comparativos = (["PEN","USD"] as const).flatMap(moneda=>[
  {nombre:`Ventas emitidas · ${moneda}`,moneda,actual:facturado[moneda],anterior:mesAnterior.ventas[moneda]},
  {nombre:`Cobros · ${moneda}`,moneda,actual:cobrado[moneda],anterior:mesAnterior.cobros[moneda]},
 ]);

 const recientes=[...ventasMes].sort((a,b)=>b.fecha.getTime()-a.fecha.getTime()).slice(0,10);
  return <main className="mx-auto max-w-7xl space-y-6 pb-12">
  <header className="flex flex-wrap items-end justify-between gap-4"><div><p className="text-sm text-slate-500">Gestión / Analítica</p><h1 className="mt-1 text-3xl font-bold text-[#123E70]">Reportes y BI</h1><p className="mt-1 text-slate-500">Indicadores operativos, tendencias y detalle de actividad de BORSUAS.</p></div>
   <form className="flex flex-wrap items-end gap-2 rounded-xl border border-slate-200 bg-white p-3" method="GET"><label className="text-xs font-semibold text-slate-600"><span className="mb-1 flex items-center gap-1"><CalendarDays className="h-3.5 w-3.5"/> Período del reporte</span><input type="month" name="mes" min="2020-01" max="2100-12" defaultValue={mes} className="block rounded-lg border border-slate-300 px-3 py-2 text-sm"/></label><button className="rounded-lg bg-[#123E70] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#087EBD]">Aplicar filtro</button></form>
   <div className="flex flex-wrap gap-2">
    <AccionesExportacion reporte="resumen" mes={mes}/>
    <Link href={`/dashboard/reportes/exportar?mes=${mes}&formato=csv`} className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-[#123E70] hover:bg-slate-50"><Download className="h-4 w-4"/> Descargar CSV</Link>
   </div>
  </header>
   <PestanasReportes
    resumen={<div className="space-y-5">
     <header className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-xl font-bold text-[#123E70]">Resumen ejecutivo · {mes}</h2><p className="mt-1 text-sm text-slate-500">Actividad del período seleccionado y situación actual del inventario y la logística.</p></div></header>
     <Seccion titulo="Indicadores comerciales y financieros" subtitulo="Ventas y gastos por fecha de registro; cobros por fecha efectiva. La cartera y los saldos de gastos representan su estado actual.">
      <div className="mb-3 flex flex-wrap justify-end gap-4"><AccesoReporte destino="ventas">Ver reporte de ventas</AccesoReporte><AccesoReporte destino="finanzas">Ver gastos y finanzas</AccesoReporte></div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
       <IndicadorResumen titulo="Ventas emitidas · PEN" valor={formatoMoneda("PEN",facturado.PEN)} detalle={`${entero(ventasMesPEN.length)} ventas no anuladas del período`}/>
       <IndicadorResumen titulo="Ventas emitidas · USD" valor={formatoMoneda("USD",facturado.USD)} detalle={`${entero(ventasMesUSD.length)} ventas no anuladas del período`}/>
       <IndicadorResumen titulo="Cobros registrados · PEN" valor={formatoMoneda("PEN",cobrado.PEN)} detalle={`${entero(cobrosMesPEN.length)} pagos por fecha efectiva`} color="green"/>
       <IndicadorResumen titulo="Cobros registrados · USD" valor={formatoMoneda("USD",cobrado.USD)} detalle={`${entero(cobrosMesUSD.length)} pagos por fecha efectiva`} color="green"/>
       <IndicadorResumen titulo="Cartera pendiente · PEN" valor={formatoMoneda("PEN",cartera.PEN.saldo)} detalle={`${entero(cartera.PEN.ventas)} ventas · ${entero(cartera.PEN.clientes)} clientes con saldo`} color="amber"/>
       <IndicadorResumen titulo="Cartera pendiente · USD" valor={formatoMoneda("USD",cartera.USD.saldo)} detalle={`${entero(cartera.USD.ventas)} ventas · ${entero(cartera.USD.clientes)} clientes con saldo`} color="amber"/>
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
       {(["PEN","USD"] as const).map((moneda) => <IndicadorResumen key={moneda} titulo={`Gasto efectivo · ${moneda}`} valor={dineroGasto(moneda,resumenGastosMes[moneda].efectivo)} detalle={`Saldo pendiente: ${dineroGasto(moneda,resumenGastosMes[moneda].saldo)} · ${estadosGastoPendiente[moneda].pendientes} pendientes y ${estadosGastoPendiente[moneda].parciales} parciales`} color="violet"/>)}
      </div>
      <p className="mt-3 text-xs text-slate-500">El gasto efectivo excluye anulados y descuenta devoluciones reales; las correcciones de error no cuentan como devoluciones.</p>
     </Seccion>

     <Seccion titulo="Compras del período" subtitulo="Órdenes, recepciones y desembolsos son métricas distintas. El resumen incluye todas las compras del período; los filtros propios de la pestaña Compras no alteran este panel ejecutivo.">
      <div className="mb-3 flex justify-end"><AccesoReporte destino="compras">Ver reporte de compras</AccesoReporte></div>
      <div className="grid gap-4 lg:grid-cols-2">{(["PEN","USD"] as const).map((moneda) => {
       const resumen = reporteComprasResumen.resumen[moneda];
       return <section key={moneda} className="rounded-xl border border-slate-200 p-4"><h3 className="mb-3 text-sm font-bold text-[#123E70]">{moneda}</h3><div className="grid grid-cols-2 gap-3"><IndicadorResumen titulo="Órdenes" valor={entero(resumen.ordenes)} detalle="Registradas"/><IndicadorResumen titulo="Importe ordenado" valor={formatoMoneda(moneda,Number(resumen.ordenado))} detalle="Obligación registrada"/><IndicadorResumen titulo="Mercadería recibida" valor={formatoMoneda(moneda,Number(resumen.recibido))} detalle="Valorizada por cantidades recibidas" color="green"/><IndicadorResumen titulo="Desembolsado" valor={formatoMoneda(moneda,Number(resumen.desembolsado))} detalle="Pagos reales registrados" color="violet"/></div></section>;
      })}</div>
      <div className="mt-4 grid gap-4 lg:grid-cols-2"><BarrasResumen titulo="Órdenes por estado" datos={reporteComprasResumen.porEstado.map((estado) => ({ etiqueta: estado.estado, valor: estado.cantidad }))} color="bg-sky-600"/><p className="self-center text-xs leading-5 text-slate-500">El gráfico utiliza los estados existentes en los registros de compras; no implica recepción completa ni pago.</p></div>
     </Seccion>

     <Seccion titulo="Inventario actual" subtitulo="Existencias respaldadas por lotes y aptitud calculada al momento de consultar; no representan el inventario histórico del período.">
      <div className="mb-3 flex justify-end"><AccesoReporte destino="inventario">Ver reporte de inventario</AccesoReporte></div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
       <IndicadorResumen titulo="Productos activos" valor={entero(reporteInventario.indicadores.productosActivos)} detalle="Productos únicos; no equivale a disponibilidad." color="violet"/>
       <IndicadorResumen titulo="Stock respaldado" valor={entero(reporteInventario.indicadores.unidadesRespaldadas)} detalle={`${entero(reporteInventario.indicadores.lotesRespaldados)} lotes respaldados; unidades físicas.`}/>
       <IndicadorResumen titulo="Disponible para nuevas ventas" valor={entero(reporteInventario.indicadores.unidadesDisponibles)} detalle="Stock apto menos asignaciones activas." color="green"/>
       <IndicadorResumen titulo="Productos bajo mínimo" valor={entero(reporteInventario.indicadores.productosBajoMinimo)} detalle="Activos con stock apto menor o igual al mínimo." color="amber"/>
       <IndicadorResumen titulo="Lotes vencidos" valor={entero(reporteInventario.indicadores.lotesVencidos)} detalle={`${entero(reporteInventario.indicadores.unidadesVencidas)} unidades restantes; no vendibles.`} color="amber"/>
       <IndicadorResumen titulo="Lotes próximos a vencer" valor={entero(reporteInventario.indicadores.lotesHasta30Dias+reporteInventario.indicadores.lotes31a60Dias)} detalle={`${entero(reporteInventario.indicadores.lotesHasta30Dias)} en 0–30 días · ${entero(reporteInventario.indicadores.lotes31a60Dias)} en 31–60 días`} color="amber"/>
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-2"><BarrasResumen titulo="Condiciones de productos" datos={reporteInventario.resumenEstados.map((estado) => ({ etiqueta: estado.estado.replaceAll("_"," "), valor: estado.productos }))} color="bg-emerald-600"/><p className="self-center text-xs leading-5 text-slate-500">Las condiciones pueden solaparse: un producto puede estar bajo mínimo y tener lotes próximos a vencer. Las cantidades no se suman como una sola categoría.</p></div>
     </Seccion>

     <Seccion titulo="Situación logística" subtitulo="Pendientes, salidas confirmadas, en ruta y reprogramados son despachos abiertos al momento de consultar; entregas se cuentan por fecha de confirmación en el período.">
      <div className="mb-3 flex justify-end"><AccesoReporte destino="logistica">Ver reporte logístico</AccesoReporte></div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
       <IndicadorResumen titulo="Pendientes" valor={entero(despachosAbiertos.PENDIENTE)} detalle="Salida física pendiente"/>
       <IndicadorResumen titulo="Salida confirmada" valor={entero(despachosAbiertos.SALIDA_CONFIRMADA)} detalle="Mercadería fuera; recorrido pendiente" color="amber"/>
       <IndicadorResumen titulo="En ruta" valor={entero(despachosAbiertos.EN_RUTA)} detalle="Despachos abiertos" color="blue"/>
       <IndicadorResumen titulo="Reprogramados" valor={entero(despachosAbiertos.REPROGRAMADO)} detalle="Despachos abiertos" color="amber"/>
       <IndicadorResumen titulo="Entregas del período" valor={entero(entregados)} detalle={`Confirmadas durante ${mes}`} color="green"/>
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-2"><BarrasResumen titulo="Despachos abiertos por estado" datos={[{ etiqueta: "Pendiente", valor: despachosAbiertos.PENDIENTE },{ etiqueta: "Salida confirmada", valor: despachosAbiertos.SALIDA_CONFIRMADA },{ etiqueta: "En ruta", valor: despachosAbiertos.EN_RUTA },{ etiqueta: "Reprogramado", valor: despachosAbiertos.REPROGRAMADO }]} color="bg-amber-500"/><p className="self-center text-xs leading-5 text-slate-500">La distribución representa carga abierta actual. Las entregas del período se presentan por separado y no se suman a este gráfico.</p></div>
     </Seccion>
     <p className="text-xs text-slate-500">Los límites del período corresponden al calendario de America/Lima. Ventas anuladas se excluyen. Ninguna cifra combina PEN con USD.</p>
    </div>}
    ventas={<>
     <AccionesExportacion reporte="ventas" mes={mes}/>
     <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
   <Tarjeta titulo="Ventas emitidas · PEN" valor={formatoMoneda("PEN", facturado.PEN)} subtitulo={`${entero(ventasMesPEN.length)} venta(s) emitidas en el mes`} icono={ShoppingCart}/>
   <Tarjeta titulo="Ventas emitidas · USD" valor={formatoMoneda("USD", facturado.USD)} subtitulo={`${entero(ventasMesUSD.length)} venta(s) emitidas en el mes`} icono={ShoppingCart}/>
   <Tarjeta titulo="Cobros registrados · PEN" valor={formatoMoneda("PEN", cobrado.PEN)} subtitulo={`${entero(cobrosMesPEN.length)} pago(s) por fecha efectiva`} icono={Wallet} tono="green"/>
   <Tarjeta titulo="Cobros registrados · USD" valor={formatoMoneda("USD", cobrado.USD)} subtitulo={`${entero(cobrosMesUSD.length)} pago(s) por fecha efectiva`} icono={Wallet} tono="green"/>
   <Tarjeta titulo="Cuentas por cobrar · PEN" valor={pen(cartera.PEN.saldo)} subtitulo={`${entero(cartera.PEN.ventas)} venta(s) con saldo; ${entero(cartera.PEN.clientes)} clientes`} icono={CreditCard} tono="amber"/>
   <Tarjeta titulo="Saldo pendiente de ventas del mes · PEN" valor={pen(saldoVentasMes)} subtitulo="Saldo actual de ventas emitidas en el período" icono={ArrowDownRight} tono="amber"/>
     </div>
  <Seccion titulo="Comparación con el mes anterior" subtitulo={`Período actual: ${mes}. Ventas y cobros comparados por separado para PEN y USD.`}>
   <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{comparativos.map(c => {const cambio=diferencia(c.actual,c.anterior);return <div key={c.nombre} className="rounded-xl border border-slate-200 bg-slate-50 p-4"><p className="text-sm font-semibold text-slate-600">{c.nombre}</p><p className="mt-2 text-xl font-bold text-[#123E70]">{formatoMoneda(c.moneda,c.actual)}</p><p className="mt-1 text-xs text-slate-500">Mes anterior: {formatoMoneda(c.moneda,c.anterior)}</p><div className="mt-2 flex items-center gap-1 text-xs font-semibold">{cambio===null?<span className="text-slate-500">Sin base para calcular variación</span>:<><span className={cambio>=0?"text-emerald-700":"text-rose-700"}>{cambio>=0?<TrendingUp className="inline h-4 w-4"/>:<TrendingDown className="inline h-4 w-4"/>} {cambio>=0?'+':''}{cambio.toFixed(1)} %</span></>}</div></div>})}</div>
  </Seccion>
   <Seccion titulo="Evolución de ventas y cobros" subtitulo="Ventas por fecha de emisión; cobros por fecha efectiva de pago. PEN y USD usan escalas independientes.">
    <div className="mb-4 flex flex-wrap gap-4 text-xs font-medium text-slate-600"><span><i className="mr-1.5 inline-block h-2.5 w-2.5 rounded-sm bg-[#123E70]"/>Ventas emitidas</span><span><i className="mr-1.5 inline-block h-2.5 w-2.5 rounded-sm bg-emerald-500"/>Cobros efectivos</span></div>
    <div className="grid gap-4 md:grid-cols-2">{(["PEN","USD"] as const).map(moneda=>{const maximo=Math.max(0,...evolucion.flatMap(t=>[t.ventas[moneda],t.cobros[moneda]]));return <section key={moneda} className="min-w-0 rounded-xl border border-slate-100 bg-slate-50/70 p-4" aria-label={`Evolución de ventas y cobros en ${moneda}`}><h3 className="mb-3 text-sm font-bold text-[#123E70]">{moneda}</h3>{maximo>0?<><div className="grid h-40 grid-cols-6 items-end gap-1 border-b border-slate-200 pb-2 sm:gap-2">{evolucion.map(t=><div key={t.label} className="flex h-full min-w-0 items-end justify-center gap-1" title={`${t.label}: ventas ${formatoMoneda(moneda,t.ventas[moneda])} · cobros ${formatoMoneda(moneda,t.cobros[moneda])}`}><div className="w-1/2 rounded-t-sm bg-[#123E70] transition-[height] duration-300" style={{height:`${Math.max(t.ventas[moneda]>0?2:0,100*t.ventas[moneda]/maximo)}%`}}/><div className="w-1/2 rounded-t-sm bg-emerald-500 transition-[height] duration-300" style={{height:`${Math.max(t.cobros[moneda]>0?2:0,100*t.cobros[moneda]/maximo)}%`}}/></div>)}</div><div className="mt-2 grid grid-cols-6 gap-1 text-center text-[9px] leading-tight text-slate-500 sm:text-[10px]">{evolucion.map(t=><span key={t.label} title={t.label} className="block min-w-0 truncate">{t.label}</span>)}</div></>:<p className="py-5 text-sm text-slate-500">Sin ventas ni cobros registrados en {moneda} para estos seis meses.</p>}</section>})}</div>
   </Seccion>
     <div className="grid gap-5 lg:grid-cols-2">
   <Seccion titulo="Clientes destacados" subtitulo="Top 5 por importe de ventas emitidas; ranking independiente por moneda."><div className="grid gap-5 md:grid-cols-2">{(["PEN","USD"] as const).map(moneda=><div key={moneda}><h3 className="mb-2 text-sm font-bold text-[#123E70]">{moneda}</h3>{mejoresClientes[moneda].length?mejoresClientes[moneda].map((cliente,i)=><div key={cliente.id} className="flex items-center gap-3 border-b border-slate-100 py-3 last:border-0"><span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-blue-50 text-xs font-bold text-[#123E70]">{i+1}</span><div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold text-slate-800">{cliente.nombre}</p><p className="truncate text-xs text-slate-500">{cliente.documento??`Cliente #${cliente.id}`} · {cliente[moneda==="PEN"?"ventasPEN":"ventasUSD"]} venta(s)</p></div><b className="shrink-0 text-sm text-[#123E70]">{formatoMoneda(moneda,cliente[moneda])}</b></div>):<p className="text-sm text-slate-500">Sin ventas en {moneda}.</p>}</div>)}</div></Seccion>
   <Seccion titulo="Productos más vendidos" subtitulo="Top 5 por unidades facturadas en ventas del mes, PEN y USD; no representa stock físico.">{mejoresProductos.length?mejoresProductos.map((producto,i)=><div key={producto.id} className="flex items-center gap-3 border-b border-slate-100 py-3 last:border-0"><span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-xs font-bold text-emerald-700">{i+1}</span><div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold text-slate-800">{producto.nombre}</p><p className="text-xs text-slate-500">{producto.codigo} · {producto.ventas} línea(s) de venta</p></div><b className="shrink-0 text-sm text-[#123E70]">{entero(producto.unidades)} uds.</b></div>):<p className="text-sm text-slate-500">Sin productos vendidos este mes.</p>}</Seccion>
     </div>
  <Seccion titulo="Rentabilidad estimada por producto" subtitulo="Ingreso neto distribuido por línea de venta menos costo de referencia actual (Producto.precioCompra). No representa costo histórico de lote ni utilidad contable.">
   <div className="mb-4 flex flex-wrap gap-3 rounded-xl bg-sky-50 p-4 text-sm text-[#123E70]"><span>Margen estimado de productos con costo completo: <b>{pen(margenEstimado)}</b></span><span>Productos sin costo de referencia: <b>{productosSinCosto}</b></span></div>
   <div className="overflow-x-auto"><table className="w-full min-w-[690px] text-left text-sm"><thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="p-3">Producto</th><th className="p-3">Código</th><th className="p-3 text-right">Unidades</th><th className="p-3 text-right">Ingreso asignado PEN</th><th className="p-3 text-right">Costo estimado PEN</th><th className="p-3 text-right">Margen estimado PEN</th></tr></thead><tbody>{rentables.map(d=><tr key={d.id} className="border-t border-slate-100"><td className="p-3 font-semibold text-slate-800">{d.nombre}</td><td className="p-3">{d.codigo}</td><td className="p-3 text-right">{d.unidades}</td><td className="p-3 text-right">{pen(d.ingresos)}</td><td className="p-3 text-right">{d.faltanCostos?'No disponible':pen(d.costo)}</td><td className="p-3 text-right font-semibold">{d.faltanCostos?'Sin cálculo':pen(d.ingresos-d.costo)}</td></tr>)}</tbody></table>{rentables.length===0&&<p className="p-4 text-sm text-slate-500">Sin ventas de productos en PEN para este período.</p>}</div><p className="mt-3 text-xs text-amber-800">El costo actual puede diferir del costo al vender. No incluye impuestos, fletes, salarios ni gastos indirectos. No usar como utilidad financiera cerrada.</p>
  </Seccion>
  <Seccion titulo="Detalle de ventas recientes" subtitulo="Últimas diez ventas emitidas en el período seleccionado; cada importe conserva su moneda."><div className="overflow-x-auto"><table className="w-full min-w-[760px] text-left text-sm"><thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="p-3">Venta</th><th className="p-3">Fecha</th><th className="p-3">Cliente</th><th className="p-3">Estado</th><th className="p-3">Moneda</th><th className="p-3 text-right">Total</th><th className="p-3 text-right">Saldo actual</th><th className="p-3"></th></tr></thead><tbody>{recientes.map(v=><tr key={v.id} className="border-t border-slate-100"><td className="p-3 font-semibold text-[#123E70]">VEN-{String(v.id).padStart(5,"0")}</td><td className="p-3">{fechaPE(v.fecha)}</td><td className="p-3">{v.cliente.razonSocial}</td><td className="p-3 text-xs">{v.estado.replaceAll("_"," ")}</td><td className="p-3">{v.moneda}</td><td className="p-3 text-right">{formatoMoneda(v.moneda,Number(v.importeTotal))}</td><td className="p-3 text-right">{formatoMoneda(v.moneda,Number(v.saldoPendiente))}</td><td className="p-3"><Link className="font-semibold text-[#087EBD] hover:underline" href={`/dashboard/ventas/${v.id}`}>Ver</Link></td></tr>)}</tbody></table>{!recientes.length&&<p className="p-4 text-sm text-slate-500">No hay ventas para el mes seleccionado.</p>}</div></Seccion>
  <div className="flex flex-wrap items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"><FileSpreadsheet className="mt-0.5 h-5 w-5 shrink-0"/><p><strong>Alcance del reporte:</strong> ventas emitidas, cobros y comparativos muestran PEN y USD por separado; rentabilidad estimada permanece en PEN, con base en ventas PEN y precioCompra actual. Los gastos se separan por moneda. El período de gastos usa la fecha del gasto; pagos y reversiones reflejan su estado acumulado actual. Los anulados se excluyen de los importes activos y se informan aparte. No es utilidad neta ni caja conciliada.</p></div>
    </>}
    compras={<ReporteComprasClient datosIniciales={reporteCompras} proveedores={proveedoresReporte} productos={productosReporte}/>}
    inventario={<ReporteInventarioClient datosIniciales={reporteInventario} mes={mes}/>}
    finanzas={<>
   <AccionesExportacion reporte="finanzas" mes={mes}/>
   <div className="lg:col-span-2"><Seccion titulo="Cobranza del período" subtitulo="Los cobros pueden corresponder a ventas de meses anteriores.">
    <div className="space-y-5">{(["PEN","USD"] as const).map(moneda=>{const pagos=moneda==="PEN"?cobrosMesPEN:cobrosMesUSD;return <div key={moneda} className="border-b border-slate-100 pb-4 last:border-0"><div className="flex items-baseline justify-between gap-2"><span className="text-2xl font-bold text-[#123E70]">{formatoMoneda(moneda,cobrado[moneda])}</span><span className="text-sm text-slate-500">{entero(pagos.length)} pagos · {moneda}</span></div><div className="mt-3 h-3 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-emerald-500" style={{width:`${progreso[moneda]}%`}}/></div><p className="mt-2 text-xs text-slate-500">Cobros / ventas emitidas · {moneda}: {progreso[moneda].toFixed(0)}% (comparación indicativa, no tasa de recuperación de esa cohorte).</p><h3 className="mt-4 mb-2 text-sm font-bold text-[#123E70]">Cobros por medio de pago · {moneda}</h3>{metodos[moneda].length?metodos[moneda].map(([nombre,valor])=><div key={nombre} className="mb-3"><div className="mb-1 flex justify-between gap-2 text-xs"><span>{nombre.replaceAll("_"," ")}</span><b>{formatoMoneda(moneda,valor)}</b></div><div className="h-2 rounded-full bg-slate-100"><div className="h-2 rounded-full bg-sky-500" style={{width:`${pct(valor,cobrado[moneda])}%`}}/></div></div>):<p className="text-sm text-slate-500">No hay cobros en {moneda} este período.</p>}</div>})}</div>
   </Seccion></div>
  <div className="grid gap-5 lg:grid-cols-2">
   <Seccion titulo="Evolución del gasto efectivo · PEN" subtitulo="Obligaciones originales y gasto efectivo por fecha del gasto. Las devoluciones sí reducen el gasto efectivo.">
    <div className="mb-4 flex gap-4 text-xs font-medium text-slate-600"><span>Original</span><span>Gasto efectivo</span></div>
    <div className="grid h-48 grid-cols-6 items-end gap-2 border-b border-slate-200 pb-2">{evolucion.map(t=><div key={t.label} className="flex h-full items-end justify-center gap-1" title={`${t.label}: original ${dineroGasto("PEN",t.gastosPEN.original)} · efectivo ${dineroGasto("PEN",t.gastosPEN.efectivo)}`}><div className="w-1/2 rounded-t-sm bg-violet-300" style={{height:`${alturaDecimal(t.gastosPEN.original,maximoGastoPEN)}%`}}/><div className="w-1/2 rounded-t-sm bg-violet-700" style={{height:`${alturaDecimal(t.gastosPEN.efectivo,maximoGastoPEN)}%`}}/></div>)}</div>
    <div className="mt-2 grid grid-cols-6 gap-2 text-center text-[10px] text-slate-500">{evolucion.map(t=><span key={t.label}>{t.label}</span>)}</div>
   </Seccion>
   <Seccion titulo="Evolución del gasto efectivo · USD" subtitulo="Valores en USD separados de PEN; sin conversión de moneda.">
    <div className="mb-4 flex gap-4 text-xs font-medium text-slate-600"><span>Original</span><span>Gasto efectivo</span></div>
    <div className="grid h-48 grid-cols-6 items-end gap-2 border-b border-slate-200 pb-2">{evolucion.map(t=><div key={t.label} className="flex h-full items-end justify-center gap-1" title={`${t.label}: original ${dineroGasto("USD",t.gastosUSD.original)} · efectivo ${dineroGasto("USD",t.gastosUSD.efectivo)}`}><div className="w-1/2 rounded-t-sm bg-sky-300" style={{height:`${alturaDecimal(t.gastosUSD.original,maximoGastoUSD)}%`}}/><div className="w-1/2 rounded-t-sm bg-sky-700" style={{height:`${alturaDecimal(t.gastosUSD.efectivo,maximoGastoUSD)}%`}}/></div>)}</div>
    <div className="mt-2 grid grid-cols-6 gap-2 text-center text-[10px] text-slate-500">{evolucion.map(t=><span key={t.label}>{t.label}</span>)}</div>
   </Seccion>
  </div>
   <Seccion titulo="Gastos por categoría" subtitulo="Obligaciones activas de este período; importe original y estado financiero calculado con pagos y reversiones.">
    <div className="space-y-5">{(["PEN", "USD"] as const).map(moneda => {
     const categorias = principalesGastos(moneda);
     return <div key={moneda} className="overflow-x-auto">
      <h3 className="mb-2 text-sm font-bold text-[#123E70]">{moneda}</h3>
      {categorias.length ? <table className="w-full min-w-[620px] text-left text-xs"><thead className="bg-slate-50 text-slate-500"><tr><th className="p-2">Categoría</th><th className="p-2 text-right">Original</th><th className="p-2 text-right">Efectivo</th><th className="p-2 text-right">Neto pagado</th><th className="p-2 text-right">Saldo</th></tr></thead><tbody>{categorias.map(([nombre, valores]) => <tr key={nombre} className="border-t border-slate-100"><td className="max-w-40 truncate p-2">{nombre}</td><td className="p-2 text-right">{dineroGasto(moneda, valores.original)}</td><td className="p-2 text-right">{dineroGasto(moneda, valores.efectivo)}</td><td className="p-2 text-right">{dineroGasto(moneda, valores.netoPagado)}</td><td className="p-2 text-right">{dineroGasto(moneda, valores.saldo)}</td></tr>)}</tbody></table> : <p className="text-sm text-slate-500">Sin gastos activos en esta moneda.</p>}
     </div>;
    })}</div>
    <Link className="mt-4 inline-flex items-center gap-2 rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-[#123E70] hover:bg-slate-50" href="/dashboard/gastos"><ReceiptText className="h-4 w-4"/> Ver gastos</Link>
   </Seccion>
     <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
      Gastos anulados se excluyen de los importes activos. El saldo por categoria se calcula con los pagos y reversiones registrados; una correccion de error no representa una devolucion de dinero.
     </div>
     <Seccion titulo="Resumen de gastos anulados" subtitulo="Importes originales y cantidad de gastos anulados por moneda durante el período.">
      <div className="grid gap-3 sm:grid-cols-2">
       {(["PEN", "USD"] as const).map((moneda) => <article key={moneda} className="rounded-xl border border-slate-200 bg-slate-50 p-4"><p className="text-xs font-semibold text-slate-500">{moneda}</p><p className="mt-2 text-xl font-bold text-[#123E70]">{dineroGasto(moneda, resumenGastosMes[moneda].anuladosOriginal)}</p><p className="mt-1 text-xs text-slate-500">{entero(resumenGastosMes[moneda].anuladosCantidad)} gasto(s) anulado(s)</p></article>)}
      </div>
     </Seccion>
    </>}
    logistica={<>
     <AccionesExportacion reporte="logistica" mes={mes}/>
     <div className="grid gap-4 sm:grid-cols-2">
       <Tarjeta titulo="Entregas confirmadas" valor={entero(entregasLogistica)} subtitulo="Confirmadas durante el mes seleccionado" icono={PackageCheck} tono="green"/>
       <Tarjeta titulo="Despachos activos" valor={entero(estadosRutaLogistica.reduce((total, estado) => total + estado.valor, 0))} subtitulo="Pendientes, con salida confirmada, en ruta o reprogramados en el período" icono={Truck}/>
     </div>
       <Seccion titulo="Estado de despachos" subtitulo="Estados de rutas y entregas confirmadas según el período seleccionado.">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
         {[
          ["Pendientes", contarEstadoLogistica("PENDIENTE"), "bg-slate-50"],
          ["Salida confirmada", contarEstadoLogistica("SALIDA_CONFIRMADA"), "bg-amber-50"],
          ["En ruta", contarEstadoLogistica("EN_RUTA"), "bg-sky-50"],
          ["Reprogramados", contarEstadoLogistica("REPROGRAMADO"), "bg-orange-50"],
          ["Entregados del período", entregasLogistica, "bg-emerald-50"],
         ].map(([name, value, bg]) => <div key={String(name)} className={`rounded-xl p-4 ${bg}`}><p className="text-xs text-slate-600">{name}</p><p className="mt-1 text-2xl font-bold text-[#123E70]">{entero(Number(value))}</p></div>)}
        </div>
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
         <BarrasResumen titulo="Despachos por estado de ruta" datos={reporteLogistica.graficos?.[0]?.items ?? estadosRutaLogistica} color="bg-amber-500"/>
         <div className="flex flex-col justify-center"><Link className="inline-flex w-fit items-center gap-2 rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-[#123E70] hover:bg-slate-50" href="/dashboard/logistica/panel"><Truck className="h-4 w-4"/> Ver panel logístico</Link></div>
        </div>
       </Seccion>
       <Seccion titulo="Despachos y ventas asociadas" subtitulo="Órdenes logísticas vinculadas a rutas o entregas del período. El importe es el total de la venta asociada, no un cobro.">
        <div className="overflow-x-auto"><table className="w-full min-w-[850px] text-left text-sm"><thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr>{["Despacho", "Ruta", "Fecha de ruta", "Estado", "Cliente", "Venta", "Moneda", "Importe"].map((label) => <th key={label} className="p-3">{label}</th>)}</tr></thead><tbody>
         {filasDespachosLogistica.map((fila, index) => <tr key={`${String(fila[0])}-${index}`} className="border-t border-slate-100"><td className="p-3 font-semibold text-[#123E70]">DES-{String(fila[0]).padStart(5, "0")}</td><td className="p-3">{fila[1] === "Sin ruta" ? "Sin ruta" : `RUT-${String(fila[1]).padStart(5, "0")}`}</td><td className="p-3">{formatoFechaLogistica(fila[2])}</td><td className="p-3">{String(fila[4]).replaceAll("_", " ")}</td><td className="p-3">{String(fila[5])}</td><td className="p-3">VEN-{String(fila[7]).padStart(5, "0")}</td><td className="p-3">{String(fila[8])}</td><td className="p-3">{formatoMoneda(fila[8] === "USD" ? "USD" : "PEN", Number(fila[9]))}</td></tr>)}
        </tbody></table>{filasDespachosLogistica.length === 0 && <p className="p-4 text-sm text-slate-500">No hay despachos vinculados al período seleccionado.</p>}</div>
       </Seccion>
       <Seccion titulo="Asignación y marcas de tiempo" subtitulo="Conductores, vehículos y registros de salida y entrega asociados a cada despacho.">
        <div className="overflow-x-auto"><table className="w-full min-w-[780px] text-left text-sm"><thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr>{["Despacho", "Fecha de creación", "Conductor", "Vehículo", "Salida de inventario", "Entregado"].map((label) => <th key={label} className="p-3">{label}</th>)}</tr></thead><tbody>
         {filasDespachosLogistica.map((fila, index) => <tr key={`${String(fila[0])}-asignacion-${index}`} className="border-t border-slate-100"><td className="p-3 font-semibold text-[#123E70]">DES-{String(fila[0]).padStart(5, "0")}</td><td className="p-3">{formatoFechaLogistica(fila[3], true)}</td><td className="p-3">{String(fila[10])}</td><td className="p-3">{String(fila[11])}</td><td className="p-3">{formatoFechaLogistica(fila[12], true)}</td><td className="p-3">{formatoFechaLogistica(fila[13], true)}</td></tr>)}
        </tbody></table>{filasDespachosLogistica.length === 0 && <p className="p-4 text-sm text-slate-500">No hay asignaciones ni marcas de tiempo para mostrar.</p>}</div>
       </Seccion>
       <Seccion titulo="Resumen de despachos por estado" subtitulo="Los despachos reprogramados se clasifican según su estado actual dentro del período de ruta.">
        <div className="overflow-x-auto"><table className="w-full max-w-xl text-left text-sm"><thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="p-3">Estado</th><th className="p-3 text-right">Cantidad</th></tr></thead><tbody>{filasEstadosLogistica.map((fila, index) => <tr key={`${String(fila[0])}-${index}`} className="border-t border-slate-100"><td className="p-3">{String(fila[0]).replaceAll("_", " ")}</td><td className="p-3 text-right font-semibold">{entero(Number(fila[1]))}</td></tr>)}</tbody></table>{filasEstadosLogistica.length === 0 && <p className="p-4 text-sm text-slate-500">No hay estados de despacho en este período.</p>}</div>
       </Seccion>
    </>}
   />
  </main>;
}
