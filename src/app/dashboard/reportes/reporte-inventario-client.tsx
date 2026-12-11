"use client";

import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { AlertTriangle, Boxes, Check, ChevronDown, History, LoaderCircle, Package, Search, X } from "lucide-react";
import type { ResultadoReporteInventario } from "@/lib/reportes/inventario";
import { AccionesExportacion } from "./acciones-exportacion";

type OpcionProducto = { id: number; nombre: string; codigo: string };
type Props = { datosIniciales: ResultadoReporteInventario; mes: string };
type Filtros = ResultadoReporteInventario["filtros"];

const monedaEntera = (valor: number) => new Intl.NumberFormat("es-PE").format(valor);
const tipoMovimientoTexto: Record<string, string> = {
  ENTRADA_COMPRA: "Entrada por compra",
  SALIDA_VENTA: "Salida por venta o despacho",
  AJUSTE_POSITIVO: "Ajuste positivo",
  AJUSTE_NEGATIVO: "Ajuste negativo",
  ENTRADA_DEVOLUCION: "Entrada por devolución",
};
const estadoTexto: Record<string, string> = {
  NORMAL: "Normal",
  BAJO_MINIMO: "Bajo mínimo",
  SIN_DISPONIBLE: "Sin stock disponible",
  LOTE_PROXIMO: "Lote próximo a vencer",
  LOTE_VENCIDO: "Lote vencido",
  INACTIVO: "Producto inactivo",
};
const calidadTexto: Record<string, string> = {
  DISPONIBLE: "Disponible",
  CUARENTENA: "Cuarentena",
  BLOQUEADO: "Bloqueado",
};
const vencimientoTexto: Record<string, string> = {
  VENCIDO: "Vencido",
  HASTA_30_DIAS: "0–30 días",
  "31_A_60_DIAS": "31–60 días",
  VIGENTE: "Más de 60 días",
};

const mesesAbreviados = ["ene.", "feb.", "mar.", "abr.", "may.", "jun.", "jul.", "ago.", "sep.", "oct.", "nov.", "dic."];

function formatearFechaDeterminista(valor: string, timeZone: string, incluirHora = false) {
  const fecha = new Date(valor);
  if (Number.isNaN(fecha.getTime())) return "Fecha no válida";

  const partes = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    ...(incluirHora ? { hour: "2-digit" as const, minute: "2-digit" as const, hourCycle: "h23" as const } : {}),
  }).formatToParts(fecha);
  const obtener = (tipo: string) => partes.find((parte) => parte.type === tipo)?.value ?? "";
  const mes = mesesAbreviados[Number(obtener("month")) - 1] ?? "";
  const fechaTexto = `${Number(obtener("day"))} ${mes} ${obtener("year")}`;

  if (!incluirHora) return fechaTexto;
  const hora24 = Number(obtener("hour"));
  const hora12 = hora24 % 12 || 12;
  const meridiano = hora24 >= 12 ? "p. m." : "a. m.";
  return `${fechaTexto}, ${hora12}:${obtener("minute")} ${meridiano}`;
}

function fechaLocal(valor: string, hora = false) {
  return formatearFechaDeterminista(valor, "America/Lima", hora);
}

function fechaCalendario(valor: string) {
  return formatearFechaDeterminista(valor, "UTC");
}

function TarjetaInventario({ titulo, valor, detalle, tono = "blue" }: { titulo: string; valor: number; detalle: string; tono?: "blue" | "green" | "amber" | "rose" | "violet" }) {
  const color = {
    blue: "border-sky-200 bg-sky-50 text-[#123E70]",
    green: "border-emerald-200 bg-emerald-50 text-emerald-800",
    amber: "border-amber-200 bg-amber-50 text-amber-800",
    rose: "border-rose-200 bg-rose-50 text-rose-800",
    violet: "border-violet-200 bg-violet-50 text-violet-800",
  }[tono];
  return <article className="min-w-0 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
    <p className="text-xs font-semibold text-slate-500">{titulo}</p>
    <p className={`mt-2 text-2xl font-bold ${color.split(" ").at(-1)}`}>{monedaEntera(valor)}</p>
    <p className="mt-1 text-xs leading-5 text-slate-500">{detalle}</p>
  </article>;
}

