"use client";

import { type ReactNode, useActionState, useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, CreditCard, Loader2, Plus, ReceiptText, RotateCcw, Wallet } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { anularGasto, actualizarGasto, crearGasto, guardarCategoriaGasto, registrarPagoGasto, registrarReversionGasto, type ResultadoGasto } from "./actions";

type Categoria = { id: number; nombre: string; activa: boolean };
type Proveedor = { id: number; razonSocial: string };
type DatosComun = { categorias: Categoria[]; proveedores: Proveedor[] };

const input = "mt-1 h-10 w-full rounded-lg border border-input bg-background px-3 text-sm";
const label = "block text-sm font-medium text-slate-700";
const hoyPeru = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const uuid = () => typeof crypto !== "undefined" ? crypto.randomUUID() : "";

function useClaveIdempotencia(almacenamiento: string) {
    const [clave, setClave] = useState("");
    useEffect(() => {
        const previa = sessionStorage.getItem(almacenamiento);
        const siguiente = previa || uuid();
        sessionStorage.setItem(almacenamiento, siguiente);
        setClave(siguiente);
    }, [almacenamiento]);
    const completar = useCallback(() => {
        sessionStorage.removeItem(almacenamiento);
        const siguiente = uuid();
        sessionStorage.setItem(almacenamiento, siguiente);
        setClave(siguiente);
    }, [almacenamiento]);
    return [clave, completar] as const;
}

function Mensaje({ estado }: { estado: ResultadoGasto }) {
    if (!estado?.ok && !estado?.error) return null;
    return <p role={estado.error ? "alert" : "status"} className={`rounded-lg p-3 text-sm ${estado.error ? "border border-rose-200 bg-rose-50 text-rose-700" : "border border-emerald-200 bg-emerald-50 text-emerald-800"}`}>{estado.error ?? estado.ok}</p>;
}

function SeccionFormulario({ titulo, children }: { titulo: string; children: ReactNode }) {
    return <section className="space-y-3 rounded-xl border border-slate-200 p-4">
        <h3 className="text-sm font-semibold text-[#123E70]">{titulo}</h3>
        {children}
    </section>;
}

function ModalFooter({ children }: { children: ReactNode }) {
    return <div className="flex shrink-0 flex-col-reverse gap-2 border-t bg-slate-50 px-5 py-3 sm:flex-row sm:justify-end">{children}</div>;
}

