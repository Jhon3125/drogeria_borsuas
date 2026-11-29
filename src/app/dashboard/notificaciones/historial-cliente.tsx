"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check } from "lucide-react";
import { marcarNotificacionLeida } from "@/app/dashboard/notificaciones/actions";

export function MarcarHistorialLeida({ id }: { id: number }) {
    const router = useRouter();
    const [procesando, setProcesando] = useState(false);

    return (
        <button
            type="button"
            disabled={procesando}
            onClick={async () => {
                setProcesando(true);
                try {
                    await marcarNotificacionLeida(id);
                    router.refresh();
                } finally {
                    setProcesando(false);
                }
            }}
            className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-50 disabled:opacity-50"
        >
            <Check size={14} /> Marcar leída
        </button>
    );
}
