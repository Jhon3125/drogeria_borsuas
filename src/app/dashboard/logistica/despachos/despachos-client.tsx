"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import DocumentPreview from "@/components/shared/document-preview";
import Link from "next/link";
import {
  ArrowDownToLine,
  ArrowRight,
  CalendarDays,
  CalendarRange,
  CheckCircle2,
  Clock3,
  FileText,
  Image as ImageIcon,
  LayoutDashboard,
  MapPin,
  Package,
  RefreshCw,
  Search,
  Truck,
  Table2,
  UserRound,
  X,
} from "lucide-react";
import { actualizarDespacho, confirmarSalidaDespacho, recibirDevolucionDespacho } from "../actions";
import { DetalleDespachoPanel } from "./detalle-despacho-panel";

type EstadoDespacho = "PENDIENTE" | "SALIDA_CONFIRMADA" | "EN_RUTA" | "ENTREGADO" | "REPROGRAMADO" | "CANCELADO" | string;

type DespachoListado = {
  id: number;
  ventaId: number;
  estado: EstadoDespacho;
  fechaCreacion: string;
  fechaActualizacion: string;
  fechaRuta: string | null;
  fechaProgramacion: string | null;
  importeTotal: number;
  moneda: string;
  cliente: string;
  direccion: string | null;
  rutaId: number | null;
  conductor: string | null;
  vehiculo: string | null;
  productos: { id: number; nombre: string; cantidad: number }[];
  detallesCount: number;
  gestionCompleta: boolean;
  salidaInventarioEn: string | null;
  fechaReprogramacion: string | null;
  entregadoEn: string | null;
  receptor: string | null;
  observacion: string | null;
  devolucionInventarioEn: string | null;
  devolucionMotivo: string | null;
  evidencia: boolean;
};

type Resumen = {
  pendientes: number;
  salidaConfirmada: number;
  enRuta: number;
  entregados: number;
  reprogramados: number;
};

type ModalAccion = "SALIDA" | "RECORRIDO" | "ENTREGAR" | "REPROGRAMAR" | "DEVOLVER" | null;
type VistaDespachos = "monitoreo" | "tabla" | "calendario";

type TipoPreview = {
  titulo: string;
  src: string;
  tipo: "image" | "page";
};

const estadoConfig: Record<string, { label: string; clase: string }> = {
  PENDIENTE: { label: "Pendiente", clase: "bg-blue-50 text-blue-700 ring-blue-200" },
  SALIDA_CONFIRMADA: { label: "Salida confirmada", clase: "bg-indigo-50 text-indigo-700 ring-indigo-200" },
  EN_RUTA: { label: "En ruta", clase: "bg-sky-50 text-sky-700 ring-sky-200" },
  ENTREGADO: { label: "Entregado", clase: "bg-emerald-50 text-emerald-700 ring-emerald-200" },
  REPROGRAMADO: { label: "Reprogramado", clase: "bg-amber-50 text-amber-800 ring-amber-200" },
  CANCELADO: { label: "Cancelado", clase: "bg-rose-50 text-rose-700 ring-rose-200" },
};

function fechaLima(valor: string | null) {
  if (!valor) return "—";
  return new Date(valor).toLocaleDateString("es-PE", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "America/Lima",
  });
}

function fechaHoraLima(valor: string | null) {
  if (!valor) return "—";
  return new Date(valor).toLocaleString("es-PE", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "America/Lima",
  });
}

function fechaFiltroLima(valor: string) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima" }).format(new Date(valor));
}

function diaLogisticoLima(valor: string) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(valor));
}

function importe(valor: number, moneda: string) {
  try {
    return new Intl.NumberFormat("es-PE", {
      style: "currency",
      currency: moneda || "PEN",
      maximumFractionDigits: 2,
    }).format(valor);
  } catch {
    return `${moneda || "PEN"} ${valor.toFixed(2)}`;
  }
}

