"use client";

import { useActionState, useState } from "react";
import Image from "next/image";
import { BellRing, Building2, Loader2, Tags } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CategoriasGasto } from "../gastos/gastos-forms";
import { guardarConfiguracionEmpresa, type ResultadoConfiguracionEmpresa } from "./actions";

type Categoria = { id: number; nombre: string; activa: boolean };
type Empresa = {
  razonSocial: string; nombreComercial: string; ruc: string; direccionFiscal: string;
  telefono: string; correo: string; sitioWeb: string; logoLocal: string; pieDocumento: string;
};
type TabId = "empresa" | "categorias" | "alertas";

const campo = "mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-800 outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-100";
const etiqueta = "block text-sm font-medium text-slate-700";

export function ConfiguracionTabs({ empresa, categorias, diasAlerta, guardarAlertas, initialTab = "empresa" }: {
  empresa: Empresa; categorias: Categoria[]; diasAlerta: number;
  guardarAlertas: (formulario: FormData) => void | Promise<void>;
  initialTab?: TabId;
}) {
  const [activa, setActiva] = useState<TabId>(initialTab);
  const tabs = [
    { id: "empresa" as const, label: "Empresa", detalle: "Datos de la empresa", Icon: Building2 },
    { id: "categorias" as const, label: "Categorías", detalle: "Categorías de gastos", Icon: Tags },
    { id: "alertas" as const, label: "Alertas", detalle: "Alertas y parámetros", Icon: BellRing },
  ];

  return <>
    <div role="tablist" aria-label="Secciones de configuración" className="grid grid-cols-3 rounded-xl border border-slate-200 bg-white p-1 shadow-sm">
      {tabs.map(({ id, label, Icon }) => <button key={id} id={`tab-${id}`} type="button" role="tab" aria-selected={activa === id} aria-controls={`panel-${id}`} onClick={() => setActiva(id)} className={`flex min-h-11 items-center justify-center gap-2 rounded-lg px-2 py-2 text-sm font-semibold transition sm:px-4 ${activa === id ? "bg-[#123E70] text-white shadow-sm" : "text-slate-600 hover:bg-slate-50 hover:text-[#123E70]"}`}><Icon className="h-4 w-4 shrink-0" aria-hidden="true"/><span>{label}</span></button>)}
    </div>

    {activa === "empresa" && <section id="panel-empresa" role="tabpanel" aria-labelledby="tab-empresa" className="space-y-5">
      <header><h2 className="text-xl font-semibold text-[#123E70]">Datos de la empresa</h2><p className="mt-1 text-sm text-slate-500">Estos datos podrán utilizarse en los PDF y reportes exportados por el ERP.</p></header>
      <EmpresaForm empresa={empresa}/>
    </section>}

    {activa === "categorias" && <section id="panel-categorias" role="tabpanel" aria-labelledby="tab-categorias" className="space-y-5">
      <header><h2 className="text-xl font-semibold text-[#123E70]">Categorías de gastos</h2><p className="mt-1 text-sm text-slate-500">Gestiona el catálogo utilizado al registrar gastos. Las categorías inactivas y sus relaciones históricas se conservan.</p></header>
      <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="font-semibold text-slate-900">Catálogo de categorías</h3><p className="mt-1 text-sm text-slate-500">{categorias.filter(c => c.activa).length} activas · {categorias.filter(c => !c.activa).length} inactivas</p></div><CategoriasGasto categorias={categorias}/></div></article>
    </section>}

    {activa === "alertas" && <section id="panel-alertas" role="tabpanel" aria-labelledby="tab-alertas" className="space-y-5">
      <header><h2 className="text-xl font-semibold text-[#123E70]">Alertas y parámetros</h2><p className="mt-1 text-sm text-slate-500">Configura con cuánta anticipación se notificará el vencimiento de lotes.</p></header>
      <form action={guardarAlertas} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex items-start gap-4"><div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-sky-700"><BellRing className="h-5 w-5" aria-hidden="true"/></div><div className="min-w-0 flex-1"><h3 className="font-semibold text-slate-900">Alertas de vencimiento de lotes</h3><p className="mt-1 text-sm text-slate-600">El sistema avisará cuando un lote entre en el período configurado antes de su fecha de vencimiento.</p><label className={`${etiqueta} mt-4 block max-w-sm`}>Días de anticipación<input className={campo} type="number" min={1} max={365} name="diasAlertaVencimiento" defaultValue={diasAlerta} required/></label><Button className="mt-4 bg-[#123E70] hover:bg-[#0d3159]">Guardar parámetro</Button></div></div>
      </form>
    </section>}
  </>;
}

