"use client";

import { useEffect, useState } from "react";
import { LoaderCircle, RefreshCw } from "lucide-react";
import DespachoDetalleClient from "./[id]/despacho-detalle-client";
import type { consultarDetalleDespacho } from "@/lib/logistica/despachos";

type DespachoDetalle = NonNullable<Awaited<ReturnType<typeof consultarDetalleDespacho>>>;

export function DetalleDespachoPanel({
  despachoId,
  returnTo,
  esConductor,
  esAlmacen,
  puedeGestionarDevolucion,
  onVolver,
}: {
  despachoId: number | null;
  returnTo: string;
  esConductor: boolean;
  esAlmacen: boolean;
  puedeGestionarDevolucion: boolean;
  onVolver: () => void;
}) {
  const [detalle, setDetalle] = useState<DespachoDetalle | null>(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [intento, setIntento] = useState(0);

  useEffect(() => {
    if (!despachoId) { setDetalle(null); return; }
    const controller = new AbortController();
    setCargando(true);
    setError(null);
    fetch(`/api/logistica/despachos/${despachoId}`, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error(response.status === 404 ? "No se pudo encontrar este despacho." : "No se pudo cargar el detalle.");
        return response.json() as Promise<DespachoDetalle>;
      })
      .then(setDetalle)
      .catch((cause: unknown) => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "No se pudo cargar el detalle."); })
      .finally(() => { if (!controller.signal.aborted) setCargando(false); });
    return () => controller.abort();
  }, [despachoId, intento]);

  if (!despachoId) return <div className="flex min-h-80 flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center"><p className="font-semibold text-slate-800">Selecciona un despacho</p><p className="mt-1 text-sm text-slate-500">El detalle 360° aparecerá en este panel.</p></div>;
  if (cargando) return <div role="status" className="flex min-h-80 items-center justify-center gap-3 rounded-2xl border border-slate-200 bg-white text-sm text-slate-500"><LoaderCircle className="h-5 w-5 animate-spin"/> Cargando detalle del despacho #{despachoId}…</div>;
  if (error || !detalle) return <div className="rounded-2xl border border-rose-200 bg-white p-6"><p role="alert" className="text-sm text-rose-700">{error ?? "No se encontró el despacho."}</p><button type="button" onClick={() => setIntento((value) => value + 1)} className="mt-3 inline-flex items-center gap-2 text-sm font-semibold text-[#123E70]"><RefreshCw className="h-4 w-4"/> Reintentar</button></div>;

  const { conductorId: _conductorId, ...datos } = detalle;
  return <div className="min-w-0 space-y-4">
    <button type="button" onClick={onVolver} className="inline-flex min-h-10 items-center rounded-lg px-3 text-sm font-semibold text-[#123E70] hover:bg-blue-50 lg:hidden">Volver al listado</button>
    <DespachoDetalleClient despacho={datos} esConductor={esConductor} esAlmacen={esAlmacen} puedeGestionarDevolucion={puedeGestionarDevolucion} returnTo={returnTo}/>
  </div>;
}
