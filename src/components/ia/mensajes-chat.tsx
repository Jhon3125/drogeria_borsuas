"use client";

import { Bot, UserRound } from "lucide-react";
import { MarkdownRespuesta } from "@/components/ia/markdown-respuesta";

export type MensajeChat = { id: number | string; rol: "USUARIO" | "ASISTENTE"; contenido: string; creadoEn: string };

const FECHA = new Intl.DateTimeFormat("es-PE", { hour: "2-digit", minute: "2-digit", timeZone: "America/Lima" });

export function MensajesChat({ mensajes, cargando }: { mensajes: MensajeChat[]; cargando: boolean }) {
  if (cargando) return <div className="mx-auto mt-8 h-20 w-full max-w-3xl animate-pulse rounded-2xl bg-slate-100" aria-label="Cargando conversación" />;
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-1 py-7 sm:gap-7 sm:py-9">
      {mensajes.map((mensaje) => {
        const usuario = mensaje.rol === "USUARIO";
        return (
          <article key={mensaje.id} className={`flex items-start gap-3 ${usuario ? "flex-row-reverse" : ""}`}>
            <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${usuario ? "bg-sky-100 text-[#123E70]" : "bg-emerald-100 text-emerald-800"}`} aria-hidden="true">
              {usuario ? <UserRound className="h-4 w-4" /> : <Bot className="h-4 w-4" />}
            </span>
            <div className={`min-w-0 max-w-[90%] break-words rounded-2xl px-4 py-3.5 sm:max-w-[82%] sm:px-5 sm:py-4 ${usuario ? "bg-[#123E70] text-white" : "border border-slate-200 bg-white shadow-sm"}`}>
              {usuario ? <p className="whitespace-pre-wrap break-words text-sm leading-6 sm:text-[15px]">{mensaje.contenido}</p> : <MarkdownRespuesta contenido={mensaje.contenido} />}
              <time dateTime={mensaje.creadoEn} className={`mt-2 block text-right text-[10px] ${usuario ? "text-blue-100/70" : "text-slate-400"}`}>{FECHA.format(new Date(mensaje.creadoEn))}</time>
            </div>
          </article>
        );
      })}
      {mensajes.length === 0 && <p className="py-8 text-center text-sm text-slate-400">Aún no hay mensajes en esta conversación.</p>}
    </div>
  );
}
