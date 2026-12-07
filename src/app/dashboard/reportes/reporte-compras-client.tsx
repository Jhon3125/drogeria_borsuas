"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { Check, ChevronDown, LoaderCircle, Search, X } from "lucide-react";
import type { FiltrosReporteCompras, ResultadoReporteCompras } from "@/lib/reportes/compras";
import { AccionesExportacion } from "./acciones-exportacion";

type OpcionProveedor = { id: number; razonSocial: string };
type OpcionProducto = { id: number; nombre: string; codigo: string };
type Props = { datosIniciales: ResultadoReporteCompras; proveedores: OpcionProveedor[]; productos: OpcionProducto[] };
type Filtros = ResultadoReporteCompras["filtros"];

const formatoMoneda = (moneda: "PEN" | "USD", valor: string) =>
  new Intl.NumberFormat("es-PE", { style: "currency", currency: moneda }).format(Number(valor));
const formatoEntero = (valor: number) => new Intl.NumberFormat("es-PE").format(valor);
const fechaPeru = (valor: string) => new Intl.DateTimeFormat("es-PE", {
  dateStyle: "medium",
  timeZone: "America/Lima",
}).format(new Date(valor));

function SeccionCompras({ children }: { children: React.ReactNode }) {
  return <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
    <div className="mb-5">
      <h2 className="text-lg font-bold text-[#123E70]">Reporte analítico de compras</h2>
      <p className="mt-1 text-sm text-slate-500">Órdenes del período seleccionado; la recepción se valoriza por cantidades efectivamente recibidas y los desembolsos son pagos reales registrados para esas órdenes.</p>
    </div>
    {children}
  </section>;
}

function ComboboxFiltro({
  etiqueta, placeholder, todos, opciones, valor, textoOpcion, onSeleccionar, deshabilitado,
}: {
  etiqueta: string;
  placeholder: string;
  todos: string;
  opciones: { id: number }[];
  valor: string;
  textoOpcion: (opcion: { id: number }) => string;
  onSeleccionar: (valor: string) => void;
  deshabilitado: boolean;
}) {
  const [abierto, setAbierto] = useState(false);
  const [busqueda, setBusqueda] = useState("");
  const [indice, setIndice] = useState(0);
  const contenedor = useRef<HTMLDivElement>(null);
  const campo = useRef<HTMLInputElement>(null);
  const seleccion = opciones.find((opcion) => String(opcion.id) === valor);
  const coincidencias = opciones.filter((opcion) =>
    textoOpcion(opcion).toLocaleLowerCase("es-PE").includes(busqueda.trim().toLocaleLowerCase("es-PE")),
  ).slice(0, 70);

  useEffect(() => {
    function cerrarFuera(evento: PointerEvent) {
      if (!contenedor.current?.contains(evento.target as Node)) setAbierto(false);
    }
    document.addEventListener("pointerdown", cerrarFuera);
    return () => document.removeEventListener("pointerdown", cerrarFuera);
  }, []);

  function cerrar() {
    setAbierto(false);
    setBusqueda("");
    setIndice(0);
  }

  function seleccionar(id: string) {
    onSeleccionar(id);
    cerrar();
  }

  function teclado(evento: KeyboardEvent<HTMLInputElement>) {
    if (evento.key === "Escape") { cerrar(); return; }
    const totalOpciones = coincidencias.length + 1;
    if (evento.key === "ArrowDown") {
      evento.preventDefault();
      setAbierto(true);
      setIndice((actual) => Math.min(actual + 1, totalOpciones - 1));
    }
    if (evento.key === "ArrowUp") {
      evento.preventDefault();
      setIndice((actual) => Math.max(0, actual - 1));
    }
    if (evento.key === "Enter" && abierto) {
      evento.preventDefault();
      seleccionar(indice === 0 ? "" : String(coincidencias[indice - 1]?.id ?? ""));
    }
  }

  return <div ref={contenedor} className="relative min-w-0 text-xs font-semibold text-slate-600">
    <label htmlFor={`filtro-${etiqueta}`} className="block">{etiqueta}</label>
    <div className="relative mt-1">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true"/>
      <input
        ref={campo}
        id={`filtro-${etiqueta}`}
        type="text"
        role="combobox"
        aria-expanded={abierto}
        aria-autocomplete="list"
        aria-label={etiqueta}
        disabled={deshabilitado}
        value={abierto ? busqueda : seleccion ? textoOpcion(seleccion) : ""}
        placeholder={placeholder}
        autoComplete="off"
        className="block h-10 w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-16 text-sm font-normal text-slate-800 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-100"
        onFocus={() => { setBusqueda(""); setIndice(0); setAbierto(true); }}
        onChange={(evento) => { setBusqueda(evento.target.value); setIndice(0); setAbierto(true); }}
        onKeyDown={teclado}
      />
      {valor && <button type="button" disabled={deshabilitado} aria-label={`Limpiar ${etiqueta.toLocaleLowerCase("es-PE")}`} onClick={() => seleccionar("")} className="absolute right-9 top-1/2 -translate-y-1/2 rounded p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-50"><X className="h-4 w-4"/></button>}
      <button type="button" disabled={deshabilitado} aria-label={abierto ? `Cerrar opciones de ${etiqueta.toLocaleLowerCase("es-PE")}` : `Mostrar opciones de ${etiqueta.toLocaleLowerCase("es-PE")}`} onClick={() => { setAbierto((actual) => !actual); setIndice(0); campo.current?.focus(); }} className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-50"><ChevronDown className="h-4 w-4"/></button>
    </div>
    {abierto && <div role="listbox" className="absolute z-[120] mt-1 max-h-60 w-full overflow-y-auto rounded-lg border border-slate-200 bg-white p-1 shadow-xl">
      <button type="button" role="option" aria-selected={!valor} onMouseEnter={() => setIndice(0)} onMouseDown={(evento) => evento.preventDefault()} onClick={() => seleccionar("")} className={`flex w-full items-center justify-between rounded-md px-3 py-2 text-left text-sm ${indice === 0 ? "bg-sky-50 text-[#123E70]" : "text-slate-700 hover:bg-slate-50"}`}><span>{todos}</span>{!valor && <Check className="h-4 w-4"/>}</button>
      {coincidencias.map((opcion, posicion) => {
        const id = String(opcion.id);
        const activo = id === valor;
        const seleccionadoVisual = posicion + 1 === indice;
        return <button key={opcion.id} type="button" role="option" aria-selected={activo} onMouseEnter={() => setIndice(posicion + 1)} onMouseDown={(evento) => evento.preventDefault()} onClick={() => seleccionar(id)} className={`flex w-full items-center justify-between rounded-md px-3 py-2 text-left text-sm ${seleccionadoVisual ? "bg-sky-50 text-[#123E70]" : "text-slate-700 hover:bg-slate-50"}`}><span className="truncate">{textoOpcion(opcion)}</span>{activo && <Check className="ml-2 h-4 w-4 shrink-0"/>}</button>;
      })}
      {!coincidencias.length && <p className="px-3 py-3 text-sm font-normal text-slate-500">No se encontraron coincidencias.</p>}
    </div>}
  </div>;
}