function SeccionInventario({ titulo, subtitulo, children }: { titulo: string; subtitulo: string; children: ReactNode }) {
  return <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
    <div className="mb-4"><h3 className="font-bold text-[#123E70]">{titulo}</h3><p className="mt-1 text-xs leading-5 text-slate-500">{subtitulo}</p></div>
    {children}
  </section>;
}

function SelectorProducto({ opciones, valor, onChange, deshabilitado }: {
  opciones: OpcionProducto[];
  valor: string;
  onChange: (id: string) => void;
  deshabilitado: boolean;
}) {
  const [abierto, setAbierto] = useState(false);
  const [busqueda, setBusqueda] = useState("");
  const [indice, setIndice] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const campo = useRef<HTMLInputElement>(null);
  const seleccion = opciones.find((opcion) => String(opcion.id) === valor);
  const encontrados = opciones.filter((opcion) => `${opcion.codigo} ${opcion.nombre}`
    .toLocaleLowerCase("es-PE").includes(busqueda.trim().toLocaleLowerCase("es-PE")))
    .slice(0, 70);

  useEffect(() => {
    function cerrar(evento: PointerEvent) {
      if (!root.current?.contains(evento.target as Node)) setAbierto(false);
    }
    document.addEventListener("pointerdown", cerrar);
    return () => document.removeEventListener("pointerdown", cerrar);
  }, []);

  function elegir(id: string) {
    onChange(id);
    setBusqueda("");
    setIndice(0);
    setAbierto(false);
  }

  function manejarTecla(evento: KeyboardEvent<HTMLInputElement>) {
    if (evento.key === "Escape") { setAbierto(false); setBusqueda(""); return; }
    if (evento.key === "ArrowDown") { evento.preventDefault(); setAbierto(true); setIndice((actual) => Math.min(actual + 1, encontrados.length)); }
    if (evento.key === "ArrowUp") { evento.preventDefault(); setIndice((actual) => Math.max(0, actual - 1)); }
    if (evento.key === "Enter" && abierto) { evento.preventDefault(); elegir(indice === 0 ? "" : String(encontrados[indice - 1]?.id ?? "")); }
  }

  return <div ref={root} className="relative min-w-0 text-xs font-semibold text-slate-600">
    <label htmlFor="filtro-producto-inventario">Producto</label>
    <div className="relative mt-1">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true"/>
      <input ref={campo} id="filtro-producto-inventario" role="combobox" aria-expanded={abierto} aria-autocomplete="list" aria-label="Buscar producto por nombre o código" autoComplete="off" disabled={deshabilitado} value={abierto ? busqueda : seleccion ? `${seleccion.codigo} · ${seleccion.nombre}` : ""} placeholder="Buscar por nombre o código" className="h-10 w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-16 text-sm font-normal text-slate-800 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-100 disabled:opacity-60" onFocus={() => { setBusqueda(""); setIndice(0); setAbierto(true); }} onChange={(evento) => { setBusqueda(evento.target.value); setIndice(0); setAbierto(true); }} onKeyDown={manejarTecla}/>
      {valor && <button type="button" disabled={deshabilitado} aria-label="Limpiar producto" onClick={() => elegir("")} className="absolute right-9 top-1/2 -translate-y-1/2 rounded p-1 text-slate-500 hover:bg-slate-100"><X className="h-4 w-4"/></button>}
      <button type="button" disabled={deshabilitado} aria-label="Mostrar productos" onClick={() => { setAbierto((actual) => !actual); setIndice(0); campo.current?.focus(); }} className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-500 hover:bg-slate-100"><ChevronDown className="h-4 w-4"/></button>
    </div>
    {abierto && <div role="listbox" className="absolute z-[120] mt-1 max-h-60 w-full overflow-y-auto rounded-lg border border-slate-200 bg-white p-1 shadow-xl">
      <button type="button" role="option" aria-selected={!valor} onMouseEnter={() => setIndice(0)} onMouseDown={(evento) => evento.preventDefault()} onClick={() => elegir("")} className={`flex w-full items-center justify-between rounded-md px-3 py-2 text-left text-sm ${indice === 0 ? "bg-sky-50 text-[#123E70]" : "text-slate-700 hover:bg-slate-50"}`}><span>Todos los productos</span>{!valor && <Check className="h-4 w-4"/>}</button>
      {encontrados.map((opcion, posicion) => <button key={opcion.id} type="button" role="option" aria-selected={String(opcion.id) === valor} onMouseEnter={() => setIndice(posicion + 1)} onMouseDown={(evento) => evento.preventDefault()} onClick={() => elegir(String(opcion.id))} className={`flex w-full flex-col rounded-md px-3 py-2 text-left text-sm ${indice === posicion + 1 ? "bg-sky-50 text-[#123E70]" : "text-slate-700 hover:bg-slate-50"}`}><span className="font-semibold">{opcion.nombre}</span><span className="text-xs text-slate-500">{opcion.codigo}</span></button>)}
      {!encontrados.length && <p className="px-3 py-3 text-sm font-normal text-slate-500">No hay productos coincidentes.</p>}
    </div>}
  </div>;
}

