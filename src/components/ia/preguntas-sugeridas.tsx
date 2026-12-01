import { ArrowUpRight } from "lucide-react";

const SUGERENCIAS = [
  "¿Cuánto vendimos este mes?",
  "¿Qué productos están por debajo del stock mínimo?",
  "¿Qué lotes están próximos a vencer?",
  "¿Cuánto tenemos pendiente de cobrar?",
  "¿Cuáles son nuestros productos más vendidos?",
  "¿Cuánto hemos comprado en un período?",
];

export function PreguntasSugeridas({ onSelect, disabled = false }: { onSelect: (pregunta: string) => void; disabled?: boolean }) {
  return (
    <section aria-label="Preguntas sugeridas" className="mt-6 w-full max-w-3xl">
      <p className="mb-3 text-center text-xs font-semibold uppercase tracking-wider text-slate-500">Preguntas sugeridas</p>
      <div className="grid gap-2 sm:grid-cols-2">
        {SUGERENCIAS.map((pregunta) => (
          <button key={pregunta} type="button" disabled={disabled} onClick={() => onSelect(pregunta)} className="group flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-left text-sm text-slate-700 shadow-sm transition hover:border-sky-300 hover:bg-sky-50 disabled:cursor-not-allowed disabled:opacity-50">
            <span>{pregunta}</span><ArrowUpRight className="h-4 w-4 shrink-0 text-slate-400 group-hover:text-[#087EBD]" />
          </button>
        ))}
      </div>
    </section>
  );
}