export function ReporteComprasClient({ datosIniciales, proveedores, productos }: Props) {
  const [datos, setDatos] = useState(datosIniciales);
  const [filtros, setFiltros] = useState<Filtros>(datosIniciales.filtros);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cargandoRef = useRef(false);

  useEffect(() => {
    setDatos(datosIniciales);
    setFiltros(datosIniciales.filtros);
  }, [datosIniciales]);

  async function actualizarResultados(siguientes: Filtros) {
    if (cargandoRef.current) return;
    cargandoRef.current = true;
    setCargando(true);
    setError(null);
    const parametros = new URLSearchParams({ mes: datos.mes });
    if (siguientes.desde) parametros.set("desde", siguientes.desde);
    if (siguientes.hasta) parametros.set("hasta", siguientes.hasta);
    if (siguientes.proveedorId) parametros.set("proveedorId", siguientes.proveedorId);
    if (siguientes.productoId) parametros.set("productoId", siguientes.productoId);
    if (siguientes.estado) parametros.set("estado", siguientes.estado);
    if (siguientes.moneda) parametros.set("moneda", siguientes.moneda);

    try {
      const respuesta = await fetch(`/api/reportes/compras?${parametros.toString()}`, {
        method: "GET",
        cache: "no-store",
        headers: { Accept: "application/json" },
      });
      const cuerpo: ResultadoReporteCompras | { error?: string } = await respuesta.json();
      if (!respuesta.ok || "error" in cuerpo || !("mes" in cuerpo)) {
        throw new Error("error" in cuerpo && cuerpo.error ? cuerpo.error : "No se pudo actualizar el reporte.");
      }
      setDatos(cuerpo);
      setFiltros(cuerpo.filtros);
    } catch (fallo) {
      setError(fallo instanceof Error ? fallo.message : "No se pudo actualizar el reporte de compras.");
    } finally {
      cargandoRef.current = false;
      setCargando(false);
    }
  }

  function enviarFiltros(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    void actualizarResultados(filtros);
  }

  function limpiarFiltros() {
    const limpios: FiltrosReporteCompras = {
      desde: datos.predeterminados.desde,
      hasta: datos.predeterminados.hasta,
      proveedorId: "",
      productoId: "",
      estado: "",
      moneda: "",
    };
    setFiltros({ ...filtros, ...limpios });
    void actualizarResultados({ ...filtros, ...limpios });
  }

  const maximoEstado = Math.max(1, ...datos.porEstado.map((item) => item.cantidad));

  return <SeccionCompras>
    <div aria-busy={cargando}>
      <div className="mb-4"><AccionesExportacion reporte="compras" mes={datos.mes} filtros={datos.filtros} bloqueado={cargando}/></div>
      <form onSubmit={enviarFiltros} className="mb-5 rounded-xl border border-slate-200 bg-slate-50 p-4">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-6">
          <label className="text-xs font-semibold text-slate-600">Desde<input disabled={cargando} type="date" name="desde" value={filtros.desde} onChange={(evento) => setFiltros({ ...filtros, desde: evento.target.value })} className="mt-1 block h-10 w-full rounded-lg border border-slate-300 bg-white px-2 text-sm font-normal disabled:opacity-60"/></label>
          <label className="text-xs font-semibold text-slate-600">Hasta<input disabled={cargando} type="date" name="hasta" value={filtros.hasta} onChange={(evento) => setFiltros({ ...filtros, hasta: evento.target.value })} className="mt-1 block h-10 w-full rounded-lg border border-slate-300 bg-white px-2 text-sm font-normal disabled:opacity-60"/></label>
          <ComboboxFiltro etiqueta="Proveedor" placeholder="Buscar proveedor…" todos="Todos los proveedores" opciones={proveedores} valor={filtros.proveedorId} textoOpcion={(opcion) => (opcion as OpcionProveedor).razonSocial} onSeleccionar={(proveedorId) => setFiltros((actuales) => ({ ...actuales, proveedorId }))} deshabilitado={cargando}/>
          <ComboboxFiltro etiqueta="Producto" placeholder="Buscar producto por nombre o código…" todos="Todos los productos" opciones={productos} valor={filtros.productoId} textoOpcion={(opcion) => { const producto = opcion as OpcionProducto; return `${producto.nombre} (${producto.codigo})`; }} onSeleccionar={(productoId) => setFiltros((actuales) => ({ ...actuales, productoId }))} deshabilitado={cargando}/>
          <label className="text-xs font-semibold text-slate-600">Estado<select disabled={cargando} name="estado" value={filtros.estado} onChange={(evento) => setFiltros({ ...filtros, estado: evento.target.value })} className="mt-1 block h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal disabled:opacity-60"><option value="">Todos los estados</option>{datos.estados.map((estado) => <option key={estado} value={estado}>{estado.replaceAll("_", " ")}</option>)}</select></label>
          <label className="text-xs font-semibold text-slate-600">Moneda<select disabled={cargando} name="moneda" value={filtros.moneda} onChange={(evento) => setFiltros({ ...filtros, moneda: evento.target.value })} className="mt-1 block h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal disabled:opacity-60"><option value="">PEN y USD</option><option value="PEN">PEN</option><option value="USD">USD</option></select></label>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-slate-500">Fechas interpretadas en America/Lima. Proveedor y producto seleccionan órdenes coincidentes; los importes corresponden a cada orden completa. Los pagos son acumulados.</p>
          <div className="flex items-center gap-2">
            <button type="button" onClick={limpiarFiltros} disabled={cargando} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-60">Limpiar</button>
            <button type="submit" disabled={cargando} className="rounded-lg bg-[#123E70] px-4 py-2 text-sm font-semibold text-white hover:bg-[#087EBD] disabled:cursor-not-allowed disabled:opacity-70">Aplicar filtros</button>
          </div>
        </div>
        {datos.rangoInvalido && <p role="status" className="mt-2 text-xs font-medium text-amber-800">El rango de fechas no es válido; se muestra el mes seleccionado en el filtro principal.</p>}
      </form>

      <div className="mb-3 min-h-5" aria-live="polite">
        {cargando && <p className="inline-flex items-center gap-2 text-xs font-medium text-slate-500"><LoaderCircle className="h-4 w-4 animate-spin"/>Actualizando compras…</p>}
        {error && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">{error} Se conservaron los resultados anteriores.</p>}
      </div>

      <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {(["PEN", "USD"] as const).flatMap((moneda) => [
          <article key={`${moneda}-ordenes`} className="rounded-xl border border-slate-200 bg-white p-4"><p className="text-xs font-semibold text-slate-500">Órdenes registradas · {moneda}</p><p className="mt-2 text-2xl font-bold text-[#123E70]">{formatoEntero(datos.resumen[moneda].ordenes)}</p></article>,
          <article key={`${moneda}-ordenado`} className="rounded-xl border border-slate-200 bg-white p-4"><p className="text-xs font-semibold text-slate-500">Importe ordenado · {moneda}</p><p className="mt-2 text-xl font-bold text-[#123E70]">{formatoMoneda(moneda, datos.resumen[moneda].ordenado)}</p></article>,
          <article key={`${moneda}-recibido`} className="rounded-xl border border-slate-200 bg-white p-4"><p className="text-xs font-semibold text-slate-500">Mercadería recibida · {moneda}</p><p className="mt-2 text-xl font-bold text-emerald-700">{formatoMoneda(moneda, datos.resumen[moneda].recibido)}</p></article>,
          <article key={`${moneda}-desembolsado`} className="rounded-xl border border-slate-200 bg-white p-4"><p className="text-xs font-semibold text-slate-500">Desembolsado · {moneda}</p><p className="mt-2 text-xl font-bold text-amber-700">{formatoMoneda(moneda, datos.resumen[moneda].desembolsado)}</p></article>,
        ])}
      </div>

      <div className="mb-5 rounded-xl border border-slate-200 p-4">
        <h3 className="text-sm font-bold text-[#123E70]">Órdenes por estado</h3>
        <p className="mt-1 text-xs text-slate-500">Estados observados en las órdenes que cumplen los filtros.</p>
        {datos.porEstado.length ? <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{datos.porEstado.map(({ estado, cantidad }) => <div key={estado}><div className="mb-1 flex justify-between gap-2 text-xs"><span className="truncate">{estado.replaceAll("_", " ")}</span><b>{cantidad}</b></div><div className="h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-[#123E70]" style={{ width: `${100 * cantidad / maximoEstado}%` }}/></div></div>)}</div> : <p className="mt-3 text-sm text-slate-500">No hay órdenes con estos filtros.</p>}
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-200">
        <table className="w-full min-w-[1240px] text-left text-sm">
          <thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="p-3">Orden</th><th className="p-3">Proveedor</th><th className="p-3">Producto(s)</th><th className="p-3">Fecha</th><th className="p-3">Estado</th><th className="p-3">Moneda</th><th className="p-3 text-right">Ordenado</th><th className="p-3 text-right">Recibido / % valor</th><th className="p-3 text-right">Desembolsado</th></tr></thead>
          <tbody>{datos.compras.map((compra) => <tr key={compra.id} className="border-t border-slate-100"><td className="p-3 font-semibold"><Link className="text-[#123E70] hover:underline" href={`/dashboard/compras/${compra.id}`}>OC-{String(compra.id).padStart(5, "0")}</Link></td><td className="p-3">{compra.proveedor}</td><td className="max-w-64 p-3 text-xs">{compra.productos}</td><td className="whitespace-nowrap p-3">{fechaPeru(compra.fecha)}</td><td className="p-3"><span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">{compra.estado.replaceAll("_", " ")}</span></td><td className="p-3">{compra.moneda}</td><td className="p-3 text-right">{formatoMoneda(compra.moneda, compra.ordenado)}</td><td className="p-3 text-right"><span className="block">{formatoMoneda(compra.moneda, compra.recibido)}</span><span className="text-xs text-slate-500">{compra.porcentajeRecibido.toFixed(1)} % del importe ordenado</span></td><td className="p-3 text-right">{formatoMoneda(compra.moneda, compra.desembolsado)}</td></tr>)}
            {!datos.compras.length && <tr><td colSpan={9} className="p-8 text-center text-sm text-slate-500">No hay órdenes de compra para los filtros seleccionados.</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs text-slate-500">La recepción se calcula una vez por línea (precio unitario × cantidades en recepciones registradas), no por número de recepciones. El desembolso suma únicamente registros de DesembolsoPago asociados; no equivale al monto solicitado ni aprobado.</p>
    </div>
  </SeccionCompras>;
}
