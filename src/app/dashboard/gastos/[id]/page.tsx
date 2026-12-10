import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { ArrowLeft, CalendarDays, FileText, UserRound } from "lucide-react";

import { Prisma } from "@/generated/prisma/client";
import { exigirRol } from "@/lib/guard";
import { prisma } from "@/lib/prisma";
import { calcularGasto, estadoVencimiento } from "@/lib/gastos/calculos";
import { GastosDetalleAcciones } from "../gastos-forms";

const fmtFecha = (fecha: Date) => fecha.toLocaleDateString("es-PE", { timeZone: "America/Lima", dateStyle: "medium" });
const fmtMonto = (moneda: string, monto: Prisma.Decimal) => `${moneda === "USD" ? "US$" : "S/"} ${monto.toFixed(2)}`;

export default async function DetalleGastoPage({ params }: { params: Promise<{ id: string }> }) {
    await exigirRol(["SUPER_ADMIN", "ADMIN"]);
    const { id: idTexto } = await params;
    const id = Number(idTexto);
    if (!Number.isSafeInteger(id) || id <= 0) notFound();

    const [gasto, categorias, proveedoresActivos] = await Promise.all([
        prisma.gasto.findUnique({ where: { id }, include: {
            categoria: { select: { id: true, nombre: true } },
            proveedor: { select: { id: true, razonSocial: true } },
            responsable: { select: { nombre: true } },
            anuladoPor: { select: { nombre: true } },
            pagos: { orderBy: { fecha: "desc" }, include: {
                responsable: { select: { nombre: true } },
                reversiones: { orderBy: { fecha: "asc" }, include: { responsable: { select: { nombre: true } } } },
            } },
            historial: { orderBy: [{ fecha: "desc" }, { id: "desc" }], include: {
                usuario: { select: { nombre: true } },
                pagoGasto: { select: { monto: true, medioPago: true } },
                reversion: { select: { monto: true, tipo: true } },
            } },
        } }),
        prisma.categoriaGasto.findMany({ orderBy: { nombre: "asc" }, select: { id: true, nombre: true, activa: true } }),
        prisma.proveedor.findMany({ where: { estado: true }, orderBy: { razonSocial: "asc" }, take: 500, select: { id: true, razonSocial: true } }),
    ]);
    if (!gasto) notFound();

    const proveedorInactivo = gasto.proveedorId && !proveedoresActivos.some(p => p.id === gasto.proveedorId)
        ? await prisma.proveedor.findUnique({ where: { id: gasto.proveedorId }, select: { id: true, razonSocial: true } })
        : null;
    const proveedores = proveedorInactivo ? [...proveedoresActivos, proveedorInactivo] : proveedoresActivos;
    const calc = calcularGasto(gasto);
    const vencimiento = estadoVencimiento(gasto.fechaVencimiento, calc.saldo);
    const simbolo = gasto.moneda === "USD" ? "US$" : "S/";
    const pagos = gasto.pagos.map(p => {
        const reversiones = p.reversiones;
        const devuelto = reversiones.filter(r => r.tipo === "DEVOLUCION_REAL").reduce((t, r) => t.add(r.monto), new Prisma.Decimal(0));
        const corregido = reversiones.some(r => r.tipo === "CORRECCION_ERROR");
        return {
            id: p.id,
            monto: p.monto.toFixed(2),
            moneda: gasto.moneda,
            fecha: fmtFecha(p.fecha),
            medioPago: p.medioPago,
            referencia: p.referencia,
            disponible: corregido ? "0.00" : p.monto.sub(devuelto).toFixed(2),
            puedeCorregir: reversiones.length === 0,
        };
    });
    const gastoCliente = {
        id: gasto.id,
        categoriaId: gasto.categoriaId,
        descripcion: gasto.descripcion ?? "",
        monto: gasto.monto.toFixed(2),
        moneda: gasto.moneda,
        fecha: gasto.fecha.toISOString().slice(0, 10),
        fechaVencimiento: gasto.fechaVencimiento?.toISOString().slice(0, 10) ?? "",
        proveedorId: gasto.proveedorId,
        tipoComprobante: gasto.tipoComprobante ?? "",
        numeroComprobante: gasto.numeroComprobante ?? "",
        motivoAnulacion: gasto.motivoAnulacion ?? "",
        estado: calc.estado,
        saldo: gasto.anuladoEn ? "0.00" : Prisma.Decimal.max(calc.saldo, 0).toFixed(2),
        anulado: Boolean(gasto.anuladoEn),
        tienePagos: gasto.pagos.length > 0,
        pagos,
    };
    const etiqueta = calc.estado === "PAGADO" ? "Pagado" : calc.estado === "PARCIAL" ? "Parcial" : calc.estado === "ANULADO" ? "Anulado" : "Pendiente";
    const claseEstado = calc.estado === "PAGADO" ? "bg-emerald-50 text-emerald-800" : calc.estado === "PARCIAL" ? "bg-violet-50 text-violet-800" : calc.estado === "ANULADO" ? "bg-slate-100 text-slate-600" : "bg-amber-50 text-amber-800";

    return <main className="mx-auto max-w-6xl space-y-6 pb-10">
        <header className="space-y-4">
            <Link href="/dashboard/gastos" className="inline-flex items-center gap-2 text-sm font-medium text-sky-700 hover:underline"><ArrowLeft className="h-4 w-4"/> Volver al directorio</Link>
            <div className="flex flex-wrap items-start justify-between gap-4">
                <div><p className="text-xs text-slate-500">Gestión / Finanzas / Gastos</p><h1 className="mt-1 text-3xl font-bold text-[#123E70]">Gasto #{gasto.id}</h1><p className="mt-1 text-sm text-slate-600">{gasto.categoria?.nombre ?? gasto.categoriaNombreRegistrado} · {gasto.descripcion || "Sin descripción"}</p></div>
                <div className="flex flex-wrap items-center gap-2"><span className={`rounded-full px-3 py-1.5 text-sm font-semibold ${claseEstado}`}>{etiqueta}</span>{calc.efectivo.isZero() && calc.devoluciones.gt(0) && <span className="rounded-full bg-sky-50 px-3 py-1.5 text-sm font-semibold text-sky-800">Devuelto totalmente</span>}</div>
            </div>
        </header>

        {gasto.anuladoEn && <section className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700"><b>Anulado el {fmtFecha(gasto.anuladoEn)}</b> por {gasto.anuladoPor?.nombre ?? "usuario"}. <span className="text-slate-600">Motivo: {gasto.motivoAnulacion}</span></section>}

        <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Tarjeta titulo="Importe original" valor={fmtMonto(gasto.moneda, gasto.monto)}/>
            <Tarjeta titulo="Gasto efectivo" valor={fmtMonto(gasto.moneda, calc.efectivo)}/>
            <Tarjeta titulo="Neto pagado" valor={fmtMonto(gasto.moneda, calc.netoPagado)}/>
            <Tarjeta titulo="Saldo pendiente" valor={gasto.anuladoEn ? "—" : fmtMonto(gasto.moneda, Prisma.Decimal.max(calc.saldo, 0))} destacado/>
        </section>

        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
            <div className="border-b px-5 py-4"><h2 className="font-semibold text-[#123E70]">Información del gasto</h2></div>
            <div className="grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-3">
                <Dato icono={<CalendarDays className="h-4 w-4"/>} titulo="Fecha del gasto" valor={fmtFecha(gasto.fecha)}/>
                <Dato icono={<CalendarDays className="h-4 w-4"/>} titulo="Vencimiento" valor={gasto.fechaVencimiento ? `${fmtFecha(gasto.fechaVencimiento)} · ${vencimiento === "VENCIDO" ? "Vencido" : vencimiento === "PROXIMO" ? "Próximo a vencer" : "Al día"}` : "Sin vencimiento"}/>
                <Dato icono={<UserRound className="h-4 w-4"/>} titulo="Proveedor" valor={gasto.proveedor?.razonSocial ?? "Sin proveedor"}/>
                <Dato icono={<UserRound className="h-4 w-4"/>} titulo="Responsable" valor={gasto.responsable.nombre}/>
                <Dato icono={<FileText className="h-4 w-4"/>} titulo="Comprobante" valor={[gasto.tipoComprobante, gasto.numeroComprobante].filter(Boolean).join(" · ") || "Sin comprobante"}/>
                <Dato titulo="Moneda" valor={gasto.moneda}/>
            </div>
        </section>

        <GastosDetalleAcciones gasto={gastoCliente} categorias={categorias} proveedores={proveedores}/>

        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
            <div className="border-b px-5 py-4"><h2 className="font-semibold text-[#123E70]">Historial de operaciones</h2><p className="mt-1 text-xs text-slate-500">Registro cronológico con usuario, fecha y detalle de cada operación.</p></div>
            {gasto.historial.length ? <ol className="divide-y">{gasto.historial.map(h => <li key={h.id} className="grid gap-2 px-5 py-4 sm:grid-cols-[minmax(140px,190px)_1fr]">
                <time className="text-xs text-slate-500">{new Intl.DateTimeFormat("es-PE", { timeZone: "America/Lima", dateStyle: "medium", timeStyle: "short" }).format(h.fecha)}</time>
                <div><div className="flex flex-wrap items-center justify-between gap-2"><b className="text-sm text-slate-800">{labelHistorial(h.tipo)}</b><span className="text-xs text-slate-500">{h.usuario.nombre}</span></div><p className="mt-1 text-sm text-slate-700">{h.descripcion || "—"}</p>{h.motivo && <p className="mt-1 text-sm text-slate-600">Motivo: {h.motivo}</p>}</div>
            </li>)}</ol> : <p className="p-5 text-sm text-slate-500">No hay operaciones registradas.</p>}
        </section>
    </main>;
}

function Tarjeta({ titulo, valor, destacado = false }: { titulo: string; valor: string; destacado?: boolean }) {
    return <div className={`rounded-xl border p-4 ${destacado ? "border-sky-200 bg-sky-50" : "border-slate-200 bg-white"}`}><p className="text-xs text-slate-500">{titulo}</p><p className="mt-2 text-xl font-bold text-[#123E70]">{valor}</p></div>;
}

function Dato({ titulo, valor, icono }: { titulo: string; valor: string; icono?: ReactNode }) {
    return <div><p className="flex items-center gap-1.5 text-xs text-slate-500">{icono}{titulo}</p><p className="mt-1 text-sm font-medium text-slate-800">{valor}</p></div>;
}

function labelHistorial(tipo: string) {
    return ({ CREACION: "Creación", EDICION: "Edición", PAGO_REGISTRADO: "Pago registrado", REVERSION_REGISTRADA: "Devolución o corrección", ANULACION: "Anulación", IMPORTACION_LEGADA: "Importación histórica" } as Record<string, string>)[tipo] ?? tipo;
}
