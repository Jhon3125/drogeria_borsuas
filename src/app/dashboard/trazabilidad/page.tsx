import Link from "next/link";
import { Prisma } from "@/generated/prisma/client";
import type { AccionHistorialOrdenPago, TipoOperacionHistorialGasto } from "@/generated/prisma/enums";
import { prisma } from "@/lib/prisma";
import { exigirRol } from "@/lib/guard";

export const dynamic = "force-dynamic";
const PAGE_SIZE = 30;
const MODULOS = ["INVENTARIO", "LOTES", "LOGISTICA", "VENTAS", "GASTOS", "ORDENES_PAGO"] as const;
type Modulo = (typeof MODULOS)[number];
type Evento = {
  key: string; fecha: Date; modulo: Modulo; tipo: string; titulo: string; descripcion: string;
  usuarioId: number | null; usuario: string; referencia: string; href?: string;
  importancia: "INFO" | "ADVERTENCIA" | "CRITICA"; detalle: string[];
};
type Params = { q?: string; modulo?: string; tipo?: string; usuario?: string; importancia?: string; desde?: string; hasta?: string; pagina?: string };

function prioridad(tipo: string): Evento["importancia"] {
  if (/ANULACION|REVERSION|CORRECCION|AJUSTE_NEGATIVO|CANCELADO|BLOQUEADO|PERDIDA/.test(tipo)) return "CRITICA";
  if (/REPROGRAMADO|RECHAZO|CUARENTENA|RETEN/.test(tipo)) return "ADVERTENCIA";
  return "INFO";
}
function fechaCorta(fecha: Date) {
  return new Intl.DateTimeFormat("es-PE", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Lima" }).format(fecha);
}
function fechaFiltro(valor?: string) {
  if (!valor || !/^\d{4}-\d{2}-\d{2}$/.test(valor)) return undefined;
  const fecha = new Date(`${valor}T00:00:00-05:00`);
  return Number.isNaN(fecha.getTime()) || fecha.toISOString().slice(0, 10) !== valor ? undefined : fecha;
}
function hrefConFiltros(params: Params, pagina: number) {
  const query = new URLSearchParams();
  for (const key of ["q", "modulo", "tipo", "usuario", "importancia", "desde", "hasta"] as const) {
    if (params[key]) query.set(key, params[key]!);
  }
  query.set("pagina", String(pagina));
  return `/dashboard/trazabilidad?${query.toString()}`;
}
function texto(valor: string | null | undefined) { return valor?.trim() || "Sin descripción adicional."; }

export default async function TrazabilidadPage({ searchParams }: { searchParams: Promise<Params> }) {
  await exigirRol(["SUPER_ADMIN", "ADMIN"]);
  const params = await searchParams;
  const q = params.q?.trim().slice(0, 120) ?? "";
  const modulo = MODULOS.includes(params.modulo as Modulo) ? params.modulo as Modulo : "";
  const desde = fechaFiltro(params.desde);
  const hastaDia = fechaFiltro(params.hasta);
  const hasta = hastaDia ? new Date(hastaDia.getTime() + 24 * 60 * 60 * 1000) : undefined;
  const pagina = Math.max(1, Math.min(500, Number.parseInt(params.pagina ?? "1", 10) || 1));
  const fechaWhere = { ...(desde ? { gte: desde } : {}), ...(hasta ? { lt: hasta } : {}) };
  const userId = /^\d+$/.test(params.usuario ?? "") ? Number(params.usuario) : undefined;
  const coincideTexto = (campos: Record<string, unknown>[]) => q ? { OR: campos } : {};

  const incluir = (fuente: Modulo, tipos: string[]) => (!modulo || modulo === fuente) && (!params.tipo || tipos.includes(params.tipo));
  const tipos = [
    "MOVIMIENTO_INVENTARIO", "CALIDAD_LOTE", "RETENCION_LOTE", "LIBERACION_RETENCION_LOTE", "ESTADO_DESPACHO", "COBRO_VENTA", "GASTO_CREACION", "GASTO_EDICION", "GASTO_PAGO_REGISTRADO", "GASTO_REVERSION_REGISTRADA", "GASTO_ANULACION", "GASTO_IMPORTACION_LEGADA", "ORDEN_CREACION", "ORDEN_APROBACION", "ORDEN_RECHAZO", "ORDEN_DESEMBOLSO", "ETAPA_OPORTUNIDAD",
  ];
  const filtroTipoValido = !params.tipo || tipos.includes(params.tipo);
  const sourceFilters = {
    inventario: incluir("INVENTARIO", ["MOVIMIENTO_INVENTARIO"]), calidad: incluir("LOTES", ["CALIDAD_LOTE"]),
    retencion: incluir("LOTES", ["RETENCION_LOTE"]), liberacion: incluir("LOTES", ["LIBERACION_RETENCION_LOTE"]),
    despacho: incluir("LOGISTICA", ["ESTADO_DESPACHO"]), cobro: incluir("VENTAS", ["COBRO_VENTA"]),
    gasto: incluir("GASTOS", tipos.filter(t => t.startsWith("GASTO_"))),
    orden: incluir("ORDENES_PAGO", tipos.filter(t => t.startsWith("ORDEN_"))),
    oportunidad: incluir("VENTAS", ["ETAPA_OPORTUNIDAD"]),
  };
  const noIncluir = Promise.resolve([] as never[]);
  const [movimientos, calidades, retenciones, liberaciones, despachos, cobros, gastos, ordenes, oportunidades, usuarios] = await Promise.all([
    sourceFilters.inventario && filtroTipoValido ? prisma.movimientoInventario.findMany({ where: { fecha: fechaWhere, ...(userId ? { usuarioId: userId } : {}), ...coincideTexto([{ motivo: { contains: q, mode: "insensitive" } }, { producto: { nombre: { contains: q, mode: "insensitive" } } }, { lote: { is: { numeroLote: { contains: q, mode: "insensitive" } } } }]) }, orderBy: [{ fecha: "desc" }, { id: "desc" }], include: { producto: { select: { nombre: true } }, lote: { select: { numeroLote: true } }, usuario: { select: { nombre: true } } } }) : noIncluir,
    sourceFilters.calidad && filtroTipoValido ? prisma.historialCalidadLote.findMany({ where: { fecha: fechaWhere, ...(userId ? { usuarioId: userId } : {}), ...coincideTexto([{ motivo: { contains: q, mode: "insensitive" } }, { lote: { numeroLote: { contains: q, mode: "insensitive" } } }, { lote: { producto: { nombre: { contains: q, mode: "insensitive" } } } }]) }, orderBy: [{ fecha: "desc" }, { id: "desc" }], include: { lote: { include: { producto: { select: { nombre: true } } } }, usuario: { select: { nombre: true } } } }) : noIncluir,
    sourceFilters.retencion && filtroTipoValido ? prisma.retencionLote.findMany({ where: { fechaRegistro: fechaWhere, ...(userId ? { registradoPorId: userId } : {}), ...coincideTexto([{ motivo: { contains: q, mode: "insensitive" } }, { lote: { numeroLote: { contains: q, mode: "insensitive" } } }, { loteId: Number.isFinite(Number(q)) ? Number(q) : -1 }]) }, orderBy: [{ fechaRegistro: "desc" }, { id: "desc" }], include: { lote: { include: { producto: { select: { nombre: true } } } }, registradoPor: { select: { nombre: true } } } }) : noIncluir,
    sourceFilters.liberacion && filtroTipoValido ? prisma.retencionLote.findMany({ where: { fechaLiberacion: { not: null, ...fechaWhere }, ...(userId ? { liberadoPorId: userId } : {}), ...coincideTexto([{ motivoLiberacion: { contains: q, mode: "insensitive" } }, { lote: { numeroLote: { contains: q, mode: "insensitive" } } }, { loteId: Number.isFinite(Number(q)) ? Number(q) : -1 }]) }, orderBy: [{ fechaLiberacion: "desc" }, { id: "desc" }], include: { lote: { include: { producto: { select: { nombre: true } } } }, liberadoPor: { select: { nombre: true } } } }) : noIncluir,
    sourceFilters.despacho && filtroTipoValido ? prisma.historialDespacho.findMany({ where: { fecha: fechaWhere, ...(userId ? { usuarioId: userId } : {}), ...coincideTexto([{ observacion: { contains: q, mode: "insensitive" } }, { despachoId: Number.isFinite(Number(q)) ? Number(q) : -1 }]) }, orderBy: [{ fecha: "desc" }, { id: "desc" }], include: { usuario: { select: { nombre: true } }, despacho: { select: { ventaId: true } } } }) : noIncluir,
    sourceFilters.cobro && filtroTipoValido ? prisma.pago.findMany({ where: { fecha: fechaWhere, ...(userId ? { registradoPorId: userId } : {}), ...coincideTexto([{ referencia: { contains: q, mode: "insensitive" } }, { ventaId: Number.isFinite(Number(q)) ? Number(q) : -1 }]) }, orderBy: [{ fecha: "desc" }, { id: "desc" }], include: { registradoPor: { select: { nombre: true } } } }) : noIncluir,
    sourceFilters.gasto && filtroTipoValido ? prisma.historialGasto.findMany({ where: { fecha: fechaWhere, ...(userId ? { usuarioId: userId } : {}), ...(params.tipo ? { tipo: params.tipo.replace("GASTO_", "") as TipoOperacionHistorialGasto } : {}), ...coincideTexto([{ descripcion: { contains: q, mode: "insensitive" } }, { motivo: { contains: q, mode: "insensitive" } }, { gastoId: Number.isFinite(Number(q)) ? Number(q) : -1 }]) }, orderBy: [{ fecha: "desc" }, { id: "desc" }], include: { usuario: { select: { nombre: true } } } }) : noIncluir,
    sourceFilters.orden && filtroTipoValido ? prisma.historialOrdenPago.findMany({ where: { fecha: fechaWhere, ...(userId ? { usuarioId: userId } : {}), ...(params.tipo ? { accion: params.tipo.replace("ORDEN_", "") as AccionHistorialOrdenPago } : {}), ...coincideTexto([{ descripcion: { contains: q, mode: "insensitive" } }, { ordenPagoId: Number.isFinite(Number(q)) ? Number(q) : -1 }]) }, orderBy: [{ fecha: "desc" }, { id: "desc" }], include: { usuario: { select: { nombre: true } } } }) : noIncluir,
    sourceFilters.oportunidad && filtroTipoValido ? prisma.historialOportunidad.findMany({ where: { fechaCambio: fechaWhere, ...(userId ? { usuarioId: userId } : {}), ...coincideTexto([{ comentario: { contains: q, mode: "insensitive" } }, { oportunidad: { titulo: { contains: q, mode: "insensitive" } } }, { oportunidadId: Number.isFinite(Number(q)) ? Number(q) : -1 }]) }, orderBy: [{ fechaCambio: "desc" }, { id: "desc" }], include: { usuario: { select: { nombre: true } }, oportunidad: { select: { titulo: true } } } }) : noIncluir,
    prisma.usuario.findMany({ select: { id: true, nombre: true }, orderBy: { nombre: "asc" } }),
  ]);

  const eventos: Evento[] = [
    ...movimientos.map(m => ({ key: `inv-${m.id}`, fecha: m.fecha, modulo: "INVENTARIO" as const, tipo: "MOVIMIENTO_INVENTARIO", titulo: m.tipo.replaceAll("_", " "), descripcion: `${m.producto.nombre} · ${m.cantidad} unidades${m.lote ? ` · lote ${m.lote.numeroLote}` : ""}`, usuarioId: m.usuarioId, usuario: m.usuario?.nombre ?? "Sistema", referencia: `Producto #${m.productoId}`, href: `/dashboard/inventario/producto/${m.productoId}`, importancia: prioridad(m.tipo), detalle: [texto(m.motivo), `Cantidad: ${m.cantidad}`, `Lote: ${m.lote?.numeroLote ?? "No especificado"}`] })),
    ...calidades.map(h => ({ key: `cal-${h.id}`, fecha: h.fecha, modulo: "LOTES" as const, tipo: "CALIDAD_LOTE", titulo: "Cambio de estado de calidad", descripcion: `${h.estadoAnterior} → ${h.estadoNuevo} · ${h.lote.producto.nombre}`, usuarioId: h.usuarioId, usuario: h.usuario.nombre, referencia: `Lote #${h.loteId} · ${h.lote.numeroLote}`, href: `/dashboard/lotes/${h.loteId}`, importancia: prioridad(h.estadoNuevo), detalle: [h.motivo, `Estado anterior: ${h.estadoAnterior}`, `Estado nuevo: ${h.estadoNuevo}`] })),
    ...retenciones.map(h => ({ key: `ret-${h.id}`, fecha: h.fechaRegistro, modulo: "LOTES" as const, tipo: "RETENCION_LOTE", titulo: "Lote retenido", descripcion: `${h.cantidad} unidades · ${h.lote.producto.nombre}`, usuarioId: h.registradoPorId, usuario: h.registradoPor.nombre, referencia: `Lote #${h.loteId} · ${h.lote.numeroLote}`, href: `/dashboard/lotes/${h.loteId}`, importancia: "ADVERTENCIA" as const, detalle: [h.motivo, `Cantidad retenida: ${h.cantidad}`] })),
    ...liberaciones.map(h => ({ key: `lib-${h.id}`, fecha: h.fechaLiberacion!, modulo: "LOTES" as const, tipo: "LIBERACION_RETENCION_LOTE", titulo: "Retención de lote liberada", descripcion: `${h.cantidad} unidades · ${h.lote.producto.nombre}`, usuarioId: h.liberadoPorId, usuario: h.liberadoPor?.nombre ?? "No registrado", referencia: `Lote #${h.loteId} · ${h.lote.numeroLote}`, href: `/dashboard/lotes/${h.loteId}`, importancia: "INFO" as const, detalle: [h.motivoLiberacion ?? "Sin motivo de liberación", `Cantidad liberada: ${h.cantidad}`] })),
    ...despachos.map(h => ({ key: `des-${h.id}`, fecha: h.fecha, modulo: "LOGISTICA" as const, tipo: "ESTADO_DESPACHO", titulo: `Despacho ${h.estadoAnterior} → ${h.estadoNuevo}`, descripcion: texto(h.observacion), usuarioId: h.usuarioId, usuario: h.usuario.nombre, referencia: `Despacho #${h.despachoId} · Venta #${h.despacho.ventaId}`, href: `/dashboard/logistica/despachos/${h.despachoId}`, importancia: prioridad(h.estadoNuevo), detalle: [`Estado anterior: ${h.estadoAnterior}`, `Estado nuevo: ${h.estadoNuevo}`, `Observación: ${texto(h.observacion)}`] })),
    ...cobros.map(p => ({ key: `pago-${p.id}`, fecha: p.fecha, modulo: "VENTAS" as const, tipo: "COBRO_VENTA", titulo: "Cobro de venta registrado", descripcion: `${p.metodoPago} · ${p.monto.toFixed(2)} ${p.referencia ? ` · ${p.referencia}` : ""}`, usuarioId: p.registradoPorId, usuario: p.registradoPor?.nombre ?? "No registrado", referencia: `Venta #${p.ventaId} · Pago #${p.id}`, href: `/dashboard/ventas/${p.ventaId}`, importancia: "INFO" as const, detalle: [`Importe: ${p.monto.toFixed(2)}`, `Medio: ${p.metodoPago}`, `Referencia: ${p.referencia ?? "Sin referencia"}`] })),
    ...gastos.map(h => ({ key: `gas-${h.id}`, fecha: h.fecha, modulo: "GASTOS" as const, tipo: `GASTO_${h.tipo}`, titulo: h.tipo.replaceAll("_", " "), descripcion: texto(h.descripcion), usuarioId: h.usuarioId, usuario: h.usuario.nombre, referencia: `Gasto #${h.gastoId}`, href: `/dashboard/gastos/${h.gastoId}`, importancia: prioridad(h.tipo), detalle: [h.motivo ? `Motivo: ${h.motivo}` : "Sin motivo registrado", h.pagoGastoId ? `Pago #${h.pagoGastoId}` : "", h.reversionPagoGastoId ? `Reversión #${h.reversionPagoGastoId}` : ""].filter(Boolean) })),
    ...ordenes.map(h => ({ key: `ord-${h.id}`, fecha: h.fecha, modulo: "ORDENES_PAGO" as const, tipo: `ORDEN_${h.accion}`, titulo: h.accion.replaceAll("_", " "), descripcion: texto(h.descripcion), usuarioId: h.usuarioId, usuario: h.usuario.nombre, referencia: `Orden de pago #${h.ordenPagoId}`, href: `/dashboard/ordenes-pago/${h.ordenPagoId}`, importancia: prioridad(h.accion), detalle: [`Estado anterior: ${h.estadoAnterior ?? "—"}`, `Estado nuevo: ${h.estadoNuevo}`] })),
    ...oportunidades.map(h => ({ key: `opp-${h.id}`, fecha: h.fechaCambio, modulo: "VENTAS" as const, tipo: "ETAPA_OPORTUNIDAD", titulo: "Cambio de etapa comercial", descripcion: `${h.oportunidad.titulo}: ${h.etapaAnterior ?? "Inicio"} → ${h.etapaNueva}`, usuarioId: h.usuarioId, usuario: h.usuario.nombre, referencia: `Oportunidad #${h.oportunidadId}`, href: "/dashboard/ventas/crm", importancia: prioridad(h.etapaNueva), detalle: [h.comentario ? `Comentario: ${h.comentario}` : "Sin comentario"] })),
  ].filter(e => !params.importancia || e.importancia === params.importancia).sort((a, b) => b.fecha.getTime() - a.fecha.getTime() || b.key.localeCompare(a.key));

  const eventosFiltrados = eventos;
  const totalEventos = eventosFiltrados.length;
  const visibles = eventosFiltrados.slice((pagina - 1) * PAGE_SIZE, pagina * PAGE_SIZE);
  const paginas = Math.max(1, Math.ceil(totalEventos / PAGE_SIZE));
  const hoy = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const eventosHoy = eventosFiltrados.filter(e => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima", year: "numeric", month: "2-digit", day: "2-digit" }).format(e.fecha) === hoy).length;
  const usuariosActivos = new Set(eventosFiltrados.map(e => e.usuarioId).filter((id): id is number => id !== null)).size;
  const criticos = eventosFiltrados.filter(e => e.importancia === "CRITICA").length;
  const tiposDisponibles = tipos.filter(tipo => !modulo || {
    MOVIMIENTO_INVENTARIO: "INVENTARIO", CALIDAD_LOTE: "LOTES", RETENCION_LOTE: "LOTES", LIBERACION_RETENCION_LOTE: "LOTES", ESTADO_DESPACHO: "LOGISTICA", COBRO_VENTA: "VENTAS", ETAPA_OPORTUNIDAD: "VENTAS",
  }[tipo as "MOVIMIENTO_INVENTARIO"] === modulo || tipo.startsWith(`${modulo === "GASTOS" ? "GASTO" : modulo === "ORDENES_PAGO" ? "ORDEN" : "__"}_`));
  const selectClass = "rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700";

  return <main className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6">
    <header><p className="text-sm text-slate-500">Gestión / Auditoría</p><h1 className="mt-1 text-3xl font-bold text-[#123E70]">Historial y trazabilidad</h1><p className="mt-2 text-slate-600">Registro centralizado de las operaciones y eventos importantes del ERP.</p></header>
    <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {[["Eventos registrados", totalEventos], ["Eventos de hoy", eventosHoy], ["Usuarios con actividad", usuariosActivos], ["Eventos críticos", criticos]].map(([titulo, valor]) => <article key={String(titulo)} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"><p className="text-sm text-slate-500">{titulo}</p><p className="mt-2 text-2xl font-bold text-[#123E70]">{valor}</p></article>)}
    </section>
    <form className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:grid-cols-2 lg:grid-cols-4" method="get">
      <input name="q" defaultValue={q} placeholder="Descripción o referencia" className={selectClass}/>
      <select name="modulo" defaultValue={modulo} className={selectClass}><option value="">Todos los módulos</option>{MODULOS.map(m => <option key={m} value={m}>{m.replaceAll("_", " ")}</option>)}</select>
      <select name="tipo" defaultValue={params.tipo ?? ""} className={selectClass}><option value="">Todos los eventos</option>{tiposDisponibles.map(t => <option key={t} value={t}>{t.replaceAll("_", " ")}</option>)}</select>
      <select name="usuario" defaultValue={params.usuario ?? ""} className={selectClass}><option value="">Todos los usuarios</option>{usuarios.map(u => <option key={u.id} value={u.id}>{u.nombre}</option>)}</select>
      <select name="importancia" defaultValue={params.importancia ?? ""} className={selectClass}><option value="">Toda importancia</option><option value="INFO">Informativo</option><option value="ADVERTENCIA">Advertencia</option><option value="CRITICA">Crítico</option></select>
      <label className="grid gap-1 text-xs text-slate-500">Desde<input type="date" name="desde" defaultValue={params.desde} className={selectClass}/></label>
      <label className="grid gap-1 text-xs text-slate-500">Hasta<input type="date" name="hasta" defaultValue={params.hasta} className={selectClass}/></label>
      <div className="flex items-end gap-2"><button className="rounded-lg bg-[#123E70] px-4 py-2 text-sm font-semibold text-white hover:bg-[#087EBD]">Filtrar</button><Link href="/dashboard/trazabilidad" className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-600">Limpiar</Link></div>
    </form>
    <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="border-b border-slate-200 px-5 py-4"><h2 className="font-bold text-[#123E70]">Bitácora cronológica</h2><p className="mt-1 text-xs text-slate-500">Más recientes primero · {totalEventos} evento(s) encontrados en los registros consultados.</p></div>
      {visibles.length ? <ol className="divide-y divide-slate-100">{visibles.map(evento => <li key={evento.key} className="grid gap-3 p-4 sm:grid-cols-[42px_minmax(0,1fr)] sm:p-5">
        <span aria-hidden="true" className="flex h-10 w-10 items-center justify-center rounded-full bg-sky-50 text-lg text-[#087EBD]">{evento.modulo === "INVENTARIO" || evento.modulo === "LOTES" ? "▦" : evento.modulo === "LOGISTICA" ? "↗" : evento.modulo === "GASTOS" || evento.modulo === "ORDENES_PAGO" ? "$" : "◉"}</span>
        <div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><h3 className="font-semibold text-slate-800">{evento.titulo}</h3><span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600">{evento.modulo.replaceAll("_", " ")}</span><span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${evento.importancia === "CRITICA" ? "bg-rose-100 text-rose-800" : evento.importancia === "ADVERTENCIA" ? "bg-amber-100 text-amber-800" : "bg-emerald-100 text-emerald-800"}`}>{evento.importancia === "INFO" ? "Informativo" : evento.importancia === "CRITICA" ? "Crítico" : "Advertencia"}</span></div>
          <p className="mt-1 break-words text-sm text-slate-600">{evento.descripcion}</p><div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-500"><time dateTime={evento.fecha.toISOString()}>{fechaCorta(evento.fecha)}</time><span>{evento.usuario}</span><span>{evento.referencia}</span></div>
          <details className="group mt-3 text-sm"><summary className="w-fit cursor-pointer font-medium text-[#087EBD]">Ver detalle</summary><div className="mt-2 rounded-lg bg-slate-50 p-3 text-xs text-slate-600"><p className="font-semibold">{evento.tipo.replaceAll("_", " ")}</p><ul className="mt-1 list-inside list-disc">{evento.detalle.map((d, i) => <li key={`${evento.key}-${i}`}>{d}</li>)}</ul>{evento.href && <Link href={evento.href} className="mt-2 inline-block font-semibold text-[#087EBD] hover:underline">Abrir registro →</Link>}</div></details>
        </div>
      </li>)}</ol> : <p className="p-8 text-center text-sm text-slate-500">No hay eventos con estos filtros dentro del conjunto de historiales disponible.</p>}
      <nav aria-label="Paginación de auditoría" className="flex items-center justify-between border-t border-slate-200 px-5 py-4 text-sm"><span className="text-slate-500">Página {pagina} de {paginas}</span><div className="flex gap-2"><Link aria-disabled={pagina <= 1} className={`rounded-lg border px-3 py-2 ${pagina <= 1 ? "pointer-events-none text-slate-300" : "text-[#123E70]"}`} href={hrefConFiltros(params, Math.max(1, pagina - 1))}>Anterior</Link><Link aria-disabled={pagina >= paginas} className={`rounded-lg border px-3 py-2 ${pagina >= paginas ? "pointer-events-none text-slate-300" : "text-[#123E70]"}`} href={hrefConFiltros(params, Math.min(paginas, pagina + 1))}>Siguiente</Link></div></nav>
    </section>
    <p className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">Esta bitácora consolida los historiales y movimientos que ya existen; la importancia se clasifica para presentación. No representa auditoría global completa: clientes, productos, compras, cotizaciones, ventas anuladas, caja, conciliaciones, usuarios y configuraciones aún no cuentan con eventos históricos consultables aquí.</p>
  </main>;
}