export function ReporteInventarioClient({ datosIniciales, mes }: Props) {
  const [datos, setDatos] = useState(datosIniciales);
  const [filtros, setFiltros] = useState<Filtros>(datosIniciales.filtros);
  const [vista, setVista] = useState<"stock" | "lotes" | "movimientos">("stock");
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cargandoRef = useRef(false);
  const opciones = datosIniciales.opciones ?? { productos: [], categorias: [] };

  useEffect(() => {
    setDatos(datosIniciales);
    setFiltros(datosIniciales.filtros);
  }, [datosIniciales]);

  async function consultar(siguientes: Filtros) {
    if (cargandoRef.current) return;
    cargandoRef.current = true;
    setCargando(true);
    setError(null);
    const parametros = new URLSearchParams();
    for (const [clave, valor] of Object.entries(siguientes)) if (valor) parametros.set(clave, valor);
    try {
      const respuesta = await fetch(`/api/reportes/inventario?${parametros.toString()}`, { cache: "no-store", headers: { Accept: "application/json" } });
      const cuerpo: ResultadoReporteInventario | { error?: string } = await respuesta.json();
      if (!respuesta.ok || "error" in cuerpo || !("indicadores" in cuerpo)) {
        throw new Error("error" in cuerpo && cuerpo.error ? cuerpo.error : "No se pudo actualizar el reporte.");
      }
      setDatos({ ...cuerpo, opciones: datosIniciales.opciones });
      setFiltros(cuerpo.filtros);
    } catch (fallo) {
      setError(fallo instanceof Error ? fallo.message : "No se pudo actualizar el reporte de inventario.");
    } finally {
      cargandoRef.current = false;
      setCargando(false);
    }
  }

  function aplicar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    void consultar(filtros);
  }

  function limpiar() {
    const limpios: Filtros = {
      productoId: "",
      categoriaId: "",
      estadoInventario: "",
      estadoLote: "",
      vencimiento: "",
      movimientosDesde: datos.predeterminados.movimientosDesde,
      movimientosHasta: datos.predeterminados.movimientosHasta,
      tipoMovimiento: "",
    };
    setFiltros(limpios);
    void consultar(limpios);
  }

  const metricas = datos.indicadores;
  const clasesBadge: Record<string, string> = {
    NORMAL: "bg-emerald-50 text-emerald-700",
    BAJO_MINIMO: "bg-amber-100 text-amber-800",
    SIN_DISPONIBLE: "bg-rose-100 text-rose-800",
    LOTE_PROXIMO: "bg-orange-100 text-orange-800",
    LOTE_VENCIDO: "bg-red-100 text-red-800",
    INACTIVO: "bg-slate-100 text-slate-600",
  };
  const entrada = (tipo: string) => tipo === "ENTRADA_COMPRA" || tipo === "AJUSTE_POSITIVO" || tipo === "ENTRADA_DEVOLUCION";

  return <section className="space-y-5">
    <header><h2 className="text-xl font-bold text-[#123E70]">Reporte analítico de inventario</h2><p className="mt-1 text-sm text-slate-500">Stock respaldado por lotes, unidades comprometidas, vencimientos y movimientos registrados.</p></header>
    <AccionesExportacion reporte="inventario" mes={mes} filtros={datos.filtros} bloqueado={cargando}/>

    <form onSubmit={aplicar} className="rounded-xl border border-slate-200 bg-slate-50 p-4">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <SelectorProducto opciones={opciones.productos} valor={filtros.productoId} onChange={(productoId) => setFiltros((actual) => ({ ...actual, productoId }))} deshabilitado={cargando}/>
        <label className="text-xs font-semibold text-slate-600">Categoría<select disabled={cargando} value={filtros.categoriaId} onChange={(evento) => setFiltros({ ...filtros, categoriaId: evento.target.value })} className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal"><option value="">Todas las categorías</option>{opciones.categorias.map((categoria) => <option key={categoria.id} value={categoria.id}>{categoria.nombre}</option>)}</select></label>
        <label className="text-xs font-semibold text-slate-600">Estado del inventario<select disabled={cargando} value={filtros.estadoInventario} onChange={(evento) => setFiltros({ ...filtros, estadoInventario: evento.target.value })} className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal"><option value="">Todos</option>{Object.keys(estadoTexto).map((estado) => <option key={estado} value={estado}>{estadoTexto[estado]}</option>)}</select></label>
        <label className="text-xs font-semibold text-slate-600">Calidad del lote<select disabled={cargando} value={filtros.estadoLote} onChange={(evento) => setFiltros({ ...filtros, estadoLote: evento.target.value })} className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal"><option value="">Todos los estados</option><option value="DISPONIBLE">Disponible</option><option value="CUARENTENA">Cuarentena</option><option value="BLOQUEADO">Bloqueado</option></select></label>
        <label className="text-xs font-semibold text-slate-600">Vencimiento del lote<select disabled={cargando} value={filtros.vencimiento} onChange={(evento) => setFiltros({ ...filtros, vencimiento: evento.target.value })} className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal"><option value="">Todos los períodos</option><option value="VENCIDO">Vencido</option><option value="HASTA_30_DIAS">0–30 días</option><option value="31_A_60_DIAS">31–60 días</option><option value="VIGENTE">Más de 60 días</option></select></label>
        <label className="text-xs font-semibold text-slate-600">Movimientos desde<input disabled={cargando} type="date" value={filtros.movimientosDesde} onChange={(evento) => setFiltros({ ...filtros, movimientosDesde: evento.target.value })} className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal"/></label>
        <label className="text-xs font-semibold text-slate-600">Movimientos hasta<input disabled={cargando} type="date" value={filtros.movimientosHasta} onChange={(evento) => setFiltros({ ...filtros, movimientosHasta: evento.target.value })} className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal"/></label>
        <label className="text-xs font-semibold text-slate-600">Tipo de movimiento<select disabled={cargando} value={filtros.tipoMovimiento} onChange={(evento) => setFiltros({ ...filtros, tipoMovimiento: evento.target.value })} className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal"><option value="">Todos los tipos</option>{Object.entries(tipoMovimientoTexto).map(([tipo, etiqueta]) => <option key={tipo} value={tipo}>{etiqueta}</option>)}</select></label>
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-3xl text-xs leading-5 text-slate-500">Producto, categoría y estado del inventario filtran el stock actual. Calidad y vencimiento filtran la tabla de lotes. El rango y tipo de movimiento filtran solo el historial; no cambian las tarjetas de stock. Fechas en America/Lima.</p>
        <div className="flex gap-2"><button type="button" disabled={cargando} onClick={limpiar} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-60">Limpiar</button><button type="submit" disabled={cargando} className="rounded-lg bg-[#123E70] px-4 py-2 text-sm font-semibold text-white hover:bg-[#087EBD] disabled:cursor-not-allowed disabled:opacity-70">Aplicar filtros</button></div>
      </div>
      {datos.rangoMovimientosInvalido && <p role="status" className="mt-2 text-xs font-medium text-amber-800">El rango de movimientos no es válido; se restableció al período predeterminado.</p>}
    </form>

    <div className="min-h-5" aria-live="polite">{cargando && <p className="inline-flex items-center gap-2 text-xs font-medium text-slate-500"><LoaderCircle className="h-4 w-4 animate-spin"/>Actualizando inventario…</p>}{error && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">{error} Se conservaron los resultados anteriores.</p>}</div>

    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-busy={cargando}>
      <TarjetaInventario titulo="Productos activos" valor={metricas.productosActivos} detalle="Productos únicos en el filtro seleccionado." tono="violet"/>
      <TarjetaInventario titulo="Stock respaldado" valor={metricas.unidadesRespaldadas} detalle={`${monedaEntera(metricas.lotesRespaldados)} lotes respaldados; unidades físicas, no valor monetario.`}/>
      <TarjetaInventario titulo="Disponible para nuevas ventas" valor={metricas.unidadesDisponibles} detalle="Apto por lote menos asignaciones de ventas activas." tono="green"/>
      <TarjetaInventario titulo="Comprometido en ventas" valor={metricas.unidadesComprometidas} detalle="Asignaciones de ventas confirmadas o en preparación." tono="amber"/>
      <TarjetaInventario titulo="Productos bajo mínimo" valor={metricas.productosBajoMinimo} detalle="Productos activos cuyo stock apto por lote es menor o igual al mínimo." tono="amber"/>
      <TarjetaInventario titulo="Lotes vencidos con saldo" valor={metricas.lotesVencidos} detalle={`${monedaEntera(metricas.unidadesVencidas)} unidades restantes; no se consideran vendibles.`} tono="rose"/>
      <TarjetaInventario titulo="Lotes por vencer · 0–30 días" valor={metricas.lotesHasta30Dias} detalle={`${monedaEntera(metricas.unidadesHasta30Dias)} unidades restantes.`} tono="amber"/>
      <TarjetaInventario titulo="Lotes por vencer · 31–60 días" valor={metricas.lotes31a60Dias} detalle={`${monedaEntera(metricas.unidades31a60Dias)} unidades restantes.`} tono="violet"/>
    </div>

    <div role="tablist" aria-label="Detalle del reporte de inventario" className="flex gap-2 overflow-x-auto border-b border-slate-200">
      {([{ id: "stock", nombre: "Stock", icono: Boxes }, { id: "lotes", nombre: "Lotes y vencimientos", icono: Package }, { id: "movimientos", nombre: "Movimientos", icono: History }] as const).map(({ id, nombre, icono: Icono }) => <button key={id} type="button" role="tab" aria-selected={vista === id} onClick={() => setVista(id)} className={`inline-flex shrink-0 items-center gap-2 border-b-2 px-4 py-3 text-sm font-semibold transition-colors ${vista === id ? "border-[#087EBD] text-[#123E70]" : "border-transparent text-slate-500 hover:text-[#123E70]"}`}><Icono className="h-4 w-4"/>{nombre}</button>)}
    </div>

    <div role="tabpanel" hidden={vista !== "stock"} className="space-y-5">
      <SeccionInventario titulo="Estado general de stock" subtitulo="Los estados por producto no se suman: un mismo producto puede tener más de una condición relevante.">
        {datos.resumenEstados.length ? <div className="flex flex-wrap gap-2">{datos.resumenEstados.map(({ estado, productos }) => <span key={estado} className={`rounded-full px-3 py-1.5 text-xs font-semibold ${clasesBadge[estado] ?? "bg-slate-100 text-slate-700"}`}>{estadoTexto[estado] ?? estado}: {monedaEntera(productos)}</span>)}</div> : <p className="text-sm text-slate-500">No hay productos para los filtros seleccionados.</p>}
      </SeccionInventario>
      <SeccionInventario titulo="Stock por producto" subtitulo="Stock mínimo y su diferencia se comparan con el stock apto por lote, conforme a la regla de alertas. Disponible para nuevas ventas descuenta compromisos activos.">
        <div className="overflow-x-auto rounded-lg border border-slate-200"><table className="w-full min-w-[1050px] text-left text-sm">
          <thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="p-3">Producto</th><th className="p-3">Categoría</th><th className="p-3 text-right">Respaldado</th><th className="p-3 text-right">Apto por lote</th><th className="p-3 text-right">Comprometido</th><th className="p-3 text-right">Disponible venta</th><th className="p-3 text-right">Mínimo</th><th className="p-3 text-right">Apto − mínimo</th><th className="p-3">Estado</th></tr></thead>
          <tbody>{datos.productos.map((producto) => <tr key={producto.id} className="border-t border-slate-100 align-top"><td className="p-3"><p className="font-semibold text-slate-800">{producto.nombre}</p><p className="text-xs text-slate-500">{producto.codigo}{!producto.activo && " · Inactivo"}</p></td><td className="p-3">{producto.categoria}</td><td className="p-3 text-right">{monedaEntera(producto.stockRespaldado)}</td><td className="p-3 text-right">{monedaEntera(producto.stockAptoVenta)}</td><td className="p-3 text-right">{monedaEntera(producto.stockComprometido)}</td><td className="p-3 text-right font-semibold">{monedaEntera(producto.disponibleVenta)}</td><td className="p-3 text-right">{monedaEntera(producto.stockMinimo)}</td><td className={`p-3 text-right font-semibold ${producto.diferenciaMinimo <= 0 && producto.stockMinimo > 0 ? "text-amber-700" : "text-slate-600"}`}>{producto.diferenciaMinimo > 0 ? "+" : ""}{monedaEntera(producto.diferenciaMinimo)}</td><td className="p-3"><div className="flex min-w-36 flex-wrap gap-1">{producto.estados.map((estado) => <span key={estado} className={`rounded-full px-2 py-1 text-[10px] font-semibold ${clasesBadge[estado] ?? "bg-slate-100 text-slate-700"}`}>{estadoTexto[estado] ?? estado}</span>)}</div></td></tr>)}
            {!datos.productos.length && <tr><td colSpan={9} className="p-8 text-center text-sm text-slate-500">No hay productos para los filtros seleccionados.</td></tr>}
          </tbody></table></div>
      </SeccionInventario>
    </div>

    <div role="tabpanel" hidden={vista !== "lotes"} className="space-y-5">
      <SeccionInventario titulo="Lotes y vencimientos" subtitulo="Solo se muestran lotes respaldados por recepciones válidas. Los conteos de riesgo consideran lotes con unidades restantes; la lista también conserva lotes respaldados sin saldo.">
        <div className="overflow-x-auto rounded-lg border border-slate-200"><table className="w-full min-w-[1100px] text-left text-sm">
          <thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="p-3">Producto</th><th className="p-3">Lote</th><th className="p-3">Ingreso</th><th className="p-3">Vencimiento</th><th className="p-3 text-right">Inicial</th><th className="p-3 text-right">Restante</th><th className="p-3 text-right">Retenido</th><th className="p-3">Calidad</th><th className="p-3">Riesgo</th><th className="p-3 text-right">Días</th></tr></thead>
          <tbody>{datos.lotes.map((lote) => <tr key={lote.id} className="border-t border-slate-100"><td className="p-3"><p className="font-semibold">{lote.producto}</p><p className="text-xs text-slate-500">{lote.codigo}</p></td><td className="p-3 font-medium">{lote.numeroLote}</td><td className="whitespace-nowrap p-3">{fechaLocal(lote.fechaIngreso)}</td><td className="whitespace-nowrap p-3">{fechaCalendario(lote.fechaVencimiento)}</td><td className="p-3 text-right">{monedaEntera(lote.cantidadInicial)}</td><td className="p-3 text-right font-semibold">{monedaEntera(lote.cantidadRestante)}</td><td className="p-3 text-right">{monedaEntera(lote.cantidadRetenida)}</td><td className="p-3"><span className="rounded-full bg-slate-100 px-2 py-1 text-xs">{calidadTexto[lote.estadoCalidad] ?? lote.estadoCalidad}</span></td><td className="p-3"><span className={`rounded-full px-2 py-1 text-xs font-semibold ${lote.diasRestantes < 0 ? "bg-rose-100 text-rose-800" : lote.diasRestantes <= 30 ? "bg-amber-100 text-amber-800" : lote.diasRestantes <= 60 ? "bg-orange-100 text-orange-800" : "bg-emerald-50 text-emerald-700"}`}>{vencimientoTexto[lote.clasificacionVencimiento]}</span></td><td className={`p-3 text-right font-semibold ${lote.diasRestantes < 0 ? "text-rose-700" : "text-slate-700"}`}>{lote.diasRestantes < 0 ? `${monedaEntera(Math.abs(lote.diasRestantes))} vencido(s)` : monedaEntera(lote.diasRestantes)}</td></tr>)}
            {!datos.lotes.length && <tr><td colSpan={10} className="p-8 text-center text-sm text-slate-500">No hay lotes respaldados para esos filtros.</td></tr>}
          </tbody></table></div>
      </SeccionInventario>
    </div>

    <div role="tabpanel" hidden={vista !== "movimientos"} className="space-y-5">
      <SeccionInventario titulo="Historial de movimientos" subtitulo="Movimientos registrados en PostgreSQL. Se muestran como máximo los 100 más recientes dentro del rango y tipo seleccionados.">
        <div className="overflow-x-auto rounded-lg border border-slate-200"><table className="w-full min-w-[1100px] text-left text-sm">
          <thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="p-3">Fecha y hora</th><th className="p-3">Tipo</th><th className="p-3">Producto</th><th className="p-3">Lote</th><th className="p-3 text-right">Cantidad</th><th className="p-3">Responsable</th><th className="p-3">Referencia / observación</th></tr></thead>
          <tbody>{datos.movimientos.map((movimiento) => <tr key={movimiento.id} className="border-t border-slate-100"><td className="whitespace-nowrap p-3">{fechaLocal(movimiento.fecha, true)}</td><td className="p-3"><span className={`whitespace-nowrap rounded-full px-2 py-1 text-xs font-semibold ${entrada(movimiento.tipo) ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-800"}`}>{tipoMovimientoTexto[movimiento.tipo]}</span></td><td className="p-3"><p className="font-semibold">{movimiento.producto}</p><p className="text-xs text-slate-500">{movimiento.codigo} · {movimiento.categoria}</p></td><td className="p-3">{movimiento.lote ?? "—"}</td><td className={`p-3 text-right font-semibold ${entrada(movimiento.tipo) ? "text-emerald-700" : "text-amber-800"}`}>{entrada(movimiento.tipo) ? "+" : "−"}{monedaEntera(movimiento.cantidad)}</td><td className="p-3">{movimiento.usuario}</td><td className="max-w-sm p-3 text-xs text-slate-600">{movimiento.referencia}</td></tr>)}
            {!datos.movimientos.length && <tr><td colSpan={7} className="p-8 text-center text-sm text-slate-500">No hay movimientos para los filtros seleccionados.</td></tr>}
          </tbody></table></div>
      </SeccionInventario>
    </div>
  </section>;
}
