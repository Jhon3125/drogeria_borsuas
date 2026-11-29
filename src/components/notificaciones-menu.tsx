"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
    Bell,
    Check,
    CheckCheck,
    Clock,
    X,
} from "lucide-react";

import {
    obtenerResumenNotificaciones,
    marcarNotificacionLeida,
    marcarTodasLeidas,
    ejecutarPruebaAlertasStock,
} from "@/app/dashboard/notificaciones/actions";

type Notificacion = {
    id: number;
    categoria: string;
    prioridad: string;
    titulo: string;
    mensaje: string;
    enlace: string | null;
    leidaEn: string | null;
    resueltaEn: string | null;
    creadaEn: string;
};

const COLORES: Record<string, string> = {
    INFO: "bg-blue-100 text-blue-700",
    ADVERTENCIA: "bg-amber-100 text-amber-700",
    CRITICA: "bg-red-100 text-red-700",
};

const CATEGORIAS: Record<string, string> = {
    INVENTARIO: "Inventario",
    COMPRAS: "Compras",
    VENTAS: "Ventas",
    LOGISTICA: "Logística",
    FINANZAS: "Finanzas",
    SISTEMA: "Sistema",
};

function formatoFecha(fecha: string) {
    return new Intl.DateTimeFormat("es-PE", {
        day: "2-digit",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
    }).format(new Date(fecha));
}

