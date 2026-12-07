"use client";

import { useRef, useState } from "react";
import { Download, FileSpreadsheet, LoaderCircle } from "lucide-react";
import { PrevisualizarPdf } from "@/components/documentos/previsualizar-pdf";

type Props = {
  reporte: "resumen" | "ventas" | "compras" | "inventario" | "finanzas" | "logistica";
  mes: string;
  filtros?: Record<string, string>;
  bloqueado?: boolean;
};

const nombres: Record<Props["reporte"], string> = {
  resumen: "general", ventas: "ventas", compras: "compras", inventario: "inventario", finanzas: "gastos-y-finanzas", logistica: "logistica",
};

export function AccionesExportacion({ reporte, mes, filtros = {}, bloqueado = false }: Props) {
  const [cargando, setCargando] = useState<"xlsx" | "pdf" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const ocupado = useRef(false);
  const parametros = new URLSearchParams({ reporte, mes });
  for (const [clave, valor] of Object.entries(filtros)) if (valor) parametros.set(clave, valor);
  const base = `/api/reportes/exportar?${parametros.toString()}`;
  const deshabilitado = bloqueado || cargando !== null;

  async function descargar(formato: "xlsx" | "pdf") {
    if (ocupado.current || bloqueado) return;
    ocupado.current = true;
    setCargando(formato);
    setError(null);
    try {
      const respuesta = await fetch(`${base}&formato=${formato}`, { cache: "no-store", headers: { Accept: formato === "pdf" ? "application/pdf" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" } });
      if (!respuesta.ok) {
        const cuerpo = await respuesta.json().catch(() => null) as { error?: string } | null;
        throw new Error(cuerpo?.error || "No se pudo generar el documento.");
      }
      const blob = await respuesta.blob();
      const url = URL.createObjectURL(blob);
      const enlace = document.createElement("a");
      enlace.href = url;
      enlace.download = `BORSUAS-${nombres[reporte]}-${mes}.${formato}`;
      document.body.appendChild(enlace);
      enlace.click();
      enlace.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (causa) {
      setError(causa instanceof Error ? causa.message : "No se pudo generar el documento.");
    } finally {
      ocupado.current = false;
      setCargando(null);
    }
  }

  const boton = "inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-[#123E70] hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60";
  return <div className="flex flex-wrap items-center justify-end gap-2" aria-busy={cargando !== null}>
    <button type="button" className={boton} disabled={deshabilitado} onClick={() => void descargar("xlsx")}>
      {cargando === "xlsx" ? <LoaderCircle className="h-4 w-4 animate-spin"/> : <FileSpreadsheet className="h-4 w-4"/>} Excel (.xlsx)
    </button>
    <PrevisualizarPdf disabled={deshabilitado} titulo={`Reporte ${reporte} · ${mes}`} src={`${base}&formato=pdf`} nombreArchivo={`BORSUAS-${nombres[reporte]}-${mes}.pdf`} className={boton}>
      Previsualizar PDF
    </PrevisualizarPdf>
    <button type="button" className={boton} disabled={deshabilitado} onClick={() => void descargar("pdf")}>
      {cargando === "pdf" ? <LoaderCircle className="h-4 w-4 animate-spin"/> : <Download className="h-4 w-4"/>} Descargar PDF
    </button>
    {error && <p role="alert" className="basis-full text-right text-xs text-rose-700">{error}</p>}
  </div>;
}
