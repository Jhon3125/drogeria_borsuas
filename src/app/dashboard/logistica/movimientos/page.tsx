import Link from "next/link";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { exigirRol } from "@/lib/guard";

type Params = { desde?: string | string[]; hasta?: string | string[]; producto?: string | string[]; lote?: string | string[]; despacho?: string | string[]; tipo?: string | string[]; pagina?: string | string[] };
type Props = { searchParams?: Promise<Params> };
const TAMANO_PAGINA = 50;

function parametro(valor: string | string[] | undefined) {
  return Array.isArray(valor) ? valor[0] : valor;
}

function limiteFecha(valor: string | undefined, fin = false): Date | null {
  if (!valor || !/^\d{4}-\d{2}-\d{2}$/.test(valor)) return null;
  const mediodia = new Date(`${valor}T12:00:00.000Z`);
  if (Number.isNaN(mediodia.getTime()) || mediodia.toISOString().slice(0, 10) !== valor) return null;
  const [anio, mes, dia] = valor.split("-").map(Number);
  return fin ? new Date(Date.UTC(anio, mes - 1, dia + 1, 5)) : new Date(Date.UTC(anio, mes - 1, dia, 5));
}

function hrefPagina(pagina: number, filtros: Record<string, string>) {
  const params = new URLSearchParams();
  for (const [clave, valor] of Object.entries(filtros)) if (valor) params.set(clave, valor);
  params.set("pagina", String(pagina));
  return `/dashboard/logistica/movimientos?${params.toString()}`;
}

