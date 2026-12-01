"use client";

import { useState, type ReactNode } from "react";
import { Eye } from "lucide-react";
import DocumentPreview from "@/components/shared/document-preview";

type Props = {
  titulo: string;
  src: string;
  nombreArchivo: string;
  className?: string;
  children?: ReactNode;
};

export function PrevisualizarPdf({ titulo, src, nombreArchivo, className, children = "Previsualizar" }: Props) {
  const [abierto, setAbierto] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setAbierto(true)}
        aria-label={`Previsualizar ${titulo}`}
        className={className ?? "inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1.5 text-xs font-semibold text-[#123E70] hover:bg-slate-50"}
      >
        <Eye className="h-3.5 w-3.5" />
        {children}
      </button>
      <DocumentPreview
        open={abierto}
        onClose={() => setAbierto(false)}
        title={titulo}
        src={src}
        type="pdf"
        downloadName={nombreArchivo}
      />
    </>
  );
}
