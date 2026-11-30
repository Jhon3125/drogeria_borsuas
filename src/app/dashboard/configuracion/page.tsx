import Link from "next/link";
import { ArrowRight, UsersRound } from "lucide-react";

import { exigirRol } from "@/lib/guard";
import { obtenerConfiguracionEmpresa } from "@/lib/configuracion/empresa";
import { prisma } from "@/lib/prisma";
import { guardarConfiguracion } from "./actions";
import { ConfiguracionTabs } from "./configuracion-tabs";

export const dynamic = "force-dynamic";

export default async function ConfiguracionPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const usuario = await exigirRol(["SUPER_ADMIN", "ADMIN"]);
  const params = await searchParams;
  const initialTab = params.tab === "alertas" || params.tab === "categorias" ? params.tab : "empresa";
  const [empresa, config, categorias] = await Promise.all([
    obtenerConfiguracionEmpresa(),
    prisma.configuracionSistema.findUnique({ where: { id: 1 }, select: { diasAlertaVencimiento: true } }),
    prisma.categoriaGasto.findMany({ orderBy: { nombre: "asc" }, select: { id: true, nombre: true, activa: true } }),
  ]);
  const datosEmpresa = {
    razonSocial: empresa?.razonSocial ?? "",
    nombreComercial: empresa?.nombreComercial ?? "",
    ruc: empresa?.ruc ?? "",
    direccionFiscal: empresa?.direccionFiscal ?? "",
    telefono: empresa?.telefono ?? "",
    correo: empresa?.correo ?? "",
    sitioWeb: empresa?.sitioWeb ?? "",
    logoLocal: empresa?.logoLocal ?? "",
    pieDocumento: empresa?.pieDocumento ?? "",
  };

  return <main className="mx-auto max-w-6xl space-y-6 pb-10">
    <header><p className="text-sm text-slate-500">Administración / Preferencias</p><h1 className="mt-1 text-3xl font-bold text-[#123E70]">Configuración</h1><p className="mt-2 text-sm text-slate-600">Administra la identidad empresarial, los catálogos y los parámetros generales del sistema.</p></header>
    <ConfiguracionTabs empresa={datosEmpresa} categorias={categorias} diasAlerta={config?.diasAlertaVencimiento ?? 30} guardarAlertas={guardarConfiguracion} initialTab={initialTab}/>
    {usuario.rol === "SUPER_ADMIN" && <section aria-labelledby="usuarios-acceso-heading" className="space-y-3"><div><h2 id="usuarios-acceso-heading" className="text-xl font-semibold text-[#123E70]">Usuarios y acceso</h2><p className="mt-1 text-sm text-slate-500">Administración de cuentas y asignación de roles del sistema.</p></div><article className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:flex-row sm:items-center sm:p-6"><div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-[#123E70]"><UsersRound className="h-5 w-5" aria-hidden="true"/></div><div className="min-w-0 flex-1"><h3 className="font-semibold text-slate-900">Administrar usuarios</h3><p className="mt-1 text-sm text-slate-600">Consulta usuarios y gestiona sus cuentas, roles y estado de acceso.</p></div><Link className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg bg-[#123E70] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#0d3159]" href="/dashboard/usuarios">Abrir usuarios <ArrowRight className="h-4 w-4" aria-hidden="true"/></Link></article></section>}
  </main>;
}
