"use client";

import { useState } from "react";
import { ArrowLeft, MessageSquarePlus, Plus, Search, Trash2, X } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

export type ConversacionResumen = { id: number; titulo: string; creadaEn: string; actualizadaEn: string };

type Props = {
  conversaciones: ConversacionResumen[];
  activaId: number | null;
  cargando: boolean;
  creando: boolean;
  eliminandoId: number | null;
  compacto?: boolean;
  className?: string;
  onVolver?: () => void;
  terminoBusqueda?: string;
  onBusquedaChange?: (termino: string) => void;
  buscando?: boolean;
  errorBusqueda?: string | null;
  onCrear: () => void;
  onSeleccionar: (id: number) => void;
  onEliminar: (id: number) => Promise<void>;
};

const FECHA = new Intl.DateTimeFormat("es-PE", { day: "2-digit", month: "short", timeZone: "America/Lima" });

export function ListaConversaciones({ conversaciones, activaId, cargando, creando, eliminandoId, onCrear, onSeleccionar, onEliminar, compacto = false, className = "", onVolver, terminoBusqueda = "", onBusquedaChange, buscando = false, errorBusqueda }: Props) {
  const [confirmarId, setConfirmarId] = useState<number | null>(null);
  const conversacionPorEliminar = conversaciones.find((conversacion) => conversacion.id === confirmarId);

  return (
    <>
      <aside className={`flex h-full min-h-0 max-h-full flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm ${className}`}>
        <div className={`flex items-center justify-between gap-2 border-b border-slate-100 ${compacto ? "px-3 py-2" : "p-4"}`}>
          <div className="flex min-w-0 items-center gap-2">{onVolver && <button type="button" onClick={onVolver} aria-label="Volver a la conversación" className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-[#123E70] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"><ArrowLeft className="h-5 w-5" /></button>}<div><h2 className="font-semibold text-[#123E70]">Conversaciones</h2>{!compacto && <p className="mt-0.5 text-xs text-slate-500">Tu historial privado</p>}</div></div>
          <button type="button" onClick={onCrear} disabled={creando || eliminandoId !== null} aria-label="Nueva conversación" className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[#123E70] text-white transition hover:bg-[#087EBD] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 disabled:opacity-50">
            {creando ? <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" /> : <Plus className="h-5 w-5" />}
          </button>
        </div>
        {onBusquedaChange && <div className="px-3 pb-3 pt-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input type="search" value={terminoBusqueda} onChange={(evento) => onBusquedaChange(evento.target.value)} maxLength={120} autoComplete="off" aria-label="Buscar conversaciones por título o mensajes" placeholder="Buscar conversaciones..." className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-9 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-sky-400 focus:bg-white focus:ring-2 focus:ring-sky-100" />
            {terminoBusqueda && <button type="button" onClick={() => onBusquedaChange("")} aria-label="Limpiar búsqueda" title="Limpiar búsqueda" className="absolute right-2 top-1/2 inline-flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-200 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"><X className="h-4 w-4" /></button>}
          </div>
          {errorBusqueda && <p role="alert" className="mt-2 text-xs text-rose-700">{errorBusqueda}</p>}
        </div>}
        <div className="borsuas-content-scroll min-h-0 flex-1 space-y-1 overflow-y-auto overscroll-contain p-2">
          {(cargando || buscando) && <p className="px-3 py-6 text-center text-sm text-slate-400">{buscando ? "Buscando conversaciones..." : "Cargando historial..."}</p>}
          {!cargando && !buscando && conversaciones.length === 0 && terminoBusqueda.trim() && <div className="px-4 py-8 text-center"><Search className="mx-auto h-7 w-7 text-slate-300" /><p className="mt-2 text-sm text-slate-500">No se encontraron conversaciones.</p></div>}
          {!cargando && !buscando && conversaciones.length === 0 && !terminoBusqueda.trim() && <div className="px-4 py-8 text-center"><MessageSquarePlus className="mx-auto h-7 w-7 text-slate-300" /><p className="mt-2 text-sm text-slate-500">Aún no tienes conversaciones.</p><button type="button" onClick={onCrear} disabled={creando} className="mt-3 text-sm font-semibold text-[#087EBD] hover:underline">Crear la primera</button></div>}
          {!cargando && !buscando && conversaciones.map((conversacion) => (
            <div key={conversacion.id} className={`group flex items-center gap-1 rounded-xl border px-2 py-1.5 transition ${activaId === conversacion.id ? "border-sky-200 bg-sky-50" : "border-transparent hover:bg-slate-50"}`}>
              <button type="button" onClick={() => onSeleccionar(conversacion.id)} className="min-w-0 flex-1 rounded-lg px-2 py-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500">
                <span className="block truncate text-sm font-medium text-slate-800">{conversacion.titulo}</span>
                <span className="mt-1 block text-[11px] text-slate-400">{FECHA.format(new Date(conversacion.actualizadaEn))}</span>
              </button>
              <button type="button" onClick={() => setConfirmarId(conversacion.id)} disabled={eliminandoId === conversacion.id} aria-label={`Eliminar ${conversacion.titulo}`} title="Eliminar conversación" className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 opacity-100 transition hover:bg-rose-50 hover:text-rose-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 disabled:opacity-40 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100">
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>
      </aside>

      <AlertDialog open={confirmarId !== null} onOpenChange={(abierto) => { if (!abierto) setConfirmarId(null); }}>
        <AlertDialogContent {...(compacto ? { "data-ia-chat-owned-overlay": "true" } : {})}>
          <AlertDialogHeader>
            <AlertDialogTitle>Eliminar conversación</AlertDialogTitle>
            <AlertDialogDescription>Se eliminarán esta conversación y sus mensajes. Esta acción no se puede deshacer.</AlertDialogDescription>
          </AlertDialogHeader>
          {conversacionPorEliminar && <p className="truncate rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-600">{conversacionPorEliminar.titulo}</p>}
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setConfirmarId(null)}>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={() => { if (confirmarId !== null) void onEliminar(confirmarId); setConfirmarId(null); }} className="bg-rose-600 text-white hover:bg-rose-700">Eliminar</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
