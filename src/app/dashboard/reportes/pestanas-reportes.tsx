"use client";

import { createContext, useContext, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { BarChart3, ChartNoAxesCombined, Package, ReceiptText, ShoppingCart, Truck } from "lucide-react";

const pestanas = [
  { id: "resumen", nombre: "Resumen general", icono: ChartNoAxesCombined },
  { id: "ventas", nombre: "Ventas", icono: ShoppingCart },
  { id: "compras", nombre: "Compras", icono: ReceiptText },
  { id: "inventario", nombre: "Inventario", icono: Package },
  { id: "finanzas", nombre: "Gastos y finanzas", icono: BarChart3 },
  { id: "logistica", nombre: "Logística", icono: Truck },
] as const;

type PestanaId = (typeof pestanas)[number]["id"];
const NavegarReporteContext = createContext<(destino: PestanaId) => void>(() => {});

export function AccesoReporte({ destino, children }: { destino: PestanaId; children: ReactNode }) {
  const navegar = useContext(NavegarReporteContext);
  return <button type="button" onClick={() => navegar(destino)} className="inline-flex items-center gap-1 text-xs font-semibold text-[#087EBD] hover:text-[#123E70] hover:underline">{children}<span aria-hidden="true">→</span></button>;
}

export function PestanasReportes({
  resumen,
  ventas,
  compras,
  inventario,
  finanzas,
  logistica,
}: Record<PestanaId, ReactNode>) {
  const [activa, setActiva] = useState<PestanaId>("resumen");
  const pestanaAnterior = useRef<PestanaId>("resumen");
  const scrollPorPestana = useRef<Record<PestanaId, number>>({ resumen: 0, ventas: 0, compras: 0, inventario: 0, finanzas: 0, logistica: 0 });
  const paneles: Record<PestanaId, ReactNode> = { resumen, ventas, compras, inventario, finanzas, logistica };

  useLayoutEffect(() => {
    if (pestanaAnterior.current !== activa) {
      window.scrollTo({ top: scrollPorPestana.current[activa], behavior: "auto" });
      pestanaAnterior.current = activa;
    }
  }, [activa]);

  function cambiarPestana(nueva: PestanaId) {
    scrollPorPestana.current[activa] = window.scrollY;
    setActiva(nueva);
  }

  return <div>
    <div role="tablist" aria-label="Áreas de Reportes y BI" className="-mx-1 mb-5 flex gap-2 overflow-x-auto px-1 pb-2 sm:grid sm:grid-cols-6 sm:overflow-visible">
      {pestanas.map(({ id, nombre, icono: Icono }) => (
        <button
          key={id}
          id={`tab-reportes-${id}`}
          type="button"
          role="tab"
          aria-selected={activa === id}
          aria-controls={`panel-reportes-${id}`}
          onClick={() => cambiarPestana(id)}
          className={`group relative flex w-32 shrink-0 flex-col items-center gap-2 border-b-2 px-2 py-3 text-center text-xs font-semibold transition-all duration-200 sm:w-auto sm:min-w-0 sm:px-1 ${activa === id ? "border-[#087EBD] text-[#123E70]" : "border-transparent text-slate-500 hover:border-emerald-400 hover:text-[#123E70]"}`}
        >
          <span className={`flex h-10 w-10 items-center justify-center rounded-lg transition-colors duration-200 ${activa === id ? "bg-sky-100 text-[#087EBD]" : "bg-slate-100 text-slate-500 group-hover:bg-emerald-50 group-hover:text-emerald-700"}`}>
            <Icono className="h-5 w-5" aria-hidden="true"/>
          </span>
          <span className="min-h-8 leading-4">{nombre}</span>
        </button>
      ))}
    </div>

    <NavegarReporteContext.Provider value={cambiarPestana}>
      {pestanas.map(({ id }) => (
        <div
          key={id}
          id={`panel-reportes-${id}`}
          role="tabpanel"
          aria-labelledby={`tab-reportes-${id}`}
          hidden={activa !== id}
          className="space-y-6"
        >
          <div key={id} style={activa === id ? { animation: "reportesTabAppear 180ms ease-out" } : undefined}>
            {paneles[id]}
          </div>
        </div>
      ))}
    </NavegarReporteContext.Provider>
    <style>{`@keyframes reportesTabAppear { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: translateY(0); } }`}</style>
  </div>;
}