function EmpresaForm({ empresa }: { empresa: Empresa }) {
  const [estado, guardar, pendiente] = useActionState<ResultadoConfiguracionEmpresa, FormData>(guardarConfiguracionEmpresa, undefined);
  const [draft, setDraft] = useState(empresa);
  const cambiar = (nombre: keyof Empresa, valor: string) => setDraft(actual => ({ ...actual, [nombre]: valor }));
  const logoPrevisualizable = draft.logoLocal.startsWith("/") && !draft.logoLocal.startsWith("//") && !draft.logoLocal.includes("..") && !draft.logoLocal.includes("\\");
  return <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_280px]">
    <form action={guardar} className="space-y-5">
      <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6"><div><h3 className="font-semibold text-[#123E70]">Identidad empresarial</h3><p className="mt-1 text-xs text-slate-500">Los campos pueden quedar vacíos hasta completar la información corporativa.</p></div>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className={etiqueta}>Razón social<input name="razonSocial" maxLength={180} value={draft.razonSocial} onChange={e => cambiar("razonSocial", e.target.value)} className={campo}/></label>
          <label className={etiqueta}>Nombre comercial<input name="nombreComercial" maxLength={180} value={draft.nombreComercial} onChange={e => cambiar("nombreComercial", e.target.value)} className={campo}/></label>
          <label className={etiqueta}>RUC<input name="ruc" inputMode="numeric" maxLength={11} pattern="[0-9]{11}" value={draft.ruc} onChange={e => cambiar("ruc", e.target.value)} placeholder="11 dígitos" className={campo}/><span className="mt-1 block text-xs font-normal text-slate-500">Se valida longitud, dígitos y checksum.</span></label>
          <label className={etiqueta}>Logotipo · ruta local<input name="logoLocal" maxLength={500} value={draft.logoLocal} onChange={e => cambiar("logoLocal", e.target.value)} placeholder="Ruta de imagen local existente" className={campo}/><span className="mt-1 block text-xs font-normal text-slate-500">No se suben archivos. La ruta debe apuntar a una imagen existente en public/.</span></label>
        </div>
      </section>
      <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6"><div><h3 className="font-semibold text-[#123E70]">Información de contacto y documentos</h3></div>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className={`${etiqueta} sm:col-span-2`}>Dirección fiscal<input name="direccionFiscal" maxLength={300} value={draft.direccionFiscal} onChange={e => cambiar("direccionFiscal", e.target.value)} className={campo}/></label>
          <label className={etiqueta}>Teléfono<input name="telefono" maxLength={40} value={draft.telefono} onChange={e => cambiar("telefono", e.target.value)} className={campo}/></label>
          <label className={etiqueta}>Correo electrónico<input name="correo" type="email" maxLength={254} value={draft.correo} onChange={e => cambiar("correo", e.target.value)} className={campo}/></label>
          <label className={`${etiqueta} sm:col-span-2`}>Sitio web<input name="sitioWeb" type="url" maxLength={255} value={draft.sitioWeb} onChange={e => cambiar("sitioWeb", e.target.value)} placeholder="https://" className={campo}/></label>
          <label className={`${etiqueta} sm:col-span-2`}>Texto institucional del pie de documentos<textarea name="pieDocumento" maxLength={1000} value={draft.pieDocumento} onChange={e => cambiar("pieDocumento", e.target.value)} rows={3} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-100"/></label>
        </div>
      </section>
      <div aria-live="polite">{estado?.error && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{estado.error}</p>}{estado?.ok && <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{estado.ok}</p>}</div>
      <div className="flex justify-end"><Button type="submit" disabled={pendiente} className="min-w-36 bg-[#123E70] hover:bg-[#0d3159]">{pendiente && <Loader2 className="mr-2 h-4 w-4 animate-spin"/>}{pendiente ? "Guardando…" : "Guardar datos"}</Button></div>
    </form>
    <aside className="h-fit rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><h3 className="font-semibold text-[#123E70]">Vista previa</h3><p className="mt-1 text-xs text-slate-500">Identidad corporativa en documentos</p><div className="mt-4 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-5 text-center">{logoPrevisualizable ? <Image src={draft.logoLocal} alt="Logotipo empresarial" width={160} height={64} unoptimized className="mx-auto mb-4 max-h-16 max-w-40 object-contain"/> : <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-xl bg-blue-50 text-[#123E70]"><Building2 className="h-7 w-7"/></div>}<p className="font-bold text-[#123E70]">{draft.razonSocial || draft.nombreComercial || "Razón social"}</p>{draft.nombreComercial && draft.razonSocial && <p className="mt-1 text-xs text-slate-600">{draft.nombreComercial}</p>}{draft.ruc && <p className="mt-2 text-xs text-slate-500">RUC: {draft.ruc}</p>}<div className="my-4 border-t border-slate-200"/><p className="whitespace-pre-line text-xs text-slate-500">{draft.pieDocumento || "Texto institucional del pie de documentos"}</p></div></aside>
  </div>;
}