export function CrearGastoForm({ categorias, proveedores }: DatosComun) {
    const router = useRouter();
    const [abierto, setAbierto] = useState(false);
    const [estado, accion, pendiente] = useActionState(crearGasto, undefined);
    const [clave, completar] = useClaveIdempotencia("gastos:crear-inicial");
    const [pago, setPago] = useState(false);
    useEffect(() => {
        if (estado?.gastoId) {
            completar();
            setAbierto(false);
            router.push(`/dashboard/gastos/${estado.gastoId}`);
        }
    }, [estado?.gastoId, completar, router]);

    return <>
        <Button type="button" onClick={() => setAbierto(true)} className="gap-2 bg-[#123E70] hover:bg-[#0c315b]">
            <Plus className="h-4 w-4"/> Registrar gasto
        </Button>
        <Dialog open={abierto} onOpenChange={setAbierto}>
            <DialogContent className="flex max-h-[92dvh] w-[calc(100vw-1rem)] max-w-none flex-col gap-0 overflow-hidden p-0 sm:w-[calc(100vw-2rem)] sm:max-w-3xl">
                <DialogHeader className="shrink-0 border-b px-5 py-4 pr-12 sm:px-6">
                    <DialogTitle className="flex items-center gap-2 text-lg text-[#123E70]"><ReceiptText className="h-5 w-5"/> Registrar gasto</DialogTitle>
                    <DialogDescription>Registra la obligación y, si ya se pagó una parte, puedes anotarla en el mismo paso.</DialogDescription>
                </DialogHeader>
                <form action={accion} className="flex min-h-0 flex-1 flex-col">
                    <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4 sm:px-6">
                        <SeccionFormulario titulo="Información del gasto">
                            <div className="grid gap-3 sm:grid-cols-2">
                                <label className={label}>Categoría *<select required name="categoriaId" className={input}>{categorias.filter(c => c.activa).map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select></label>
                                <label className={label}>Proveedor<select name="proveedorId" defaultValue="" className={input}><option value="">Sin proveedor</option>{proveedores.map(p => <option key={p.id} value={p.id}>{p.razonSocial}</option>)}</select></label>
                                <label className={`${label} sm:col-span-2`}>Descripción<input name="descripcion" maxLength={2000} placeholder="Concepto del gasto" className={input}/></label>
                            </div>
                        </SeccionFormulario>
                        <SeccionFormulario titulo="Importe y fechas">
                            <div className="grid gap-3 sm:grid-cols-2">
                                <label className={label}>Importe total *<Input required name="monto" inputMode="decimal" placeholder="0.00" className="mt-1 h-10"/></label>
                                <label className={label}>Moneda *<select name="moneda" className={input}><option value="PEN">PEN</option><option value="USD">USD</option></select></label>
                                <label className={label}>Fecha del gasto *<Input required type="date" name="fecha" defaultValue={hoyPeru()} className="mt-1 h-10"/></label>
                                <label className={label}>Fecha de vencimiento<Input type="date" name="fechaVencimiento" className="mt-1 h-10"/></label>
                            </div>
                        </SeccionFormulario>
                        <SeccionFormulario titulo="Comprobante">
                            <div className="grid gap-3 sm:grid-cols-2">
                                <label className={label}>Tipo de comprobante<Input name="tipoComprobante" maxLength={50} className="mt-1 h-10"/></label>
                                <label className={label}>Número de comprobante<Input name="numeroComprobante" maxLength={120} className="mt-1 h-10"/></label>
                            </div>
                        </SeccionFormulario>
                        <SeccionFormulario titulo="Pago inicial">
                            <label className="flex cursor-pointer items-start gap-3 text-sm text-slate-700">
                                <input type="checkbox" checked={pago} onChange={e => setPago(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[#123E70]"/>
                                <span><span className="font-medium">Registrar un pago ahora</span><span className="mt-0.5 block text-xs text-slate-500">Opcional. El responsable se asigna desde la sesión autenticada.</span></span>
                            </label>
                            {pago && <div className="grid gap-3 border-t pt-3 sm:grid-cols-2">
                                <input type="hidden" name="claveIdempotencia" value={clave}/>
                                <label className={label}>Importe pagado *<Input required name="pagoInicialMonto" inputMode="decimal" placeholder="0.00" className="mt-1 h-10"/></label>
                                <label className={label}>Medio de pago *<select name="medioPago" className={input}><option value="TRANSFERENCIA">Transferencia</option><option value="EFECTIVO">Efectivo</option><option value="TARJETA">Tarjeta</option></select></label>
                                <label className={label}>Fecha del pago *<Input required type="date" name="pagoFecha" defaultValue={hoyPeru()} className="mt-1 h-10"/></label>
                                <label className={label}>Referencia<Input name="referencia" maxLength={150} className="mt-1 h-10"/></label>
                            </div>}
                        </SeccionFormulario>
                        <Mensaje estado={estado}/>
                    </div>
                    <ModalFooter>
                        <Button type="button" variant="outline" onClick={() => setAbierto(false)} disabled={pendiente}>Cancelar</Button>
                        <Button type="submit" disabled={pendiente || !categorias.some(c => c.activa) || (pago && !clave)} className="gap-2 bg-[#123E70] hover:bg-[#0c315b]">
                            {pendiente ? <Loader2 className="h-4 w-4 animate-spin"/> : <Check className="h-4 w-4"/>}{pendiente ? "Guardando…" : "Guardar gasto"}
                        </Button>
                    </ModalFooter>
                </form>
            </DialogContent>
        </Dialog>
    </>;
}

function FormCategoria({ categoria }: { categoria?: Categoria }) {
    const [estado, accion, pendiente] = useActionState(guardarCategoriaGasto, undefined);
    return <form action={accion} className="flex flex-wrap items-center gap-2">
        <input type="hidden" name="accion" value={categoria ? "ACTUALIZAR" : "CREAR"}/>
        {categoria && <input type="hidden" name="categoriaId" value={categoria.id}/>}
        <Input name="nombre" required minLength={2} maxLength={120} defaultValue={categoria?.nombre ?? ""} className="h-10 min-w-40 flex-1" aria-label="Nombre de categoría"/>
        <Button type="submit" variant={categoria ? "outline" : "default"} disabled={pendiente} className={!categoria ? "bg-[#123E70] hover:bg-[#0c315b]" : ""}>
            {pendiente ? <Loader2 className="h-4 w-4 animate-spin"/> : null}{categoria ? "Guardar nombre" : "Crear categoría"}
        </Button>
        <span className="basis-full"><Mensaje estado={estado}/></span>
    </form>;
}

function AlternarCategoria({ categoria }: { categoria: Categoria }) {
    const [estado, accion, pendiente] = useActionState(guardarCategoriaGasto, undefined);
    return <form action={accion} className="flex flex-wrap items-center gap-2">
        <input type="hidden" name="accion" value="ESTADO"/><input type="hidden" name="categoriaId" value={categoria.id}/><input type="hidden" name="nombre" value={categoria.nombre}/><input type="hidden" name="activa" value={String(!categoria.activa)}/>
        <Button type="submit" variant="outline" size="sm" disabled={pendiente} className={categoria.activa ? "text-rose-700" : "text-emerald-700"}>{pendiente ? <Loader2 className="h-4 w-4 animate-spin"/> : null}{categoria.activa ? "Desactivar" : "Activar"}</Button>
        <Mensaje estado={estado}/>
    </form>;
}

export function CategoriasGasto({ categorias }: { categorias: Categoria[] }) {
    const [abierto, setAbierto] = useState(false);
    return <>
        <Button type="button" variant="outline" onClick={() => setAbierto(true)}>Administrar categorías</Button>
        <Dialog open={abierto} onOpenChange={setAbierto}>
            <DialogContent className="flex max-h-[88dvh] w-[calc(100vw-1rem)] max-w-none flex-col gap-0 overflow-hidden p-0 sm:w-[calc(100vw-2rem)] sm:max-w-2xl">
                <DialogHeader className="shrink-0 border-b px-5 py-4 pr-12 sm:px-6">
                    <DialogTitle className="text-lg text-[#123E70]">Administrar categorías</DialogTitle>
                    <DialogDescription>Crea y mantiene el catálogo. Las categorías con gastos asociados se conservan y no se eliminan.</DialogDescription>
                </DialogHeader>
                <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-4 sm:px-6">
                    <section className="rounded-xl border bg-slate-50 p-4"><h3 className="mb-3 text-sm font-semibold text-[#123E70]">Nueva categoría</h3><FormCategoria/></section>
                    <section className="space-y-3"><div className="flex items-center justify-between"><h3 className="text-sm font-semibold text-[#123E70]">Categorías registradas</h3><span className="text-xs text-slate-500">{categorias.filter(c => c.activa).length} activas · {categorias.filter(c => !c.activa).length} inactivas</span></div>
                        {categorias.map(c => <article key={c.id} className="space-y-2 rounded-xl border p-3"><div className="flex flex-wrap items-center justify-between gap-2"><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${c.activa ? "bg-emerald-50 text-emerald-800" : "bg-slate-100 text-slate-600"}`}>{c.activa ? "Activa" : "Inactiva"}</span><AlternarCategoria categoria={c}/></div><FormCategoria categoria={c}/></article>)}
                        {categorias.length === 0 && <p className="rounded-lg border border-dashed p-5 text-center text-sm text-slate-500">No hay categorías registradas.</p>}
                    </section>
                </div>
                <ModalFooter><Button type="button" variant="outline" onClick={() => setAbierto(false)}>Cerrar</Button></ModalFooter>
            </DialogContent>
        </Dialog>
    </>;
}

type PagoDetalle = { id: number; monto: string; moneda: "PEN" | "USD"; fecha: string; medioPago: string; referencia: string | null; disponible: string; puedeCorregir: boolean };
type GastoDetalle = {
    id: number; categoriaId: number | null; descripcion: string; monto: string; moneda: "PEN" | "USD"; fecha: string; fechaVencimiento: string;
    proveedorId: number | null; tipoComprobante: string; numeroComprobante: string; motivoAnulacion: string; estado: string; saldo: string;
    anulado: boolean; tienePagos: boolean; pagos: PagoDetalle[];
};

export function GastosDetalleAcciones({ gasto, categorias, proveedores }: { gasto: GastoDetalle } & DatosComun) {
    return <div className="space-y-5">
        <div className="flex flex-wrap items-center gap-2">
            {!gasto.anulado && gasto.saldo !== "0.00" && <PagoForm gastoId={gasto.id} moneda={gasto.moneda} saldo={gasto.saldo}/>}
            {!gasto.anulado && !gasto.tienePagos && <EditarGastoForm gasto={gasto} categorias={categorias} proveedores={proveedores}/>}
            {!gasto.anulado && !gasto.tienePagos && <AnularForm gastoId={gasto.id}/>}
        </div>
        <section className="overflow-hidden rounded-2xl border bg-white">
            <div className="border-b px-5 py-4"><h2 className="font-semibold text-[#123E70]">Pagos y reversiones</h2><p className="mt-1 text-xs text-slate-500">Cada pago se conserva; las devoluciones y correcciones se registran por separado.</p></div>
            {gasto.pagos.length === 0 ? <p className="p-5 text-sm text-slate-500">Aún no hay pagos reales asociados.</p> : <div className="divide-y">{gasto.pagos.map(p => <article key={p.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div><b className="text-sm text-slate-800">Pago #{p.id} · {p.moneda} {p.monto}</b><p className="mt-1 text-xs text-slate-500">{p.fecha} · {p.medioPago}{p.referencia ? ` · ${p.referencia}` : ""}</p><p className="mt-1 text-xs text-slate-500">Disponible para devolución: {p.moneda} {p.disponible}</p></div>
                {!gasto.anulado && <div className="flex flex-wrap gap-2"><ReversionForm pago={p} tipo="DEVOLUCION_REAL"/>{p.puedeCorregir && <ReversionForm pago={p} tipo="CORRECCION_ERROR"/>}</div>}
            </article>)}</div>}
        </section>
    </div>;
}

function PagoForm({ gastoId, moneda, saldo }: { gastoId: number; moneda: string; saldo: string }) {
    const router = useRouter(); const [abierto, setAbierto] = useState(false);
    const [estado, accion, pendiente] = useActionState(registrarPagoGasto, undefined);
    const [clave, completar] = useClaveIdempotencia(`gastos:pago:${gastoId}`);
    useEffect(() => { if (estado?.ok) { completar(); setAbierto(false); router.refresh(); } }, [estado?.ok, completar, router]);
    return <>
        <Button type="button" onClick={() => setAbierto(true)} className="gap-2 bg-[#123E70] hover:bg-[#0c315b]"><CreditCard className="h-4 w-4"/> Registrar pago</Button>
        <Dialog open={abierto} onOpenChange={setAbierto}>
            <DialogContent className="flex max-h-[88dvh] w-[calc(100vw-1rem)] max-w-none flex-col gap-0 overflow-hidden p-0 sm:w-[calc(100vw-2rem)] sm:max-w-xl">
                <DialogHeader className="shrink-0 border-b px-5 py-4 pr-12"><DialogTitle className="text-lg text-[#123E70]">Registrar pago</DialogTitle><DialogDescription>Saldo pendiente: {moneda} {saldo}. El responsable se toma de la sesión autenticada.</DialogDescription></DialogHeader>
                <form action={accion} className="flex min-h-0 flex-1 flex-col"><input type="hidden" name="gastoId" value={gastoId}/><input type="hidden" name="claveIdempotencia" value={clave}/>
                    <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
                        <div className="grid gap-3 sm:grid-cols-2"><label className={label}>Importe *<Input required name="monto" inputMode="decimal" max={saldo} placeholder="0.00" className="mt-1 h-10"/></label><label className={label}>Fecha efectiva *<Input required type="date" name="fecha" defaultValue={hoyPeru()} className="mt-1 h-10"/></label><label className={label}>Medio de pago *<select name="medioPago" className={input}><option value="TRANSFERENCIA">Transferencia</option><option value="EFECTIVO">Efectivo</option><option value="TARJETA">Tarjeta</option></select></label><label className={label}>Referencia<Input name="referencia" maxLength={150} className="mt-1 h-10"/></label></div>
                        <Mensaje estado={estado}/>
                    </div>
                    <ModalFooter><Button type="button" variant="outline" onClick={() => setAbierto(false)} disabled={pendiente}>Cancelar</Button><Button type="submit" disabled={pendiente || !clave} className="gap-2 bg-[#123E70] hover:bg-[#0c315b]">{pendiente ? <Loader2 className="h-4 w-4 animate-spin"/> : <Wallet className="h-4 w-4"/>}{pendiente ? "Registrando…" : "Confirmar pago"}</Button></ModalFooter>
                </form>
            </DialogContent>
        </Dialog>
    </>;
}

function ReversionForm({ pago, tipo }: { pago: PagoDetalle; tipo: "DEVOLUCION_REAL" | "CORRECCION_ERROR" }) {
    const router = useRouter(); const [abierto, setAbierto] = useState(false); const [estado, accion, pendiente] = useActionState(registrarReversionGasto, undefined);
    const [clave, completar] = useClaveIdempotencia(`gastos:reversion:${pago.id}`);
    useEffect(() => { if (estado?.ok) { completar(); setAbierto(false); router.refresh(); } }, [estado?.ok, completar, router]);
    const esDevolucion = tipo === "DEVOLUCION_REAL";
    if (esDevolucion ? !pago.disponible || pago.disponible === "0.00" : !pago.puedeCorregir) return null;
    return <>
        <Button type="button" variant="outline" size="sm" onClick={() => setAbierto(true)} className={esDevolucion ? "text-sky-800" : "text-amber-800"}>{esDevolucion ? <RotateCcw className="h-4 w-4"/> : <ReceiptText className="h-4 w-4"/>}{esDevolucion ? "Devolución" : "Corregir error"}</Button>
        <Dialog open={abierto} onOpenChange={setAbierto}>
            <DialogContent className="flex max-h-[88dvh] w-[calc(100vw-1rem)] max-w-none flex-col gap-0 overflow-hidden p-0 sm:w-[calc(100vw-2rem)] sm:max-w-xl">
                <DialogHeader className="shrink-0 border-b px-5 py-4 pr-12"><DialogTitle className="text-lg text-[#123E70]">{esDevolucion ? "Registrar devolución real" : "Corregir pago erróneo"}</DialogTitle><DialogDescription>{esDevolucion ? `Disponible para devolver: ${pago.moneda} ${pago.disponible}. Se registrará una entrada en Caja.` : "La corrección debe ser completa y no registra movimiento de Caja."}</DialogDescription></DialogHeader>
                <form action={accion} className="flex min-h-0 flex-1 flex-col"><input type="hidden" name="pagoGastoId" value={pago.id}/><input type="hidden" name="claveIdempotencia" value={clave}/><input type="hidden" name="tipo" value={tipo}/>
                    <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
                        <div className="grid gap-3 sm:grid-cols-2"><label className={label}>Importe *<Input required name="monto" inputMode="decimal" defaultValue={esDevolucion ? "" : pago.monto} readOnly={!esDevolucion} max={esDevolucion ? pago.disponible : pago.monto} placeholder="0.00" className="mt-1 h-10"/></label><label className={label}>Fecha efectiva *<Input required type="date" name="fecha" defaultValue={hoyPeru()} className="mt-1 h-10"/></label>
                            {esDevolucion && <label className={label}>Medio de reintegro *<select name="medioReintegro" className={input}><option value="TRANSFERENCIA">Transferencia</option><option value="EFECTIVO">Efectivo</option><option value="TARJETA">Tarjeta</option></select></label>}
                            {esDevolucion && <label className={label}>Referencia<Input name="referencia" maxLength={150} className="mt-1 h-10"/></label>}
                            <label className={`${label} ${esDevolucion ? "sm:col-span-2" : ""}`}>Motivo *<Input required name="motivo" minLength={3} maxLength={2000} className="mt-1 h-10"/></label>
                        </div>
                        <Mensaje estado={estado}/>
                    </div>
                    <ModalFooter><Button type="button" variant="outline" onClick={() => setAbierto(false)} disabled={pendiente}>Cancelar</Button><Button type="submit" disabled={pendiente || !clave} className={esDevolucion ? "gap-2 bg-[#123E70] hover:bg-[#0c315b]" : "gap-2"}>{pendiente ? <Loader2 className="h-4 w-4 animate-spin"/> : esDevolucion ? <RotateCcw className="h-4 w-4"/> : <Check className="h-4 w-4"/>}{pendiente ? "Guardando…" : esDevolucion ? "Confirmar devolución" : "Confirmar corrección"}</Button></ModalFooter>
                </form>
            </DialogContent>
        </Dialog>
    </>;
}

function AnularForm({ gastoId }: { gastoId: number }) {
    const router = useRouter(); const [abierto, setAbierto] = useState(false); const [estado, accion, pendiente] = useActionState(anularGasto, undefined);
    useEffect(() => { if (estado?.ok) { setAbierto(false); router.refresh(); } }, [estado?.ok, router]);
    return <>
        <Button type="button" variant="outline" onClick={() => setAbierto(true)} className="text-rose-700">Anular gasto</Button>
        <Dialog open={abierto} onOpenChange={setAbierto}><DialogContent className="flex max-h-[85dvh] w-[calc(100vw-1rem)] max-w-none flex-col gap-0 overflow-hidden p-0 sm:w-[calc(100vw-2rem)] sm:max-w-lg">
            <DialogHeader className="border-b px-5 py-4 pr-12"><DialogTitle className="text-lg text-rose-800">Anular gasto</DialogTitle><DialogDescription>Solo se puede anular antes de registrar pagos. Esta operación no elimina el historial.</DialogDescription></DialogHeader>
            <form action={accion} className="flex min-h-0 flex-1 flex-col"><input type="hidden" name="gastoId" value={gastoId}/><div className="flex-1 space-y-4 overflow-y-auto px-5 py-4"><label className={label}>Motivo de anulación *<Input required name="motivo" minLength={3} maxLength={2000} className="mt-1 h-10"/></label><Mensaje estado={estado}/></div><ModalFooter><Button type="button" variant="outline" onClick={() => setAbierto(false)} disabled={pendiente}>Cancelar</Button><Button type="submit" variant="destructive" disabled={pendiente} className="gap-2">{pendiente ? <Loader2 className="h-4 w-4 animate-spin"/> : null}{pendiente ? "Anulando…" : "Confirmar anulación"}</Button></ModalFooter></form>
        </DialogContent></Dialog>
    </>;
}

function EditarGastoForm({ gasto, categorias, proveedores }: { gasto: GastoDetalle } & DatosComun) {
    const router = useRouter(); const [abierto, setAbierto] = useState(false); const [estado, accion, pendiente] = useActionState(actualizarGasto, undefined);
    useEffect(() => { if (estado?.ok) { setAbierto(false); router.refresh(); } }, [estado?.ok, router]);
    return <>
        <Button type="button" variant="outline" onClick={() => setAbierto(true)}>Editar gasto</Button>
        <Dialog open={abierto} onOpenChange={setAbierto}><DialogContent className="flex max-h-[92dvh] w-[calc(100vw-1rem)] max-w-none flex-col gap-0 overflow-hidden p-0 sm:w-[calc(100vw-2rem)] sm:max-w-2xl">
            <DialogHeader className="shrink-0 border-b px-5 py-4 pr-12"><DialogTitle className="text-lg text-[#123E70]">Editar gasto #{gasto.id}</DialogTitle><DialogDescription>Los datos financieros solo se pueden modificar antes de registrar pagos.</DialogDescription></DialogHeader>
            <form action={accion} className="flex min-h-0 flex-1 flex-col"><input type="hidden" name="gastoId" value={gasto.id}/><div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
                <div className="grid gap-3 sm:grid-cols-2"><label className={label}>Categoría *<select required name="categoriaId" defaultValue={gasto.categoriaId ?? ""} className={input}>{categorias.filter(c => c.activa || c.id === gasto.categoriaId).map(c => <option key={c.id} value={c.id}>{c.nombre}{c.activa ? "" : " (inactiva)"}</option>)}</select></label><label className={label}>Proveedor<select name="proveedorId" defaultValue={gasto.proveedorId ?? ""} className={input}><option value="">Sin proveedor</option>{proveedores.map(p => <option key={p.id} value={p.id}>{p.razonSocial}</option>)}</select></label>
                    <label className={label}>Importe *<Input required name="monto" defaultValue={gasto.monto} inputMode="decimal" className="mt-1 h-10"/></label><label className={label}>Moneda *<select name="moneda" defaultValue={gasto.moneda} className={input}><option value="PEN">PEN</option><option value="USD">USD</option></select></label>
                    <label className={label}>Fecha del gasto *<Input required type="date" name="fecha" defaultValue={gasto.fecha} className="mt-1 h-10"/></label><label className={label}>Fecha de vencimiento<Input type="date" name="fechaVencimiento" defaultValue={gasto.fechaVencimiento} className="mt-1 h-10"/></label>
                    <label className={label}>Tipo de comprobante<Input name="tipoComprobante" defaultValue={gasto.tipoComprobante} maxLength={50} className="mt-1 h-10"/></label><label className={label}>Número de comprobante<Input name="numeroComprobante" defaultValue={gasto.numeroComprobante} maxLength={120} className="mt-1 h-10"/></label>
                    <label className={`${label} sm:col-span-2`}>Descripción<Input name="descripcion" defaultValue={gasto.descripcion} maxLength={2000} className="mt-1 h-10"/></label><label className={`${label} sm:col-span-2`}>Motivo de edición *<Input required name="motivo" minLength={3} maxLength={2000} className="mt-1 h-10"/></label>
                </div><Mensaje estado={estado}/>
            </div><ModalFooter><Button type="button" variant="outline" onClick={() => setAbierto(false)} disabled={pendiente}>Cancelar</Button><Button type="submit" disabled={pendiente} className="gap-2 bg-[#123E70] hover:bg-[#0c315b]">{pendiente ? <Loader2 className="h-4 w-4 animate-spin"/> : <Check className="h-4 w-4"/>}{pendiente ? "Guardando…" : "Guardar cambios"}</Button></ModalFooter></form>
        </DialogContent></Dialog>
    </>;
}