export default async function MovimientosLogisticos({ searchParams }: Props) {
  await exigirRol(["SUPER_ADMIN", "ADMIN", "ALMACEN"]);
  const params = searchParams ? await searchParams : {};
  const desde = parametro(params.desde)?.trim() ?? "";
  const hasta = parametro(params.hasta)?.trim() ?? "";
  const producto = parametro(params.producto)?.trim().slice(0, 100) ?? "";
  const lote = parametro(params.lote)?.trim().slice(0, 100) ?? "";
  const despachoTexto = parametro(params.despacho)?.trim() ?? "";
  const despachoId = /^\d{1,10}$/.test(despachoTexto) ? Number(despachoTexto) : null;
  const tipo = parametro(params.tipo);
  const filtros = { desde, hasta, producto, lote, despacho: despachoTexto, tipo: tipo === "SALIDA_VENTA" || tipo === "ENTRADA_DEVOLUCION" ? tipo : "" };

  const condiciones: Prisma.MovimientoInventarioWhereInput[] = [
    { OR: [
      { tipo: "SALIDA_VENTA", motivo: { startsWith: "Salida despacho #" } },
      { tipo: "ENTRADA_DEVOLUCION", motivo: { startsWith: "Devolución despacho #" } },
    ] },
  ];
  if (filtros.tipo === "SALIDA_VENTA") condiciones.push({ tipo: "SALIDA_VENTA" });
  else if (filtros.tipo === "ENTRADA_DEVOLUCION") condiciones.push({ tipo: "ENTRADA_DEVOLUCION" });
  const inicio = limiteFecha(desde);
  const fin = limiteFecha(hasta, true);
  if (inicio || fin) condiciones.push({ fecha: { ...(inicio ? { gte: inicio } : {}), ...(fin ? { lt: fin } : {}) } });
  if (producto) condiciones.push({ producto: { is: { OR: [
    { nombre: { contains: producto, mode: "insensitive" } },
    { codigo: { contains: producto, mode: "insensitive" } },
  ] } } });
  if (lote) condiciones.push({ lote: { is: { numeroLote: { contains: lote, mode: "insensitive" } } } });
  if (despachoId) condiciones.push({ motivo: { contains: `despacho #${despachoId},`, mode: "insensitive" } });

  const where: Prisma.MovimientoInventarioWhereInput = { AND: condiciones };
  const total = await prisma.movimientoInventario.count({ where });
  const paginas = Math.max(1, Math.ceil(total / TAMANO_PAGINA));
  const pagina = Math.min(paginas, Math.max(1, Number(parametro(params.pagina)) || 1));
  const movimientos = await prisma.movimientoInventario.findMany({
    where,
    orderBy: [{ fecha: "desc" }, { id: "desc" }],
    skip: (pagina - 1) * TAMANO_PAGINA,
    take: TAMANO_PAGINA,
    include: { lote: { select: { numeroLote: true } }, producto: { select: { nombre: true, codigo: true } }, usuario: { select: { nombre: true } } },
  });

  return <main className="mx-auto max-w-6xl space-y-6 pb-10">
    <header><p className="text-sm text-slate-500">Logística / Trazabilidad</p><h1 className="text-3xl font-bold text-[#123E70]">Movimientos por lote</h1><p className="text-sm text-slate-500">Salidas de mercadería y devoluciones físicas asociadas a despachos.</p></header>
    <Link className="inline-block rounded-lg border bg-white px-4 py-2 text-sm" href="/dashboard/logistica/panel">Volver al panel</Link>
    <form method="GET" className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-6">
      <label className="text-xs font-semibold text-slate-600">Desde<input type="date" name="desde" defaultValue={desde} className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm" /></label>
      <label className="text-xs font-semibold text-slate-600">Hasta<input type="date" name="hasta" defaultValue={hasta} className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm" /></label>
      <label className="text-xs font-semibold text-slate-600">Producto o código<input name="producto" defaultValue={producto} maxLength={100} className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm" /></label>
      <label className="text-xs font-semibold text-slate-600">Lote<input name="lote" defaultValue={lote} maxLength={100} className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm" /></label>
      <label className="text-xs font-semibold text-slate-600">Despacho #<input name="despacho" inputMode="numeric" pattern="[0-9]*" defaultValue={despachoTexto} className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm" /></label>
      <label className="text-xs font-semibold text-slate-600">Tipo de movimiento<select name="tipo" defaultValue={filtros.tipo} className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"><option value="">Todos</option><option value="SALIDA_VENTA">Salida</option><option value="ENTRADA_DEVOLUCION">Devolución</option></select></label>
      <div className="flex flex-wrap items-center gap-2 sm:col-span-2 lg:col-span-6"><button className="rounded-lg bg-[#123E70] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#0b315c]">Filtrar movimientos</button><Link className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50" href="/dashboard/logistica/movimientos">Limpiar</Link><span className="text-sm text-slate-500">{total} movimiento(s)</span></div>
    </form>
    <div className="overflow-x-auto rounded-xl border bg-white"><table className="w-full min-w-[820px] text-left text-sm"><thead className="bg-slate-50 text-slate-600"><tr>{["Fecha", "Movimiento", "Producto", "Lote", "Unidades", "Responsable", "Despacho"].map(x => <th className="px-3 py-3" key={x}>{x}</th>)}</tr></thead><tbody>{movimientos.map(m => { const numero = m.motivo?.match(/despacho #(\d+)/i)?.[1];return <tr key={m.id} className="border-t"><td className="px-3 py-3">{m.fecha.toLocaleString("es-PE", { timeZone: "America/Lima" })}</td><td className="px-3 py-3">{m.tipo === "SALIDA_VENTA" ? "Salida" : "Devolución"}</td><td className="px-3 py-3">{m.producto.nombre}<span className="block text-xs text-slate-500">{m.producto.codigo}</span></td><td className="px-3 py-3">{m.lote?.numeroLote ?? "—"}</td><td className="px-3 py-3 font-semibold">{m.tipo === "SALIDA_VENTA" ? "−" : "+"}{m.cantidad}</td><td className="px-3 py-3">{m.usuario?.nombre ?? "—"}</td><td className="px-3 py-3">{numero ? <Link className="font-semibold text-[#123E70] underline" href={`/dashboard/logistica/despachos/${numero}`}>#{numero}</Link> : "—"}</td></tr>;})}</tbody></table>{!movimientos.length && <p className="p-6 text-sm text-slate-500">No hay movimientos para los filtros seleccionados.</p>}</div>
    <nav aria-label="Paginación de movimientos" className="flex items-center justify-between gap-3"><span className="text-sm text-slate-500">Página {pagina} de {paginas}</span><div className="flex gap-2"><Link aria-disabled={pagina <= 1} className={`rounded-lg border px-3 py-2 text-sm ${pagina <= 1 ? "pointer-events-none opacity-50" : "hover:bg-white"}`} href={hrefPagina(pagina - 1, filtros)}>Anterior</Link><Link aria-disabled={pagina >= paginas} className={`rounded-lg border px-3 py-2 text-sm ${pagina >= paginas ? "pointer-events-none opacity-50" : "hover:bg-white"}`} href={hrefPagina(pagina + 1, filtros)}>Siguiente</Link></div></nav>
  </main>;
}