function BadgeEstado({ estado }: { estado: string }) {
  const config = estadoConfig[estado] ?? {
    label: estado.replaceAll("_", " "),
    clase: "bg-slate-100 text-slate-700 ring-slate-200",
  };
  return (
    <span className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset ${config.clase}`}>
      {config.label}
    </span>
  );
}

function BotonAccion({
  children,
  onClick,
  tono = "azul",
}: {
  children: ReactNode;
  onClick: () => void;
  tono?: "azul" | "verde" | "ambar";
}) {
  const tonos = {
    azul: "border-blue-200 bg-blue-50 text-[#123E70] hover:bg-blue-100",
    verde: "border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100",
    ambar: "border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100",
  };
  return (
    <button type="button" onClick={onClick} className={`inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition ${tonos[tono]}`}>
      {children}
    </button>
  );
}

export default function DespachosClient({
  despachos,
  resumen,
  rol,
  vistaInicial,
  despachoInicial,
  filtrosIniciales,
  mesCalendarioInicial,
}: {
  despachos: DespachoListado[];
  resumen: Resumen;
  rol: "SUPER_ADMIN" | "ADMIN" | "ALMACEN";
  vistaInicial: VistaDespachos;
  despachoInicial: number | null;
  filtrosIniciales: { busqueda: string; estado: string; fecha: string; pagina: number };
  mesCalendarioInicial: string;
}) {
  const [vista, setVista] = useState<VistaDespachos>(vistaInicial);
  const [busqueda, setBusqueda] = useState(filtrosIniciales.busqueda);
  const [estadoFiltro, setEstadoFiltro] = useState(filtrosIniciales.estado);
  const [fechaFiltro, setFechaFiltro] = useState(filtrosIniciales.fecha);
  const [pagina, setPagina] = useState(Math.max(1, filtrosIniciales.pagina));
  const [despachoId, setDespachoId] = useState<number | null>(despachoInicial ?? despachos[0]?.id ?? null);
  const [detalleMovilAbierto, setDetalleMovilAbierto] = useState(false);
  const [mesCalendario, setMesCalendario] = useState(mesCalendarioInicial);
  const [tipoEvento, setTipoEvento] = useState("TODOS");
  const [diaCalendario, setDiaCalendario] = useState<string | null>(null);
  const [detalle, setDetalle] = useState<DespachoListado | null>(null);
  const [seleccionado, setSeleccionado] = useState<DespachoListado | null>(null);
  const [modal, setModal] = useState<ModalAccion>(null);
  const [preview, setPreview] = useState<TipoPreview | null>(null);

  function sincronizarURL(cambios: Record<string, string | null>) {
    const url = new URL(window.location.href);
    for (const [clave, valor] of Object.entries(cambios)) valor ? url.searchParams.set(clave, valor) : url.searchParams.delete(clave);
    window.history.replaceState(null, "", `${url.pathname}${url.search}`);
  }

  function cambiarVista(nueva: VistaDespachos) {
    setVista(nueva);
    sincronizarURL({ vista: nueva });
  }

  const filtrados = useMemo(() => {
    const q = busqueda.trim().toLocaleLowerCase("es-PE");
    return despachos.filter((d) => {
      const coincideTexto = !q || [
        String(d.id),
        String(d.ventaId),
        d.cliente,
        d.direccion ?? "",
        d.conductor ?? "",
        d.vehiculo ?? "",
      ].some((v) => v.toLocaleLowerCase("es-PE").includes(q));
      const coincideEstado = estadoFiltro === "TODOS" || d.estado === estadoFiltro;
      const fechaBase = d.fechaRuta ?? d.fechaCreacion;
      const coincideFecha = !fechaFiltro || fechaFiltroLima(fechaBase) === fechaFiltro;
      return coincideTexto && coincideEstado && coincideFecha;
    });
  }, [despachos, busqueda, estadoFiltro, fechaFiltro]);

  const paginasTotales = Math.max(1, Math.ceil(filtrados.length / 25));
  const paginaActual = Math.min(pagina, paginasTotales);
  const despachosPagina = filtrados.slice((paginaActual - 1) * 25, paginaActual * 25);
  useEffect(() => {
    if (despachoId && filtrados.some((item) => item.id === despachoId)) return;
    const siguiente = filtrados[0]?.id ?? null;
    setDespachoId(siguiente);
    sincronizarURL({ despacho: siguiente ? String(siguiente) : null });
  }, [filtrados, despachoId]);

  const queryAccion = () => {
    const params = new URLSearchParams();
    params.set("vista", vista);
    if (despachoId) params.set("despacho", String(despachoId));
    if (busqueda) params.set("busqueda", busqueda);
    if (estadoFiltro !== "TODOS") params.set("estado", estadoFiltro);
    if (fechaFiltro) params.set("fecha", fechaFiltro);
    if (vista === "tabla") params.set("pagina", String(paginaActual));
    return `/dashboard/logistica/despachos?${params.toString()}`;
  };

  const eventosCalendario = useMemo(() => filtrados.flatMap((despacho) => {
    const eventos: { id: string; despachoId: number; fecha: string; dia: string; tipo: string; titulo: string; cliente: string; estado: string; hora: boolean }[] = [];
    if (despacho.fechaProgramacion) eventos.push({ id: `${despacho.id}-programacion`, despachoId: despacho.id, fecha: despacho.fechaProgramacion, dia: diaLogisticoLima(despacho.fechaProgramacion), tipo: "PROGRAMACION", titulo: "Ruta programada", cliente: despacho.cliente, estado: despacho.estado, hora: false });
    if (despacho.fechaReprogramacion) eventos.push({ id: `${despacho.id}-reprogramacion`, despachoId: despacho.id, fecha: despacho.fechaReprogramacion, dia: diaLogisticoLima(despacho.fechaReprogramacion), tipo: "REPROGRAMACION", titulo: "Despacho reprogramado", cliente: despacho.cliente, estado: despacho.estado, hora: true });
    if (despacho.salidaInventarioEn) eventos.push({ id: `${despacho.id}-salida`, despachoId: despacho.id, fecha: despacho.salidaInventarioEn, dia: diaLogisticoLima(despacho.salidaInventarioEn), tipo: "SALIDA", titulo: "Salida física", cliente: despacho.cliente, estado: despacho.estado, hora: true });
    if (despacho.entregadoEn) eventos.push({ id: `${despacho.id}-entrega`, despachoId: despacho.id, fecha: despacho.entregadoEn, dia: diaLogisticoLima(despacho.entregadoEn), tipo: "ENTREGA", titulo: "Entrega confirmada", cliente: despacho.cliente, estado: despacho.estado, hora: true });
    return eventos;
  }).filter((evento) => evento.dia.slice(0, 7) === mesCalendario && (tipoEvento === "TODOS" || evento.tipo === tipoEvento)), [filtrados, mesCalendario, tipoEvento]);
  const [anioCalendario, numeroMesCalendario] = mesCalendario.split("-").map(Number);
  const diasMes = new Date(Date.UTC(anioCalendario, numeroMesCalendario, 0)).getUTCDate();
  const inicioSemana = new Date(Date.UTC(anioCalendario, numeroMesCalendario - 1, 1)).getUTCDay();
  const celdasCalendario = Array.from({ length: 42 }, (_, indice) => {
    const dia = indice - inicioSemana + 1;
    return dia > 0 && dia <= diasMes ? `${mesCalendario}-${String(dia).padStart(2, "0")}` : null;
  });
  const formatoMesCalendario = new Intl.DateTimeFormat("es-PE", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(anioCalendario, numeroMesCalendario - 1, 1)));

  function abrirModal(accion: Exclude<ModalAccion, null>, despacho: DespachoListado) {
    setSeleccionado(despacho);
    setDetalle(null);
    setModal(accion);
  }

  function cerrarModal() {
    setModal(null);
    setSeleccionado(null);
  }

  function acciones(d: DespachoListado) {
    if (!d.gestionCompleta) return null;
    if (d.estado === "PENDIENTE" && ["ALMACEN", "ADMIN", "SUPER_ADMIN"].includes(rol)) {
      return <BotonAccion onClick={() => abrirModal("SALIDA", d)}><ArrowDownToLine className="h-3.5 w-3.5" /> Confirmar salida</BotonAccion>;
    }
    if (["SALIDA_CONFIRMADA", "EN_RUTA"].includes(d.estado) && ["ALMACEN", "ADMIN", "SUPER_ADMIN"].includes(rol)) {
      return <BotonAccion tono="ambar" onClick={() => abrirModal("REPROGRAMAR", d)}><RefreshCw className="h-3.5 w-3.5" /> Reprogramar</BotonAccion>;
    }
    if (d.estado === "REPROGRAMADO" && d.salidaInventarioEn && !d.devolucionInventarioEn && ["ALMACEN", "ADMIN", "SUPER_ADMIN"].includes(rol)) {
      return <BotonAccion tono="ambar" onClick={() => abrirModal("DEVOLVER", d)}><Package className="h-3.5 w-3.5" /> Registrar devolución</BotonAccion>;
    }
    return null;
  }

  return (
    <main className="mx-auto max-w-[1500px] space-y-6 pb-10">
      <header className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-sm text-slate-500">Logística / Entregas</p>
          <h1 className="mt-1 text-3xl font-bold tracking-tight text-[#123E70]">Despachos</h1>
          <p className="mt-1 text-sm text-slate-500">Supervisa las entregas, controla sus estados y consulta la trazabilidad de cada pedido.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/dashboard/logistica/panel" className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50">Panel logístico <ArrowRight className="h-4 w-4" /></Link>
          <Link href="/dashboard/logistica/movimientos" className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50">Movimientos por lote <ArrowRight className="h-4 w-4" /></Link>
        </div>
      </header>

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <Kpi titulo="Pendientes" valor={resumen.pendientes} nota="Esperando salida a ruta" icono={<Clock3 className="h-5 w-5" />} color="border-t-blue-500" />
        <Kpi titulo="Salida confirmada" valor={resumen.salidaConfirmada} nota="Mercadería entregada al conductor" icono={<ArrowDownToLine className="h-5 w-5" />} color="border-t-indigo-500" />
        <Kpi titulo="En ruta" valor={resumen.enRuta} nota="Pedidos en distribución" icono={<Truck className="h-5 w-5" />} color="border-t-sky-500" />
        <Kpi titulo="Entregados" valor={resumen.entregados} nota="Entregas completadas" icono={<CheckCircle2 className="h-5 w-5" />} color="border-t-emerald-500" />
        <Kpi titulo="Reprogramados" valor={resumen.reprogramados} nota="Pendientes de nueva programación" icono={<RefreshCw className="h-5 w-5" />} color="border-t-amber-500" />
      </section>

      <nav aria-label="Vistas de despachos" className="flex gap-2 overflow-x-auto rounded-xl border border-slate-200 bg-white p-2">
        {([
          ["monitoreo", "Monitoreo", LayoutDashboard],
          ["tabla", "Tabla", Table2],
          ["calendario", "Calendario", CalendarRange],
        ] as const).map(([id, label, Icon]) => <button key={id} type="button" aria-pressed={vista === id} onClick={() => cambiarVista(id)} className={`inline-flex min-h-10 shrink-0 items-center gap-2 rounded-lg px-4 text-sm font-semibold transition ${vista === id ? "bg-[#123E70] text-white" : "text-slate-600 hover:bg-slate-100"}`}><Icon className="h-4 w-4"/>{label}</button>)}
      </nav>

      <section hidden={vista === "tabla"} className="grid gap-2 rounded-xl border border-slate-200 bg-white p-3 sm:grid-cols-[minmax(220px,1fr)_190px_210px]">
        <label className="relative block"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"/><input value={busqueda} onChange={(e) => { setBusqueda(e.target.value); setPagina(1); sincronizarURL({ busqueda: e.target.value || null, pagina: "1" }); }} placeholder="Buscar código, venta, cliente, conductor o vehículo" className="h-10 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-sm outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100"/></label>
        <label className="relative block"><CalendarDays className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"/><input type="date" value={fechaFiltro} onChange={(e) => { setFechaFiltro(e.target.value); setPagina(1); sincronizarURL({ fecha: e.target.value || null, pagina: "1" }); }} className="h-10 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-sm text-slate-700" aria-label="Filtrar por fecha de ruta"/></label>
        <select value={estadoFiltro} onChange={(e) => { setEstadoFiltro(e.target.value); setPagina(1); sincronizarURL({ estado: e.target.value === "TODOS" ? null : e.target.value, pagina: "1" }); }} className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700" aria-label="Filtrar por estado">
          <option value="TODOS">Todos los estados</option><option value="PENDIENTE">Pendientes</option><option value="SALIDA_CONFIRMADA">Salida confirmada</option><option value="EN_RUTA">En ruta</option><option value="ENTREGADO">Entregados</option><option value="REPROGRAMADO">Reprogramados</option><option value="CANCELADO">Cancelados</option>
        </select>
      </section>

      <section hidden={vista !== "tabla"} className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-col gap-4 border-b border-slate-200 p-4 lg:flex-row lg:items-center lg:justify-between lg:p-5">
          <div>
            <h2 className="text-lg font-bold text-slate-900">Registro de despachos</h2>
            <p className="mt-1 text-sm text-slate-500">Consulta y administra los despachos registrados.</p>
          </div>
          <div className="grid gap-2 sm:grid-cols-2 lg:flex">
            <label className="relative block">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input value={busqueda} onChange={(e) => { setBusqueda(e.target.value); setPagina(1); sincronizarURL({ busqueda: e.target.value || null, pagina: "1" }); }} placeholder="Buscar despacho, cliente, conductor, vehículo..." className="h-10 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-sm outline-none transition focus:border-blue-400 focus:ring-2 focus:ring-blue-100 lg:w-72" />
            </label>
            <label className="relative block">
              <CalendarDays className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input type="date" value={fechaFiltro} onChange={(e) => { setFechaFiltro(e.target.value); setPagina(1); sincronizarURL({ fecha: e.target.value || null, pagina: "1" }); }} className="h-10 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-sm text-slate-700 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100" aria-label="Filtrar por fecha de ruta" />
            </label>
            <select value={estadoFiltro} onChange={(e) => { setEstadoFiltro(e.target.value); setPagina(1); sincronizarURL({ estado: e.target.value === "TODOS" ? null : e.target.value, pagina: "1" }); }} className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100" aria-label="Filtrar por estado">
              <option value="TODOS">Todos los estados</option>
              <option value="PENDIENTE">Pendientes</option>
              <option value="SALIDA_CONFIRMADA">Salida confirmada</option>
              <option value="EN_RUTA">En ruta</option>
              <option value="ENTREGADO">Entregados</option>
              <option value="REPROGRAMADO">Reprogramados</option>
              <option value="CANCELADO">Cancelados</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[1050px] text-left text-sm">
            <thead className="bg-slate-50 text-[11px] font-bold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-5 py-3">Despacho / venta</th>
                <th className="px-4 py-3">Cliente</th>
                <th className="px-4 py-3">Conductor / vehículo</th>
                <th className="px-4 py-3">Fecha</th>
                <th className="px-4 py-3">Importe</th>
                <th className="px-4 py-3">Estado</th>
                <th className="px-5 py-3 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {despachosPagina.map((d) => (
                <tr key={d.id} className="transition hover:bg-slate-50/80">
                  <td className="px-5 py-4">
                    <p className="font-bold text-[#123E70]">Despacho #{d.id}</p>
                    <p className="mt-0.5 text-xs text-slate-500">Venta #{d.ventaId}{d.rutaId ? ` · Ruta #${d.rutaId}` : " · Sin ruta"}</p>
                  </td>
                  <td className="max-w-[220px] px-4 py-4">
                    <p className="truncate font-semibold text-slate-800">{d.cliente}</p>
                    <p className="mt-0.5 truncate text-xs text-slate-500">{d.direccion || "Sin dirección registrada"}</p>
                  </td>
                  <td className="px-4 py-4">
                    <p className="flex items-center gap-1.5 text-slate-700"><UserRound className="h-3.5 w-3.5 text-slate-400" />{d.conductor || "Sin asignar"}</p>
                    <p className="mt-1 flex items-center gap-1.5 text-xs text-slate-500"><Truck className="h-3.5 w-3.5 text-slate-400" />{d.vehiculo || "Sin vehículo"}</p>
                  </td>
                  <td className="whitespace-nowrap px-4 py-4 text-slate-600">{fechaLima(d.fechaRuta ?? d.fechaCreacion)}</td>
                  <td className="whitespace-nowrap px-4 py-4 font-semibold tabular-nums text-slate-800">{importe(d.importeTotal, d.moneda)}</td>
                  <td className="px-4 py-4"><BadgeEstado estado={d.estado} /></td>
                  <td className="px-5 py-4">
                    <div className="flex min-w-[155px] flex-col items-end gap-2">
                    {acciones(d)}
                    <button type="button" onClick={() => setDetalle(d)} className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">Vista rápida</button>
                    <Link
                      href={`/dashboard/logistica/despachos/${d.id}`}
                      className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-[#123E70] hover:bg-blue-50"
                    >
                      Ver despacho <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                    </div>
                  </td>
                </tr>
              ))}
              {!filtrados.length && (
                <tr><td colSpan={7} className="px-6 py-14 text-center">
                  <Package className="mx-auto h-9 w-9 text-slate-300" />
                  <p className="mt-3 font-semibold text-slate-700">No se encontraron despachos</p>
                  <p className="mt-1 text-sm text-slate-500">Prueba cambiando los filtros o el término de búsqueda.</p>
                </td></tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="flex flex-col gap-2 border-t border-slate-100 px-5 py-3 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between">
          <span>Mostrando {despachosPagina.length} de {filtrados.length} filtrados ({despachos.length} recientes).</span>
          <div className="flex items-center gap-2"><button type="button" disabled={paginaActual <= 1} onClick={() => { const siguiente = paginaActual - 1; setPagina(siguiente); sincronizarURL({ pagina: String(siguiente) }); }} className="rounded border px-2 py-1 disabled:opacity-40">Anterior</button><span>Página {paginaActual} de {paginasTotales}</span><button type="button" disabled={paginaActual >= paginasTotales} onClick={() => { const siguiente = paginaActual + 1; setPagina(siguiente); sincronizarURL({ pagina: String(siguiente) }); }} className="rounded border px-2 py-1 disabled:opacity-40">Siguiente</button></div>
        </div>
      </section>

      {vista === "monitoreo" && <section className="grid min-w-0 gap-4 lg:grid-cols-[minmax(290px,350px)_minmax(0,1fr)]">
        <aside className={`${detalleMovilAbierto ? "hidden" : "flex"} min-h-0 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm lg:flex lg:h-[calc(100vh-300px)] lg:min-h-[560px]`}>
          <div className="border-b border-slate-200 p-4"><div className="flex items-center justify-between gap-2"><div><h2 className="font-bold text-[#123E70]">Despachos</h2><p className="text-xs text-slate-500">{filtrados.length} resultados · últimos {despachos.length} registros</p></div><RefreshCw className="h-4 w-4 text-slate-400" aria-hidden="true"/></div></div>
          <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-2">
            {filtrados.map((d) => <button key={d.id} type="button" onClick={() => { setDespachoId(d.id); setDetalleMovilAbierto(true); sincronizarURL({ vista: "monitoreo", despacho: String(d.id) }); }} aria-current={despachoId === d.id ? "true" : undefined} className={`w-full rounded-xl border p-3 text-left transition ${despachoId === d.id ? "border-sky-300 bg-sky-50 ring-1 ring-sky-200" : "border-slate-200 hover:bg-slate-50"}`}>
              <div className="flex items-start justify-between gap-2"><span className="font-bold text-[#123E70]">DES-{String(d.id).padStart(5, "0")}</span><BadgeEstado estado={d.estado}/></div>
              <p className="mt-2 truncate text-sm font-semibold text-slate-800">{d.cliente}</p><p className="mt-1 truncate text-xs text-slate-500">{d.direccion || "Sin dirección registrada"}</p>
              <div className="mt-3 grid grid-cols-2 gap-x-2 gap-y-1 text-[11px] text-slate-500"><span>{fechaLima(d.fechaRuta ?? d.fechaCreacion)}</span><span className="truncate">{d.conductor ?? "Sin conductor"}</span><span>Venta #{d.ventaId}</span><span className="truncate">{d.vehiculo ?? "Sin vehículo"}</span></div>
            </button>)}
            {!filtrados.length && <div className="px-4 py-12 text-center"><Package className="mx-auto h-8 w-8 text-slate-300"/><p className="mt-3 text-sm font-semibold text-slate-700">No hay despachos con estos filtros</p><p className="mt-1 text-xs text-slate-500">Prueba otra búsqueda o estado.</p></div>}
          </div>
        </aside>
        <div className={`${detalleMovilAbierto ? "block" : "hidden"} min-w-0 lg:block lg:h-[calc(100vh-300px)] lg:min-h-[560px] lg:overflow-y-auto lg:pr-1`}>
          <DetalleDespachoPanel despachoId={despachoId} returnTo={queryAccion()} esConductor={false} esAlmacen={true} puedeGestionarDevolucion={true} onVolver={() => setDetalleMovilAbierto(false)}/>
        </div>
      </section>}

      {vista === "calendario" && <section className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Agenda logística</p><h2 className="mt-1 text-xl font-bold capitalize text-[#123E70]">{formatoMesCalendario}</h2></div><div className="flex items-center gap-2"><button type="button" onClick={() => { const date = new Date(Date.UTC(anioCalendario, numeroMesCalendario - 2, 1)); setMesCalendario(`${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`); setDiaCalendario(null); }} className="rounded-lg border px-3 py-2 text-sm" aria-label="Mes anterior">‹</button><button type="button" onClick={() => { const date = new Date(Date.UTC(anioCalendario, numeroMesCalendario, 1)); setMesCalendario(`${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`); setDiaCalendario(null); }} className="rounded-lg border px-3 py-2 text-sm" aria-label="Mes siguiente">›</button><select value={tipoEvento} onChange={(e) => setTipoEvento(e.target.value)} className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm" aria-label="Filtrar por tipo de evento"><option value="TODOS">Todos los eventos</option><option value="PROGRAMACION">Programación</option><option value="REPROGRAMACION">Reprogramación</option><option value="SALIDA">Salida física</option><option value="ENTREGA">Entrega</option></select></div></div>
          <div className="mt-4 flex flex-wrap gap-3 text-[11px] text-slate-600"><span><i className="mr-1 inline-block h-2.5 w-2.5 rounded-full bg-blue-600"/>Programación</span><span><i className="mr-1 inline-block h-2.5 w-2.5 rounded-full bg-amber-500"/>Reprogramación</span><span><i className="mr-1 inline-block h-2.5 w-2.5 rounded-full bg-indigo-600"/>Salida física</span><span><i className="mr-1 inline-block h-2.5 w-2.5 rounded-full bg-emerald-600"/>Entrega confirmada</span></div>
          <div className="mt-4 grid grid-cols-7 gap-1 text-center text-[11px] font-semibold uppercase text-slate-500">{["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"].map((dia) => <span key={dia} className="py-2">{dia}</span>)}</div>
          <div className="grid grid-cols-7 gap-1">{celdasCalendario.map((fecha, index) => {
            if (!fecha) return <div key={`vacio-${index}`} className="min-h-20 rounded-lg bg-slate-50/70 sm:min-h-24"/>;
            const eventosDia = eventosCalendario.filter((evento) => evento.dia === fecha);
            const actual = diaCalendario === fecha;
            return <button key={fecha} type="button" onClick={() => setDiaCalendario(fecha)} aria-pressed={actual} className={`min-h-20 min-w-0 rounded-lg border p-1.5 text-left transition sm:min-h-24 sm:p-2 ${actual ? "border-sky-400 bg-sky-50 ring-1 ring-sky-200" : "border-slate-100 hover:bg-slate-50"}`}><span className="text-xs font-semibold text-slate-700">{Number(fecha.slice(-2))}</span><span className="mt-1 block space-y-1">{eventosDia.slice(0, 2).map((evento) => <span key={evento.id} className={`block truncate rounded px-1 py-0.5 text-[9px] font-medium ${evento.tipo === "ENTREGA" ? "bg-emerald-100 text-emerald-800" : evento.tipo === "SALIDA" ? "bg-indigo-100 text-indigo-800" : evento.tipo === "REPROGRAMACION" ? "bg-amber-100 text-amber-800" : "bg-blue-100 text-blue-800"}`}>{evento.titulo} · #{evento.despachoId}</span>)}{eventosDia.length > 2 && <span className="block text-[9px] text-slate-500">+{eventosDia.length - 2} más</span>}</span></button>;
          })}</div>
        </div>
        <aside className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><h3 className="font-bold text-[#123E70]">{diaCalendario ? `Eventos · ${diaCalendario}` : "Eventos del mes"}</h3><p className="mt-1 text-xs text-slate-500">{eventosCalendario.length} eventos logísticos registrados</p><div className="mt-3 max-h-[65vh] space-y-2 overflow-y-auto">{eventosCalendario.filter((evento) => !diaCalendario || evento.dia === diaCalendario).map((evento) => <article key={evento.id} className="rounded-xl border border-slate-200 p-3"><p className="text-[11px] text-slate-500">{evento.dia}{evento.hora ? ` · ${new Intl.DateTimeFormat("es-PE", { timeStyle: "short", timeZone: "America/Lima" }).format(new Date(evento.fecha))}` : ""}</p><p className="mt-1 text-sm font-semibold text-slate-800">{evento.titulo} · DES-{String(evento.despachoId).padStart(5, "0")}</p><p className="mt-1 truncate text-xs text-slate-500">{evento.cliente} · {evento.estado.replaceAll("_", " ")}</p><button type="button" onClick={() => { setDespachoId(evento.despachoId); setDetalleMovilAbierto(true); cambiarVista("monitoreo"); sincronizarURL({ despacho: String(evento.despachoId) }); }} className="mt-2 text-xs font-semibold text-[#087EBD] hover:underline">Abrir en monitoreo</button></article>)}{eventosCalendario.filter((evento) => !diaCalendario || evento.dia === diaCalendario).length === 0 && <p className="rounded-xl bg-slate-50 p-4 text-sm text-slate-500">No hay eventos logísticos en este día.</p>}</div></aside>
      </section>}

      {vista === "tabla" && detalle && (
        <>
          <button type="button" aria-label="Cerrar resumen" onClick={() => setDetalle(null)} className="fixed inset-0 z-40 cursor-default bg-slate-950/45 backdrop-blur-[2px]" />
          <aside className="fixed inset-y-0 right-0 z-50 flex w-full max-w-xl flex-col bg-white shadow-2xl">
            <div className="border-b border-slate-200 p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Logística / Despachos</p>
                  <h2 className="mt-1 text-2xl font-bold text-[#123E70]">Despacho #{detalle.id}</h2>
                  <p className="mt-1 text-sm text-slate-500">Venta #{detalle.ventaId}</p>
                </div>
                <button type="button" onClick={() => setDetalle(null)} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" aria-label="Cerrar"><X className="h-5 w-5" /></button>
              </div>
              <div className="mt-3"><BadgeEstado estado={detalle.estado} /></div>
            </div>
            <div className="flex-1 space-y-5 overflow-y-auto p-5">
              <div className="grid grid-cols-2 gap-3">
                <Dato icono={<CalendarDays />} etiqueta="Fecha programada" valor={fechaLima(detalle.fechaRuta)} />
                <Dato icono={<Truck />} etiqueta="Vehículo" valor={detalle.vehiculo || "Sin asignar"} />
                <Dato icono={<UserRound />} etiqueta="Conductor" valor={detalle.conductor || "Sin asignar"} ancho />
              </div>
              <section>
                <h3 className="mb-2 text-sm font-bold text-slate-900">Cliente y destino</h3>
                <div className="rounded-xl border border-slate-200 p-4">
                  <p className="font-semibold text-slate-900">{detalle.cliente}</p>
                  <p className="mt-2 flex items-start gap-2 text-sm text-slate-600"><MapPin className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />{detalle.direccion || "No se registró una dirección de entrega."}</p>
                </div>
              </section>
              <section>
                <div className="mb-2 flex items-center justify-between"><h3 className="text-sm font-bold text-slate-900">Productos del pedido</h3><span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-600">{detalle.productos.length} productos</span></div>
                <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                  {detalle.productos.map((p) => <div key={p.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm"><span className="font-medium text-slate-700">{p.nombre}</span><span className="shrink-0 font-bold text-slate-900">× {p.cantidad}</span></div>)}
                </div>
                <p className="mt-2 text-right text-sm font-bold text-[#123E70]">Total: {importe(detalle.importeTotal, detalle.moneda)}</p>
              </section>
              <section className="space-y-2">
                <h3 className="text-sm font-bold text-slate-900">Trazabilidad</h3>
                <div className="rounded-xl bg-slate-50 p-4 text-sm">
                  <p><span className="text-slate-500">Salida de inventario:</span> <strong>{fechaHoraLima(detalle.salidaInventarioEn)}</strong></p>
                  <p className="mt-2"><span className="text-slate-500">Entregado:</span> <strong>{fechaHoraLima(detalle.entregadoEn)}</strong></p>
                  {detalle.receptor && <p className="mt-2"><span className="text-slate-500">Recibido por:</span> <strong>{detalle.receptor}</strong></p>}
                  {detalle.observacion && <p className="mt-2"><span className="text-slate-500">Observación:</span> {detalle.observacion}</p>}
                  {detalle.devolucionInventarioEn && <p className="mt-2 text-emerald-700"><strong>Devolución recibida:</strong> {fechaHoraLima(detalle.devolucionInventarioEn)}{detalle.devolucionMotivo ? ` · ${detalle.devolucionMotivo}` : ""}</p>}
                </div>
              </section>
              <div className="flex flex-wrap gap-2">
                {detalle.evidencia && (
                  <button
                    type="button"
                    onClick={() =>
                      setPreview({
                        titulo: `Fotografía del despacho #${detalle.id}`,
                        src: `/dashboard/logistica/despachos/${detalle.id}/foto`,
                        tipo: "image",
                      })
                    }
                    className="inline-flex items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-sm font-semibold text-[#123E70] hover:bg-blue-100"
                  >
                    <ImageIcon className="h-4 w-4" />
                    Ver fotografía
                  </button>
                )}

                {detalle.estado === "ENTREGADO" && (
                  <button
                    type="button"
                    onClick={() =>
                      setPreview({
                        titulo: `Comprobante del despacho #${detalle.id}`,
                        src: `/documentos/despachos/${detalle.id}`,
                        tipo: "page",
                      })
                    }
                    className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <FileText className="h-4 w-4" />
                    Comprobante
                  </button>
                )}
              </div>
              {!detalle.gestionCompleta && <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">Este despacho es parcial o no tiene hoja de ruta. Su gestión continúa en el flujo específico correspondiente.</p>}
            </div>
            <div className="border-t border-slate-200 p-4">
              <div className="flex flex-wrap gap-2">{acciones(detalle)}</div>
            </div>
          </aside>
        </>
      )}

      {vista === "tabla" && modal && seleccionado && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center overflow-y-auto bg-slate-950/55 p-4 backdrop-blur-[2px]">
          <section role="dialog" aria-modal="true" aria-labelledby="modal-despacho-titulo" className="my-auto w-full max-w-lg overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex items-start justify-between border-b border-slate-100 p-5">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Despacho #{seleccionado.id}</p>
                <h2 id="modal-despacho-titulo" className="mt-1 text-xl font-bold text-[#123E70]">{tituloModal(modal)}</h2>
                <p className="mt-1 text-sm text-slate-500">{seleccionado.cliente} · Venta #{seleccionado.ventaId}</p>
              </div>
              <button type="button" onClick={cerrarModal} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" aria-label="Cerrar"><X className="h-5 w-5" /></button>
            </div>

            {modal === "SALIDA" && (
              <form action={confirmarSalidaDespacho} className="space-y-4 p-5">
                <input type="hidden" name="id" value={seleccionado.id} />
                <input type="hidden" name="returnTo" value={queryAccion()} />
                <div className="rounded-xl border border-blue-100 bg-blue-50 p-4 text-sm text-blue-900">
                  <p className="font-semibold">Confirmar salida a ruta</p>
                  <p className="mt-1">Al continuar se descontarán las cantidades asignadas de sus lotes y se registrará el movimiento de salida. Esta operación se realiza una sola vez.</p>
                </div>
                <div className="flex justify-end gap-2"><button type="button" onClick={cerrarModal} className="rounded-lg border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700">Cancelar</button><button className="rounded-lg bg-[#123E70] px-4 py-2.5 text-sm font-semibold text-white">Confirmar salida física</button></div>
              </form>
            )}

            {modal === "ENTREGAR" && (
              <form action={actualizarDespacho} className="space-y-4 p-5">
                <input type="hidden" name="id" value={seleccionado.id} />
                <input type="hidden" name="returnTo" value={queryAccion()} />
                <label className="block text-sm font-semibold text-slate-700">Nombre de quien recibe<input required name="receptor" maxLength={120} placeholder="Nombre y apellido" className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 px-3 font-normal outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100" /></label>
                <label className="block text-sm font-semibold text-slate-700">Fotografía de entrega<input required name="foto" type="file" accept="image/jpeg,image/png,image/webp" capture="environment" className="mt-1 block min-h-11 w-full rounded-lg border border-slate-300 p-2 text-sm font-normal file:mr-3 file:rounded-md file:border-0 file:bg-blue-50 file:px-3 file:py-2 file:font-semibold file:text-[#123E70]" /><span className="mt-1 block text-xs font-normal text-slate-500">JPG, PNG o WEBP · máximo 3 MB.</span></label>
                <label className="block text-sm font-semibold text-slate-700">Observación (opcional)<textarea name="observacion" maxLength={500} rows={3} placeholder="Observación de la entrega" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-normal outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100" /></label>
                <div className="flex justify-end gap-2"><button type="button" onClick={cerrarModal} className="rounded-lg border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700">Cancelar</button><button name="estado" value="ENTREGADO" className="rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white">Confirmar entrega</button></div>
              </form>
            )}

            {modal === "REPROGRAMAR" && (
              <form action={actualizarDespacho} className="space-y-4 p-5">
                <input type="hidden" name="id" value={seleccionado.id} /><input type="hidden" name="estado" value="REPROGRAMADO" /><input type="hidden" name="returnTo" value={queryAccion()} />
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">La salida de inventario se mantendrá registrada. Almacén deberá confirmar la recepción física antes de volver a programar esta venta.</div>
                <label className="block text-sm font-semibold text-slate-700">Motivo de reprogramación<textarea required name="observacion" maxLength={500} rows={4} placeholder="Describe por qué no se pudo completar la entrega" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-normal outline-none focus:border-amber-400 focus:ring-2 focus:ring-amber-100" /></label>
                <div className="flex justify-end gap-2"><button type="button" onClick={cerrarModal} className="rounded-lg border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700">Cancelar</button><button className="rounded-lg bg-amber-700 px-4 py-2.5 text-sm font-semibold text-white">Confirmar reprogramación</button></div>
              </form>
            )}

            {modal === "DEVOLVER" && (
              <form action={recibirDevolucionDespacho} className="space-y-4 p-5">
                <input type="hidden" name="id" value={seleccionado.id} />
                <input type="hidden" name="returnTo" value={queryAccion()} />
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">Esta operación reintegrará las unidades al mismo lote. Confirma únicamente después de recibir y revisar físicamente toda la mercadería.</div>
                <label className="block text-sm font-semibold text-slate-700">Motivo y comprobación de devolución<textarea required name="motivo" maxLength={500} rows={3} placeholder="Describe la recepción y revisión de los productos" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-normal outline-none focus:border-amber-400 focus:ring-2 focus:ring-amber-100" /></label>
                <label className="flex items-start gap-2 text-sm text-slate-700"><input required type="checkbox" name="inspeccion" value="confirmada" className="mt-0.5 h-4 w-4 rounded border-slate-300" /><span>Confirmo que Almacén recibió la totalidad y verificó lote, cantidad, integridad, conservación y vencimiento.</span></label>
                <div className="flex justify-end gap-2"><button type="button" onClick={cerrarModal} className="rounded-lg border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700">Cancelar</button><button className="rounded-lg bg-amber-700 px-4 py-2.5 text-sm font-semibold text-white">Confirmar reintegro</button></div>
              </form>
            )}
          </section>
        </div>
      )}

      {vista === "tabla" && <DocumentPreview
        open={preview !== null}
        onClose={() => setPreview(null)}
        title={preview?.titulo ?? ""}
        src={preview?.src ?? ""}
        type={preview?.tipo ?? "image"}
      />}

    </main>
  );
}

function Kpi({
  titulo,
  valor,
  nota,
  icono,
  color,
}: {
  titulo: string;
  valor: number;
  nota: string;
  icono: ReactNode;
  color: string;
}) {
  return (
    <article className={`rounded-xl border border-slate-200 border-t-4 ${color} bg-white p-4 shadow-sm`}>
      <div className="flex items-start justify-between gap-3">
        <div><p className="text-sm font-medium text-slate-500">{titulo}</p><p className="mt-2 text-3xl font-bold tabular-nums text-[#123E70]">{valor}</p><p className="mt-1 text-xs text-slate-500">{nota}</p></div>
        <span className="rounded-xl bg-slate-50 p-3 text-[#123E70]">{icono}</span>
      </div>
    </article>
  );
}

function Dato({
  icono,
  etiqueta,
  valor,
  ancho = false,
}: {
  icono: ReactNode;
  etiqueta: string;
  valor: string;
  ancho?: boolean;
}) {
  return (
    <div className={`rounded-xl bg-slate-50 p-3 ${ancho ? "col-span-2" : ""}`}>
      <span className="text-slate-400">{icono}</span><p className="mt-2 text-xs text-slate-500">{etiqueta}</p><p className="mt-0.5 break-words text-sm font-semibold text-slate-800">{valor}</p>
    </div>
  );
}

function tituloModal(modal: Exclude<ModalAccion, null>) {
  const titulos = {
    SALIDA: "Confirmar salida física",
    RECORRIDO: "Iniciar recorrido",
    ENTREGAR: "Confirmar entrega",
    REPROGRAMAR: "Reprogramar entrega",
    DEVOLVER: "Registrar devolución",
  };
  return titulos[modal];
}
