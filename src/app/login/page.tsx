import Image from "next/image";
import { Pill, ShieldCheck } from "lucide-react";
import { LoginForm } from "./login-form";

export default function LoginPage() {
    return (
        <main className="relative isolate flex min-h-dvh items-center justify-center overflow-hidden bg-[#f0f5fa] px-4 py-8 sm:px-6">
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
                <div className="absolute -left-32 -top-40 h-[28rem] w-[28rem] rounded-full bg-emerald-100/70 blur-3xl" />
                <div className="absolute -bottom-48 -right-24 h-[34rem] w-[34rem] rounded-full bg-sky-100/80 blur-3xl" />
                <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(255,255,255,0.82),transparent_65%)]" />
            </div>

            <section className="w-full max-w-md overflow-hidden rounded-3xl border border-white/80 bg-white shadow-[0_28px_90px_rgba(18,62,112,0.14)]">
                <div className="h-1.5 bg-gradient-to-r from-emerald-600 via-emerald-500 to-sky-500" />
                <div className="px-6 pb-7 pt-8 sm:px-10 sm:pb-9 sm:pt-9">
                    <div className="mb-6 flex justify-center">
                        <Image src="/branding/borsuas-logo.png" alt="Droguería Borsuas" width={360} height={100} priority className="h-auto w-[min(100%,17rem)] object-contain" />
                    </div>
                    <div className="mb-7 text-center">
                        <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700">
                            <Pill className="h-5 w-5" aria-hidden="true" />
                        </div>
                        <h1 className="text-2xl font-bold tracking-tight text-[#123E70]">Bienvenido a Borsuas ERP</h1>
                        <p className="mt-2 text-sm leading-6 text-slate-500">Ingresa con tus credenciales para continuar al sistema.</p>
                    </div>
                    <LoginForm />
                    <div className="mt-6 flex items-center justify-center gap-2 border-t border-slate-100 pt-5 text-xs text-slate-500">
                        <ShieldCheck className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                        Acceso protegido para personal autorizado
                    </div>
                </div>
            </section>
        </main>
    );
}
