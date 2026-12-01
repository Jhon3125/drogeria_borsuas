"use client";

import { ArrowUp, LoaderCircle } from "lucide-react";
import { Textarea } from "@/components/ui/textarea";

type Props = {
  valor: string;
  onChange: (valor: string) => void;
  onEnviar: () => void;
  procesando: boolean;
  deshabilitada?: boolean;
  hayConversacion: boolean;
};

export function EntradaPregunta({ valor, onChange, onEnviar, procesando, deshabilitada = false, hayConversacion }: Props) {
  return (
    <form onSubmit={(evento) => { evento.preventDefault(); onEnviar(); }} className="mx-auto w-full min-w-0 max-w-4xl">
      <div className="flex min-w-0 items-end gap-2 rounded-2xl border border-slate-300 bg-white p-2 shadow-sm transition focus-within:border-sky-400 focus-within:ring-2 focus-within:ring-sky-100">
        <Textarea
          value={valor}
          onChange={(evento) => onChange(evento.target.value)}
          onKeyDown={(evento) => {
            if (evento.key === "Enter" && !evento.shiftKey) { evento.preventDefault(); onEnviar(); }
          }}
          disabled={procesando || deshabilitada}
          maxLength={8_000}
          rows={1}
          placeholder={hayConversacion ? "Pregunta sobre ventas, inventario, compras o cobranza…" : "Crea una conversación para comenzar"}
          aria-label="Escribe tu pregunta al asistente"
          className="max-h-40 min-h-12 min-w-0 flex-1 resize-y border-0 shadow-none focus-visible:border-0 focus-visible:ring-0"
        />
        <button type="submit" disabled={procesando || deshabilitada || !valor.trim()} aria-label="Enviar pregunta" className="mb-0.5 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#123E70] text-white transition hover:bg-[#087EBD] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:bg-slate-300">
          {procesando ? <LoaderCircle className="h-5 w-5 animate-spin" /> : <ArrowUp className="h-5 w-5" />}
        </button>
      </div>
      <div className="mt-2 flex justify-between px-1 text-[11px] text-slate-400"><span>Enter para enviar · Shift+Enter para nueva línea</span><span>{valor.length}/8.000</span></div>
    </form>
  );
}
