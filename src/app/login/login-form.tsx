"use client";

import { useActionState, useState } from "react";
import { Eye, EyeOff, LockKeyhole, Mail } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { iniciarSesion } from "./actions";

export function LoginForm() {
    const [mostrarPassword, setMostrarPassword] = useState(false);
    const [error, formAction, pendiente] = useActionState(iniciarSesion, undefined);

    return (
        <form action={formAction} className="space-y-5">
            <div className="space-y-2">
                <Label htmlFor="email" className="text-sm font-semibold text-slate-700">Correo electrónico</Label>
                <div className="relative">
                    <Mail aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input id="email" name="email" type="email" autoComplete="username" required placeholder="usuario@empresa.com" className="h-12 w-full rounded-xl border border-slate-200 bg-slate-50 pl-11 pr-4 text-base text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-sky-500 focus:bg-white focus:ring-4 focus:ring-sky-100" />
                </div>
            </div>
            <div className="space-y-2">
                <Label htmlFor="password" className="text-sm font-semibold text-slate-700">Contraseña</Label>
                <div className="relative">
                    <LockKeyhole aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input id="password" name="password" type={mostrarPassword ? "text" : "password"} autoComplete="current-password" required placeholder="Ingresa tu contraseña" className="h-12 w-full rounded-xl border border-slate-200 bg-slate-50 pl-11 pr-12 text-base text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-sky-500 focus:bg-white focus:ring-4 focus:ring-sky-100" />
                    <button type="button" onClick={() => setMostrarPassword((mostrar) => !mostrar)} aria-label={mostrarPassword ? "Ocultar contraseña" : "Mostrar contraseña"} aria-pressed={mostrarPassword} className="absolute right-2 top-1/2 inline-flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-slate-500 transition hover:bg-slate-200 hover:text-[#123E70] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500">
                        {mostrarPassword ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
                    </button>
                </div>
            </div>
            {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700">{error}</p>}
            <Button type="submit" className="h-12 w-full rounded-xl bg-[#123E70] text-base font-semibold shadow-sm hover:bg-[#0b315c]" disabled={pendiente}>
                {pendiente ? "Ingresando..." : "Ingresar"}
            </Button>
        </form>
    );
}
