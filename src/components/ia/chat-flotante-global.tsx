"use client";

import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { Maximize2, MessageCircle, X } from "lucide-react";

const ContenedorChat = dynamic(
  () => import("@/components/ia/contenedor-chat").then((modulo) => modulo.ContenedorChat),
  {
    ssr: false,
    loading: () => (
      <div role="status" aria-label="Cargando asistente" className="flex h-full min-h-0 flex-col gap-4 p-4">
        <div className="h-10 w-40 animate-pulse rounded-lg bg-slate-100" />
        <div className="min-h-0 flex-1 animate-pulse rounded-xl bg-slate-50" />
        <span className="sr-only">Cargando asistente...</span>
      </div>
    ),
  },
);

const SELECTOR_SUPERPUESTAS = [
  'dialog[open]',
  '[role="dialog"][aria-modal="true"]',
  '[data-slot="dialog-content"][data-open]',
  '[data-slot="alert-dialog-content"][data-open]',
].join(",");

function haySuperposicionAbierta(): boolean {
  return Array.from(document.querySelectorAll(SELECTOR_SUPERPUESTAS)).some(
    (elemento) => !elemento.hasAttribute("data-ia-chat-owned-overlay"),
  );
}

function controlDeFormularioActivo(root: HTMLElement | null): boolean {
  const activo = document.activeElement;
  if (!(activo instanceof HTMLElement) || root?.contains(activo)) return false;
  return Boolean(activo.matches("input, select, textarea, [contenteditable='true']") || activo.closest("form"));
}

export function ChatFlotanteGlobal() {
  const pathname = usePathname();
  const rootRef = useRef<HTMLDivElement>(null);
  const [superposicionAbierta, setSuperposicionAbierta] = useState(false);
  const [formularioActivo, setFormularioActivo] = useState(false);
  const [abierto, setAbierto] = useState(false);
  const [minimizado, setMinimizado] = useState(false);
  const [montado, setMontado] = useState(false);

  useEffect(() => {
    const actualizar = () => {
      setSuperposicionAbierta(haySuperposicionAbierta());
      setFormularioActivo(controlDeFormularioActivo(rootRef.current));
    };
    const alPerderEnfoque = () => window.setTimeout(actualizar, 0);
    actualizar();

    const observer = new MutationObserver(actualizar);
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["aria-modal", "data-open", "open", "role"],
    });
    document.addEventListener("focusin", actualizar);
    document.addEventListener("focusout", alPerderEnfoque);
    return () => {
      observer.disconnect();
      document.removeEventListener("focusin", actualizar);
      document.removeEventListener("focusout", alPerderEnfoque);
    };
  }, []);

  if (pathname === "/dashboard/asistente" || pathname.startsWith("/dashboard/asistente/")) return null;

  const oculto = superposicionAbierta || formularioActivo;

  return (
    <div ref={rootRef} hidden={oculto} className="contents" data-ia-chat-root="true" onKeyDown={(evento) => {
      if (evento.key === "Escape" && abierto) {
        setAbierto(false);
        setMinimizado(false);
      }
    }}>
      {montado && (
        <section
          aria-label="Chat flotante del Asistente IA"
          className="fixed inset-x-0 top-[calc(env(safe-area-inset-top)_+_4rem)] bottom-[calc(env(safe-area-inset-bottom)_+_5rem)] z-40 flex min-h-0 flex-col overflow-hidden border-y border-slate-200 bg-white shadow-2xl lg:inset-x-auto lg:bottom-24 lg:right-6 lg:top-auto lg:h-[min(740px,calc(100dvh_-_8rem))] lg:w-[min(520px,calc(100vw_-_3rem),40vw)] lg:rounded-2xl lg:border"
          hidden={!abierto || minimizado}
        >
          <div className="min-h-0 flex-1">
            <ContenedorChat conversacionesIniciales={[]} compacto visible={abierto} alMinimizar={() => setMinimizado(true)} alCerrar={() => { setAbierto(false); setMinimizado(false); }} />
          </div>
        </section>
      )}

      {abierto && minimizado ? (
        <div className="fixed bottom-[calc(env(safe-area-inset-bottom)_+_5rem)] right-4 z-40 flex items-center gap-1 rounded-full border border-slate-200 bg-white p-1.5 shadow-xl lg:bottom-24">
          <button type="button" onClick={() => setMinimizado(false)} className="inline-flex items-center gap-2 rounded-full px-3 py-2 text-sm font-semibold text-[#123E70] hover:bg-sky-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"><Maximize2 className="h-4 w-4" />Asistente IA</button>
          <button type="button" onClick={() => { setAbierto(false); setMinimizado(false); }} aria-label="Cerrar chat" className="inline-flex h-9 w-9 items-center justify-center rounded-full text-slate-500 hover:bg-rose-50 hover:text-rose-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400"><X className="h-4 w-4" /></button>
        </div>
      ) : null}
      <button type="button" onClick={() => { if (abierto) { setAbierto(false); setMinimizado(false); } else { setAbierto(true); setMontado(true); setMinimizado(false); } }} aria-label={abierto ? "Cerrar chat del Asistente IA" : "Abrir chat del Asistente IA"} aria-expanded={abierto} className="fixed bottom-[calc(env(safe-area-inset-bottom)_+_1rem)] right-4 z-40 inline-flex h-14 w-14 items-center justify-center rounded-full bg-[#123E70] text-white shadow-xl transition hover:bg-[#087EBD] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-sky-300">
          <MessageCircle className="h-6 w-6" />
          <span className="sr-only">{abierto ? "Cerrar Asistente IA" : "Abrir Asistente IA"}</span>
        </button>
    </div>
  );
}
