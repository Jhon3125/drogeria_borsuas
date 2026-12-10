import { BarChart3 } from "lucide-react";

type Mes = { etiqueta: string; soles: number; dolares: number; cantidad: number };

function GraficoMoneda({ meses, moneda }: { meses: Mes[]; moneda: "PEN" | "USD" }) {
  const esPen = moneda === "PEN";
  const valores = meses.map((mes) => esPen ? mes.soles : mes.dolares);
  const maximo = Math.max(1, ...valores);
  const formato = new Intl.NumberFormat("es-PE", { notation: "compact", maximumFractionDigits: 1 });
  const exacto = new Intl.NumberFormat("es-PE", { style: "currency", currency: moneda, minimumFractionDigits: 2, maximumFractionDigits: 2 });

  return (
    <section className="min-w-0 rounded-xl border border-slate-100 bg-slate-50/70 p-3" aria-label={`Evolución mensual de ventas en ${moneda}`}>
      <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-700">
        <span className={`h-2.5 w-2.5 rounded-full ${esPen ? "bg-[#087EBD]" : "bg-emerald-600"}`} />
        {esPen ? "PEN · Soles" : "USD · Dólares"}
      </div>
      <div className="grid h-36 grid-cols-6 items-end gap-1 border-b border-slate-200 pb-1 sm:gap-2" role="img" aria-label={`Ventas emitidas en ${moneda} por mes`}>
        {meses.map((mes, indice) => {
          const valor = valores[indice];
          return <div key={`${mes.etiqueta}-${indice}`} className="flex h-full min-w-0 flex-col items-center justify-end gap-1" title={`${mes.etiqueta}: ${exacto.format(valor)} en ventas emitidas; ${mes.cantidad} ventas en ambas monedas`}>
            <span className="max-w-full truncate text-[9px] font-semibold text-slate-600 sm:text-[10px]">{formato.format(valor)}</span>
            <div className="flex h-24 w-full items-end justify-center">
              <div className={`w-full max-w-8 rounded-t-md transition-all ${esPen ? "bg-gradient-to-t from-[#123E70] to-[#087EBD]" : "bg-gradient-to-t from-emerald-800 to-emerald-500"}`} style={{ height: `${valor > 0 ? Math.max(4, (valor / maximo) * 100) : 0}%` }} />
            </div>
          </div>;
        })}
      </div>
      <div className="mt-2 grid grid-cols-6 gap-1 text-center text-[10px] text-slate-500 sm:gap-2">{meses.map((mes, indice) => <span key={`${mes.etiqueta}-eje-${indice}`}>{mes.etiqueta}</span>)}</div>
    </section>
  );
}

export function GraficoVentas({ meses }: { meses: Mes[] }) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
      <div className="mb-5 flex items-start justify-between gap-3">
        <div><h2 className="text-base font-bold text-[#123E70]">Evolución de ventas emitidas</h2><p className="text-xs text-slate-500">Últimos 6 meses · No representa cobros de Caja</p></div>
        <div className="rounded-xl bg-sky-50 p-2 text-[#087EBD]"><BarChart3 className="h-5 w-5" /></div>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <GraficoMoneda meses={meses} moneda="PEN" />
        <GraficoMoneda meses={meses} moneda="USD" />
      </div>
      <p className="mt-4 text-xs text-slate-500">Cada moneda utiliza su propia escala. Los valores no se convierten ni se suman entre sí.</p>
    </section>
  );
}

export function GraficoCotizaciones({ datos }: { datos: { etiqueta: string; cantidad: number; clase: string }[] }) {
  const total = datos.reduce((s, d) => s + d.cantidad, 0);
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
      <h2 className="text-base font-bold text-[#123E70]">Estado de cotizaciones</h2>
      <p className="mb-5 text-xs text-slate-500">Distribución actual de propuestas y versiones</p>
      <div className="space-y-4">
        {datos.map((d) => (
          <div key={d.etiqueta} className="space-y-1.5">
            <div className="flex justify-between gap-2 text-xs"><span className="text-slate-600">{d.etiqueta}</span><span className="font-semibold text-[#123E70]">{d.cantidad}</span></div>
            <div className="h-2.5 overflow-hidden rounded-full bg-slate-100"><div className={`h-full rounded-full ${d.clase}`} style={{ width: `${total ? d.cantidad * 100 / total : 0}%` }} /></div>
          </div>
        ))}
      </div>
      <p className="mt-5 text-xs text-slate-500">Total de cotizaciones registradas: {total}</p>
    </section>
  );
}
