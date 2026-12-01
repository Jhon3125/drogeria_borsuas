"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Bot, List, MessageCircle, Minus, PanelLeftClose, PanelLeftOpen, Plus, Sparkles, X } from "lucide-react";
import { EntradaPregunta } from "@/components/ia/entrada-pregunta";
import { ListaConversaciones, type ConversacionResumen } from "@/components/ia/lista-conversaciones";
import { MensajesChat, type MensajeChat } from "@/components/ia/mensajes-chat";
import { PreguntasSugeridas } from "@/components/ia/preguntas-sugeridas";

type ApiError = { error?: string };
type ApiConversation = { id: number; titulo: string; creadaEn: string; actualizadaEn: string; mensajes: MensajeChat[] };
type ConversationListResponse = { conversaciones: ConversacionResumen[] };
type ConversationResponse = { conversacion: ApiConversation };

async function leerRespuesta<T>(respuesta: Response): Promise<T> {
  const cuerpo = await respuesta.json().catch(() => ({})) as T & ApiError;
  if (!respuesta.ok) throw new Error(cuerpo.error || "No se pudo completar la solicitud.");
  return cuerpo;
}

export function ContenedorChat({ conversacionesIniciales, compacto = false, visible = true, alMinimizar, alCerrar }: { conversacionesIniciales: ConversacionResumen[]; compacto?: boolean; visible?: boolean; alMinimizar?: () => void; alCerrar?: () => void }) {
  const [conversaciones, setConversaciones] = useState(conversacionesIniciales);
  const [activaId, setActivaId] = useState<number | null>(conversacionesIniciales[0]?.id ?? null);
  const [mensajes, setMensajes] = useState<MensajeChat[]>([]);
  const [entrada, setEntrada] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [cargandoLista, setCargandoLista] = useState(false);
  const [cargandoMensajes, setCargandoMensajes] = useState(false);
  const [creando, setCreando] = useState(false);
  const [procesando, setProcesando] = useState(false);
  const [eliminandoId, setEliminandoId] = useState<number | null>(null);
  const [terminoBusqueda, setTerminoBusqueda] = useState("");
  const [resultadosBusqueda, setResultadosBusqueda] = useState<ConversacionResumen[] | null>(null);
  const [buscando, setBuscando] = useState(false);
  const [errorBusqueda, setErrorBusqueda] = useState<string | null>(null);
  const [versionBusqueda, setVersionBusqueda] = useState(0);
  const [fallida, setFallida] = useState<string | null>(null);
  const [modoReintento, setModoReintento] = useState<"pendiente" | "nueva" | null>(null);
  const [historialContraido, setHistorialContraido] = useState(false);
  const [historialMovilAbierto, setHistorialMovilAbierto] = useState(false);
  const [vistaFlotante, setVistaFlotante] = useState<"historial" | "chat">("chat");
  const areaMensajesRef = useRef<HTMLDivElement>(null);
  const seguirAlFinalRef = useRef(true);
  const activaIdRef = useRef(activaId);
  activaIdRef.current = activaId;

  const cargarConversaciones = useCallback(async () => {
    setCargandoLista(true);
    try {
      const respuesta = await fetch("/api/ia/conversaciones", { cache: "no-store" });
      const resultado = await leerRespuesta<ConversationListResponse>(respuesta);
      setConversaciones(resultado.conversaciones);
      return resultado.conversaciones;
    } finally {
      setCargandoLista(false);
    }
  }, []);

  const cargarMensajes = useCallback(async (id: number) => {
    const respuesta = await fetch(`/api/ia/conversaciones/${id}/mensajes`, { cache: "no-store" });
    const resultado = await leerRespuesta<ConversationResponse>(respuesta);
    return resultado.conversacion;
  }, []);

  useEffect(() => {
    if (!compacto || !visible) return;
    setVistaFlotante(window.matchMedia("(max-width: 1023px)").matches ? "historial" : "chat");
  }, [compacto, visible]);

  useEffect(() => {
    cargarConversaciones()
      .then((lista) => {
        if (activaIdRef.current === null && lista.length > 0) setActivaId(lista[0].id);
      })
      .catch((causa: unknown) => setError(causa instanceof Error ? causa.message : "No se pudo cargar el historial."));
  }, [cargarConversaciones]);

  useEffect(() => {
    const termino = terminoBusqueda.trim();
    if (!termino) {
      setResultadosBusqueda(null);
      setBuscando(false);
      setErrorBusqueda(null);
      return;
    }

    const controller = new AbortController();
    setBuscando(true);
    setErrorBusqueda(null);
    const demora = window.setTimeout(async () => {
      try {
        const respuesta = await fetch(`/api/ia/conversaciones?q=${encodeURIComponent(termino)}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        const resultado = await leerRespuesta<ConversationListResponse>(respuesta);
        setResultadosBusqueda(resultado.conversaciones);
      } catch (causa) {
        if (causa instanceof DOMException && causa.name === "AbortError") return;
        setResultadosBusqueda([]);
        setErrorBusqueda(causa instanceof Error ? causa.message : "No se pudo buscar el historial.");
      } finally {
        if (!controller.signal.aborted) setBuscando(false);
      }
    }, 300);

    return () => {
      window.clearTimeout(demora);
      controller.abort();
    };
  }, [terminoBusqueda, versionBusqueda]);

  useEffect(() => {
    if (activaId === null) {
      setMensajes([]);
      setCargandoMensajes(false);
      return;
    }
    const controller = new AbortController();
    setCargandoMensajes(true);
    setError(null);
    setFallida(null);
    setModoReintento(null);
    fetch(`/api/ia/conversaciones/${activaId}/mensajes`, { cache: "no-store", signal: controller.signal })
      .then((respuesta) => leerRespuesta<ConversationResponse>(respuesta))
      .then((resultado) => setMensajes(resultado.conversacion.mensajes))
      .catch((causa: unknown) => {
        if (causa instanceof DOMException && causa.name === "AbortError") return;
        setError(causa instanceof Error ? causa.message : "No se pudo cargar la conversación.");
      })
      .finally(() => { if (!controller.signal.aborted) setCargandoMensajes(false); });
    return () => controller.abort();
  }, [activaId]);

  useEffect(() => {
    const area = areaMensajesRef.current;
    if (!area || !seguirAlFinalRef.current) return;
    area.scrollTo({ top: area.scrollHeight, behavior: "smooth" });
  }, [mensajes, procesando]);

  async function crearConversacion() {
    if (creando || procesando) return;
    setCreando(true);
    setError(null);
    setAviso(null);
    try {
      const respuesta = await fetch("/api/ia/conversaciones", { method: "POST" });
      const resultado = await leerRespuesta<{ conversacion: ConversacionResumen }>(respuesta);
      setConversaciones((actuales) => [resultado.conversacion, ...actuales]);
      seguirAlFinalRef.current = true;
      setMensajes([]);
      setActivaId(resultado.conversacion.id);
      if (compacto) setVistaFlotante("chat");
    } catch (causa) {
      setError(causa instanceof Error ? causa.message : "No se pudo crear la conversación.");
    } finally {
      setCreando(false);
    }
  }

  async function eliminarConversacion(id: number) {
    setEliminandoId(id);
    setError(null);
    try {
      const respuesta = await fetch(`/api/ia/conversaciones/${id}`, { method: "DELETE" });
      await leerRespuesta<{ success: boolean }>(respuesta);
      const restantes = conversaciones.filter((conversacion) => conversacion.id !== id);
      setConversaciones(restantes);
      setResultadosBusqueda((actuales) => actuales?.filter((conversacion) => conversacion.id !== id) ?? null);
      if (activaId === id) {
        seguirAlFinalRef.current = true;
        setMensajes([]);
        setActivaId(restantes[0]?.id ?? null);
      }
    } catch (causa) {
      setError(causa instanceof Error ? causa.message : "No se pudo eliminar la conversación.");
    } finally {
      setEliminandoId(null);
    }
  }

  async function enviarPregunta(preguntaEntrada: string, reintentar = false) {
    const pregunta = preguntaEntrada.trim();
    if (!pregunta || procesando) return;
    if (activaId === null) {
      setAviso("Crea una conversación antes de enviar tu pregunta.");
      return;
    }

    const id = activaId;
    setProcesando(true);
    setError(null);
    setAviso(null);
    setEntrada("");
    setFallida(null);
    setModoReintento(null);
    if (!reintentar) {
      setMensajes((actuales) => [...actuales, { id: `pendiente-${Date.now()}`, rol: "USUARIO", contenido: pregunta, creadoEn: new Date().toISOString() }]);
    }

    try {
      const respuesta = await fetch(`/api/ia/conversaciones/${id}/mensajes`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pregunta, ...(reintentar ? { reintentar: true } : {}) }),
      });
      await leerRespuesta<{ success: boolean; respuesta: string }>(respuesta);
      const [conversacion, lista] = await Promise.all([cargarMensajes(id), cargarConversaciones()]);
      if (activaIdRef.current === id) setMensajes(conversacion.mensajes);
      setConversaciones(lista);
      if (terminoBusqueda.trim()) setVersionBusqueda((actual) => actual + 1);
    } catch (causa) {
      const mensajeError = causa instanceof Error ? causa.message : "No se pudo procesar la pregunta.";
      if (activaIdRef.current !== id) return;
      setError(mensajeError);
      setEntrada(pregunta);
      try {
        const conversacion = await cargarMensajes(id);
        if (activaIdRef.current !== id) return;
        setMensajes(conversacion.mensajes);
        const ultimo = conversacion.mensajes.at(-1);
        const anterior = conversacion.mensajes.at(-2);
        if (ultimo?.rol === "ASISTENTE" && anterior?.rol === "USUARIO" && anterior.contenido === pregunta) {
          setError(null);
          setAviso("La respuesta ya se había guardado y se recuperó del historial.");
          setFallida(null);
          setModoReintento(null);
        } else {
          setFallida(pregunta);
          setModoReintento(ultimo?.rol === "USUARIO" && ultimo.contenido === pregunta ? "pendiente" : "nueva");
        }
      } catch {
        if (activaIdRef.current !== id) return;
        setFallida(pregunta);
        // Si no se pudo verificar el historial, reintenta de forma conservadora.
        // El servicio rechazará el reintento si no existe un mensaje pendiente.
        setModoReintento("pendiente");
      }
    } finally {
      setProcesando(false);
    }
  }

  function seleccionarSugerencia(pregunta: string) {
    if (activaId === null) {
      setEntrada(pregunta);
      setAviso("Crea una conversación para enviar esta pregunta.");
      return;
    }
    void enviarPregunta(pregunta);
  }

  function crearDesdeHistorial() {
    setTerminoBusqueda("");
    setHistorialMovilAbierto(false);
    void crearConversacion();
  }

  function seleccionarConversacion(id: number) {
    seguirAlFinalRef.current = true;
    setActivaId(id);
    setAviso(null);
    setHistorialMovilAbierto(false);
    if (compacto) setVistaFlotante("chat");
  }

  function volverAlChat() {
    setVistaFlotante("chat");
    setHistorialMovilAbierto(false);
  }

  const activa = conversaciones.find((conversacion) => conversacion.id === activaId);
  const conversacionesVisibles = terminoBusqueda.trim()
    ? resultadosBusqueda ?? []
    : conversaciones;

  return (
    <section className={`flex min-h-0 flex-col ${compacto ? "h-full gap-0" : "mx-auto h-full max-w-[1500px] gap-4 overflow-hidden"}`}>
      {compacto && <header className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
        <div className="flex min-w-0 items-center gap-3"><span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#123E70] text-white"><Sparkles className="h-5 w-5" /></span><div className="min-w-0"><h1 className="truncate text-sm font-bold text-[#123E70]">Asistente IA</h1><p className="truncate text-xs text-slate-500">Consultas empresariales de solo lectura</p></div></div>
        <div className="flex shrink-0 items-center gap-1">
          <button type="button" onClick={() => setVistaFlotante((vista) => vista === "chat" ? "historial" : "chat")} aria-label={vistaFlotante === "chat" ? "Abrir historial de conversaciones" : "Volver a la conversación"} title={vistaFlotante === "chat" ? "Historial" : "Volver al chat"} className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-[#123E70] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500">{vistaFlotante === "chat" ? <List className="h-5 w-5" /> : <MessageCircle className="h-5 w-5" />}</button>
          {alMinimizar && <button type="button" onClick={alMinimizar} aria-label="Minimizar asistente" title="Minimizar" className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-[#123E70] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"><Minus className="h-4 w-4" /></button>}
          {alCerrar && <button type="button" onClick={alCerrar} aria-label="Cerrar asistente" title="Cerrar" className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-rose-50 hover:text-rose-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400"><X className="h-4 w-4" /></button>}
        </div>
      </header>}
      {!compacto && <header className="flex flex-wrap items-center justify-between gap-3">
        <div><p className="text-xs font-medium text-slate-500">Gestión y análisis / Inteligencia empresarial</p><h1 className="mt-1 text-2xl font-bold tracking-tight text-[#123E70] sm:text-3xl">Asistente IA</h1><p className="mt-1 text-sm text-slate-600">Consulta la actividad de Borsuas ERP con datos operativos autorizados.</p></div>
        <span className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800"><span className="h-2 w-2 rounded-full bg-emerald-500" />Solo lectura</span>
      </header>}

      <div className={`relative grid min-h-0 min-w-0 flex-1 ${compacto ? "grid-cols-1" : "grid-cols-1 gap-3 lg:gap-4"} ${historialContraido ? "lg:grid-cols-[minmax(0,1fr)]" : compacto ? "lg:grid-cols-1" : "lg:grid-cols-[320px_minmax(0,1fr)]"}`}>
        <div className={compacto ? (vistaFlotante === "historial" ? "flex min-h-0 h-full" : "hidden") : `${historialMovilAbierto ? "fixed inset-0 z-40 flex bg-slate-950/35 p-3 lg:static lg:z-auto lg:bg-transparent lg:p-0" : historialContraido ? "hidden" : "hidden lg:flex"} ${historialContraido ? "lg:hidden" : "lg:flex"}`}>
          <button type="button" aria-label="Cerrar historial" onClick={() => setHistorialMovilAbierto(false)} className={`fixed inset-0 bg-slate-950/35 lg:hidden ${historialMovilAbierto ? "block" : "hidden"}`} />
          <div className={`relative min-h-0 w-full ${compacto ? "h-full" : `max-w-[340px] ${historialMovilAbierto ? "h-full" : ""} lg:h-full lg:max-w-none`}`}>
            <ListaConversaciones compacto={compacto} className="h-full" onVolver={compacto ? volverAlChat : undefined} conversaciones={conversacionesVisibles} activaId={activaId} cargando={cargandoLista} buscando={buscando} errorBusqueda={errorBusqueda} terminoBusqueda={terminoBusqueda} onBusquedaChange={setTerminoBusqueda} creando={creando} eliminandoId={eliminandoId} onCrear={crearDesdeHistorial} onSeleccionar={seleccionarConversacion} onEliminar={eliminarConversacion} />
          </div>
        </div>

        <section className={`${compacto && vistaFlotante === "historial" ? "hidden" : "flex"} min-h-0 min-w-0 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm ${compacto ? "h-full rounded-none border-0" : "h-full"}`}>
          <header className={`flex shrink-0 items-center justify-between gap-3 border-b border-slate-100 ${compacto ? "px-3 py-2" : "px-4 py-3 sm:px-5"}`}>
            <div className="flex min-w-0 items-center gap-2">
              {compacto ? <button type="button" onClick={() => setVistaFlotante("historial")} aria-label="Volver al historial" title="Volver al historial" className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-[#123E70] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 lg:hidden"><PanelLeftOpen className="h-5 w-5" /></button> : <button type="button" onClick={() => { if (window.matchMedia("(min-width: 1024px)").matches) setHistorialContraido((actual) => !actual); else setHistorialMovilAbierto(true); }} aria-label={historialContraido ? "Expandir historial" : "Abrir o contraer historial"} title={historialContraido ? "Expandir historial" : "Historial de conversaciones"} className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-[#123E70] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"><span className="hidden lg:inline">{historialContraido ? <PanelLeftOpen className="h-5 w-5" /> : <PanelLeftClose className="h-5 w-5" />}</span><PanelLeftOpen className="h-5 w-5 lg:hidden" /></button>}
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#123E70] text-white"><Sparkles className="h-5 w-5" /></span><div className="min-w-0"><h2 className="truncate text-sm font-semibold text-slate-800">{activa?.titulo ?? "Nueva consulta"}</h2><p className="text-xs text-slate-500">Asistente empresarial de Borsuas</p></div>
            </div>
            {activaId === null && <button type="button" onClick={crearDesdeHistorial} disabled={creando} className="inline-flex shrink-0 items-center gap-2 rounded-lg bg-[#123E70] px-3 py-2 text-xs font-semibold text-white hover:bg-[#087EBD] disabled:opacity-50"><Plus className="h-4 w-4" />Nueva conversación</button>}
          </header>

          {error && <div role="alert" className="mx-4 mt-3 shrink-0 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800 sm:mx-5">{error}</div>}
          {aviso && <div role="status" className="mx-4 mt-3 shrink-0 rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-800 sm:mx-5">{aviso}</div>}

          <div ref={areaMensajesRef} onScroll={(evento) => {
            const area = evento.currentTarget;
            seguirAlFinalRef.current = area.scrollHeight - area.scrollTop - area.clientHeight < 80;
          }} className="borsuas-content-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 sm:px-5">
            {mensajes.length === 0 && !cargandoMensajes ? (
              <div className="flex min-h-full flex-col items-center justify-center py-8">
                <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-sky-50 text-[#087EBD]"><Bot className="h-7 w-7" /></span>
                <h3 className="mt-4 text-center text-lg font-semibold text-[#123E70]">¿Qué necesitas analizar?</h3>
                <p className="mt-1 max-w-md text-center text-sm leading-6 text-slate-500">Pregunta sobre ventas, productos, stock, vencimientos, cobranza o compras. Las respuestas se basan en consultas de solo lectura.</p>
                <PreguntasSugeridas onSelect={seleccionarSugerencia} disabled={procesando} />
              </div>
            ) : <MensajesChat mensajes={mensajes} cargando={cargandoMensajes} />}
            {procesando && <div className="mx-auto mb-5 flex max-w-4xl items-center gap-3 text-sm text-slate-500"><span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-100 text-emerald-800"><Bot className="h-4 w-4" /></span><span className="animate-pulse">Analizando tu consulta…</span></div>}
          </div>

          {fallida && !procesando && <div className="flex flex-wrap items-center justify-between gap-3 border-t border-amber-100 bg-amber-50 px-4 py-3 text-sm text-amber-900 sm:px-5"><span>La pregunta no recibió una respuesta. Puedes reintentar sin duplicar el mensaje si ya se había guardado.</span><button type="button" onClick={() => void enviarPregunta(fallida, modoReintento === "pendiente")} className="rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold hover:bg-amber-100">Reintentar</button></div>}
          <div className="shrink-0 border-t border-slate-100 p-3 sm:p-4"><EntradaPregunta valor={entrada} onChange={setEntrada} onEnviar={() => { const esReintento = !!fallida && entrada.trim() === fallida && modoReintento === "pendiente"; void enviarPregunta(entrada, esReintento); }} procesando={procesando} deshabilitada={cargandoMensajes || eliminandoId !== null} hayConversacion={activaId !== null} /></div>
        </section>
      </div>
    </section>
  );
}