export default function NotificacionesMenu() {
    const [abierto, setAbierto] = useState(false);
    const [cargando, setCargando] = useState(true);
    const [procesando, setProcesando] = useState(false);
    const [notificaciones, setNotificaciones] = useState<Notificacion[]>([]);
    const [noLeidas, setNoLeidas] = useState(0);
    const [error, setError] = useState("");
    const [puedeEjecutarPrueba, setPuedeEjecutarPrueba] = useState(false);
    const [ejecutandoPrueba, setEjecutandoPrueba] = useState(false);
    const [resultadoPrueba, setResultadoPrueba] = useState("");

    const cargarNotificaciones = useCallback(async () => {
        try {
            const resultado = await obtenerResumenNotificaciones();

            setNotificaciones(resultado.notificaciones);
            setNoLeidas(resultado.noLeidas);
            setPuedeEjecutarPrueba(resultado.puedeEjecutarPrueba);
            setError("");
        } catch {
            setError("No se pudieron cargar las notificaciones.");
        } finally {
            setCargando(false);
        }
    }, []);

    useEffect(() => {
        void cargarNotificaciones();

        const intervalo = window.setInterval(() => {
            void cargarNotificaciones();
        }, 45000);

        return () => window.clearInterval(intervalo);
    }, [cargarNotificaciones]);

    async function marcarComoLeida(id: number) {
        try {
            await marcarNotificacionLeida(id);

            setNotificaciones((actuales) =>
                actuales.map((notificacion) =>
                    notificacion.id === id
                        ? { ...notificacion, leidaEn: new Date().toISOString() }
                        : notificacion
                )
            );

            setNoLeidas((actual) => Math.max(0, actual - 1));
        } catch {
            setError("No se pudo actualizar la notificación.");
        }
    }

    async function marcarTodasComoLeidas() {
        if (noLeidas === 0) return;

        setProcesando(true);

        try {
            await marcarTodasLeidas();

            const ahora = new Date().toISOString();

            setNotificaciones((actuales) =>
                actuales.map((notificacion) => ({
                    ...notificacion,
                    leidaEn: notificacion.leidaEn ?? ahora,
                }))
            );

            setNoLeidas(0);
            setError("");
        } catch {
            setError("No se pudieron marcar todas como leídas.");
        } finally {
            setProcesando(false);
        }
    }

    async function probarAlertasStock() {
        setEjecutandoPrueba(true);
        setResultadoPrueba("");
        setError("");

        try {
            const resultado = await ejecutarPruebaAlertasStock();

            setResultadoPrueba(
                `Evaluados: ${resultado.productosEvaluados} | ` +
                `Bajo mínimo: ${resultado.productosBajoMinimo} | ` +
                `Resueltos: ${resultado.alertasResueltas}`
            );

            await cargarNotificaciones();
        } catch {
            setError("No se pudo ejecutar la prueba de alertas.");
        } finally {
            setEjecutandoPrueba(false);
        }
    }

    return (
        <div className="relative">
            <button
                type="button"
                onClick={() => {
                    const siguienteEstado = !abierto;
                    setAbierto(siguienteEstado);

                    if (siguienteEstado) {
                        void cargarNotificaciones();
                    }
                }}
                className="relative flex h-10 w-10 items-center justify-center rounded-xl text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
                aria-label={`Notificaciones${noLeidas > 0 ? `, ${noLeidas} sin leer` : ""}`}
                aria-expanded={abierto}
            >
                <Bell size={20} />

                {noLeidas > 0 && (
                    <span className="absolute -right-0.5 -top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white ring-2 ring-white">
                        {noLeidas > 9 ? "9+" : noLeidas}
                    </span>
                )}
            </button>

            {abierto && (
                <>
                    <button
                        type="button"
                        aria-label="Cerrar notificaciones"
                        className="fixed inset-0 z-40 cursor-default"
                        onClick={() => setAbierto(false)}
                    />

                    <div className="absolute right-0 top-12 z-50 w-[min(380px,calc(100vw-24px))] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
                        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
                            <div>
                                <h3 className="text-sm font-bold text-slate-900">
                                    Notificaciones
                                </h3>
                                <p className="text-xs text-slate-500">
                                    {noLeidas} pendiente(s) de lectura
                                </p>
                            </div>

                            <div className="flex items-center gap-1">
                                {noLeidas > 0 && (
                                    <button
                                        type="button"
                                        onClick={marcarTodasComoLeidas}
                                        disabled={procesando}
                                        className="flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium text-blue-600 transition hover:bg-blue-50 disabled:opacity-50"
                                    >
                                        <CheckCheck size={15} />
                                        Leer todas
                                    </button>
                                )}

                                <button
                                    type="button"
                                    onClick={() => setAbierto(false)}
                                    className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                                    aria-label="Cerrar"
                                >
                                    <X size={17} />
                                </button>
                            </div>
                        </div>

                        {error && (
                            <div className="mx-3 mt-3 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">
                                {error}
                            </div>
                        )}

                        {puedeEjecutarPrueba && (
                            <div className="border-b border-slate-100 px-4 py-3">
                                <button
                                    type="button"
                                    onClick={probarAlertasStock}
                                    disabled={ejecutandoPrueba}
                                    className="w-full rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800 transition hover:bg-amber-100 disabled:opacity-50"
                                >
                                    {ejecutandoPrueba
                                        ? "Ejecutando prueba..."
                                        : "Probar alertas de stock"}
                                </button>

                                {resultadoPrueba && (
                                    <p className="mt-2 text-xs text-slate-600">
                                        {resultadoPrueba}
                                    </p>
                                )}
                            </div>
                        )}

                        <div className="max-h-[420px] overflow-y-auto">
                            {cargando ? (
                                <div className="px-4 py-10 text-center text-sm text-slate-500">
                                    Cargando notificaciones...
                                </div>
                            ) : notificaciones.length === 0 ? (
                                <div className="flex flex-col items-center px-4 py-10 text-center">
                                    <div className="mb-3 rounded-full bg-slate-100 p-3 text-slate-400">
                                        <Bell size={23} />
                                    </div>
                                    <p className="text-sm font-semibold text-slate-700">
                                        Todo está al día
                                    </p>
                                    <p className="mt-1 text-xs text-slate-500">
                                        Aquí aparecerán las notificaciones del sistema.
                                    </p>
                                </div>
                            ) : (
                                notificaciones.map((notificacion) => (
                                    <div
                                        key={notificacion.id}
                                        className={`border-b border-slate-100 px-4 py-3 transition hover:bg-slate-50 ${!notificacion.leidaEn ? "bg-blue-50/40" : ""
                                            }`}
                                    >
                                        <div className="flex items-start gap-3">
                                            <div className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-600">
                                                <Bell size={15} />
                                            </div>

                                            <div className="min-w-0 flex-1">
                                                <div className="mb-1 flex flex-wrap items-center gap-2">
                                                    <span className="text-xs font-semibold text-slate-500">
                                                        {CATEGORIAS[notificacion.categoria] ??
                                                            notificacion.categoria}
                                                    </span>

                                                    <span
                                                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${COLORES[notificacion.prioridad] ??
                                                            "bg-slate-100 text-slate-600"
                                                            }`}
                                                    >
                                                        {notificacion.prioridad}
                                                    </span>

                                                    {!notificacion.leidaEn && (
                                                        <span className="h-2 w-2 rounded-full bg-blue-500" />
                                                    )}
                                                </div>

                                                <p className="text-sm font-semibold text-slate-800">
                                                    {notificacion.titulo}
                                                </p>

                                                <p className="mt-1 text-xs leading-relaxed text-slate-600">
                                                    {notificacion.mensaje}
                                                </p>

                                                <div className="mt-2 flex items-center justify-between gap-2">
                                                    <span className="flex items-center gap-1 text-[11px] text-slate-400">
                                                        <Clock size={12} />
                                                        {formatoFecha(notificacion.creadaEn)}
                                                    </span>

                                                    <div className="flex items-center gap-2">
                                                        {notificacion.enlace && (
                                                            <Link
                                                                href={notificacion.enlace}
                                                                onClick={() => {
                                                                    if (!notificacion.leidaEn) {
                                                                        void marcarComoLeida(notificacion.id);
                                                                    }
                                                                    setAbierto(false);
                                                                }}
                                                                className="text-xs font-semibold text-blue-600 hover:text-blue-800"
                                                            >
                                                                Ver detalle
                                                            </Link>
                                                        )}

                                                        {!notificacion.leidaEn && (
                                                            <button
                                                                type="button"
                                                                onClick={() =>
                                                                    void marcarComoLeida(notificacion.id)
                                                                }
                                                                title="Marcar como leída"
                                                                aria-label="Marcar como leída"
                                                                className="rounded-md p-1 text-slate-400 hover:bg-slate-200 hover:text-blue-600"
                                                            >
                                                                <Check size={15} />
                                                            </button>
                                                        )}
                                                    </div>
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                ))
                            )}
                        </div>

                        <div className="border-t border-slate-100 bg-slate-50 px-4 py-2">
                            <p className="text-center text-[11px] text-slate-500">
                                Se actualiza automáticamente cada 45 segundos
                            </p>
                        </div>
                    </div>
                </>
            )}
        </div>
    );
}