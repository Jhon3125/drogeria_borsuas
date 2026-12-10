
"use client";

import { useEffect, useRef, useState } from "react";
import { Download, ExternalLink, Printer, X } from "lucide-react";

type DocumentPreviewProps = {
    open: boolean;
    onClose: () => void;
    title: string;
    src: string;
    type: "image" | "page" | "pdf";
    downloadName?: string;
};

export default function DocumentPreview({
    open,
    onClose,
    title,
    src,
    type,
    downloadName,
}: DocumentPreviewProps) {
    const [pdfUrl, setPdfUrl] = useState<string | null>(null);
    const [cargandoPdf, setCargandoPdf] = useState(false);
    const [errorPdf, setErrorPdf] = useState<string | null>(null);
    const frameRef = useRef<HTMLIFrameElement>(null);

    useEffect(() => {
        if (!open) return;

        function handleKeyDown(event: KeyboardEvent) {
            if (event.key === "Escape") onClose();
        }

        const overflowAnterior = document.body.style.overflow;
        document.body.style.overflow = "hidden";
        window.addEventListener("keydown", handleKeyDown);

        return () => {
            document.body.style.overflow = overflowAnterior;
            window.removeEventListener("keydown", handleKeyDown);
        };
    }, [open, onClose]);

    useEffect(() => {
        if (!open || type !== "pdf") {
            setPdfUrl(null);
            setCargandoPdf(false);
            setErrorPdf(null);
            return;
        }

        const controller = new AbortController();
        let urlTemporal: string | null = null;
        setPdfUrl(null);
        setCargandoPdf(true);
        setErrorPdf(null);

        fetch(src, { cache: "no-store", signal: controller.signal })
            .then(async (respuesta) => {
                if (!respuesta.ok) throw new Error("No se pudo cargar el documento PDF.");
                const tipoContenido = respuesta.headers.get("content-type") ?? "";
                if (!tipoContenido.toLowerCase().includes("application/pdf")) {
                    throw new Error("La ruta no devolvió un documento PDF.");
                }
                return respuesta.blob();
            })
            .then((archivo) => {
                if (controller.signal.aborted) return;
                urlTemporal = URL.createObjectURL(archivo);
                setPdfUrl(urlTemporal);
            })
            .catch((causa: unknown) => {
                if (causa instanceof DOMException && causa.name === "AbortError") return;
                setErrorPdf(causa instanceof Error ? causa.message : "No se pudo mostrar el PDF.");
            })
            .finally(() => {
                if (!controller.signal.aborted) setCargandoPdf(false);
            });

        return () => {
            controller.abort();
            if (urlTemporal) URL.revokeObjectURL(urlTemporal);
        };
    }, [open, src, type]);

    if (!open) return null;

    return (
        <div
            className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/75 p-3 backdrop-blur-sm sm:p-6"
            onMouseDown={(event) => {
                if (event.target === event.currentTarget) onClose();
            }}
        >
            <section
                role="dialog"
                aria-modal="true"
                aria-label={title}
                className="flex max-h-[94dvh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
            >
                <header className="flex items-center justify-between gap-3 border-b border-slate-200 px-4 py-3 sm:px-5">
                    <div className="min-w-0">
                        <h2 className="truncate font-bold text-[#123E70]">
                            {title}
                        </h2>
                        <p className="text-xs text-slate-500">
                            {type === "image"
                                ? "Previsualización de imagen"
                                : "Previsualización de documento"}
                        </p>
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                        {type !== "pdf" && <a
                            href={src}
                            target="_blank"
                            rel="noopener noreferrer"
                            title="Abrir en otra pestaña"
                            className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"
                        >
                            <ExternalLink className="h-5 w-5" />
                        </a>}

                        {type !== "page" && <a
                            href={src}
                            download={downloadName || true}
                            aria-label="Descargar documento"
                            title="Descargar"
                            className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"
                        >
                            <Download className="h-5 w-5" />
                        </a>}

                        {type !== "image" && <button
                            type="button"
                            disabled={type === "pdf" && (!pdfUrl || cargandoPdf || errorPdf !== null)}
                            onClick={() => {
                                frameRef.current?.contentWindow?.focus();
                                frameRef.current?.contentWindow?.print();
                            }}
                            title="Imprimir documento"
                            aria-label="Imprimir documento"
                            className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"
                        >
                            <Printer className="h-5 w-5" />
                        </button>}

                        <button
                            type="button"
                            onClick={onClose}
                            aria-label="Cerrar previsualización"
                            className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"
                        >
                            <X className="h-5 w-5" />
                        </button>
                    </div>
                </header>

                <div className="min-h-0 flex-1 overflow-auto bg-slate-100">
                    {type === "image" ? (
                        <div className="flex min-h-[300px] items-center justify-center p-3 sm:p-6">
                            <img
                                src={src}
                                alt={title}
                                className="max-h-[calc(94vh-100px)] max-w-full rounded-lg object-contain"
                            />
                        </div>
                    ) : type === "pdf" ? (
                        cargandoPdf || !pdfUrl ? (
                            <div className="flex min-h-[320px] items-center justify-center text-sm text-slate-500">Cargando PDF...</div>
                        ) : errorPdf ? (
                            <div role="alert" className="m-4 rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">{errorPdf}</div>
                        ) : pdfUrl ? (
                            <iframe
                                ref={frameRef}
                                src={pdfUrl}
                                title={title}
                                className="h-[min(75vh,700px)] min-h-[320px] w-full bg-white"
                            />
                        ) : null
                    ) : (
                        <iframe
                            ref={frameRef}
                            src={src}
                            title={title}
                            className="h-[min(75vh,700px)] min-h-[320px] w-full bg-white"
                        />
                    )}
                </div>
            </section>
        </div>
    );
}
