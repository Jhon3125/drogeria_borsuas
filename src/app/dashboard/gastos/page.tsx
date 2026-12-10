import Link from "next/link";
import { Prisma } from "@/generated/prisma/client";
import { exigirRol } from "@/lib/guard";
import { prisma } from "@/lib/prisma";
import { calcularGasto, estadoVencimiento } from "@/lib/gastos/calculos";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CrearGastoForm } from "./gastos-forms";
import { BadgeDollarSign, ReceiptText, Search } from "lucide-react";

type Params = { q?: string; estado?: string; categoria?: string; moneda?: string; desde?: string; hasta?: string; pagina?: string };
const estados = ["PENDIENTE", "PARCIAL", "PAGADO", "ANULADO"] as const;
const divisas = ["PEN", "USD"] as const;
function fechaLima(valor?: string, fin = false) {
    if (!valor || !/^\d{4}-\d{2}-\d{2}$/.test(valor)) return null;
    const calendario = new Date(`${valor}T12:00:00.000Z`);
    if (Number.isNaN(calendario.getTime()) || calendario.toISOString().slice(0, 10) !== valor) return null;
    const fecha = new Date(`${valor}T${fin ? "23:59:59.999" : "00:00:00.000"}-05:00`);
    return Number.isNaN(fecha.getTime()) ? null : fecha;
}
function fechaInput(fecha: Date) {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima", year: "numeric", month: "2-digit", day: "2-digit" }).format(fecha);
}
function dinero(moneda: "PEN" | "USD", importe: Prisma.Decimal) {
    return `${moneda === "USD" ? "US$" : "S/"} ${importe.toFixed(2)}`;
}
function badgeEstado(estado: string) {
    const clases: Record<string, string> = { PENDIENTE: "bg-amber-50 text-amber-800", PARCIAL: "bg-violet-50 text-violet-800", PAGADO: "bg-emerald-50 text-emerald-800", ANULADO: "bg-slate-100 text-slate-600" };
    return <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${clases[estado]}`}>{estado === "PAGADO" ? "Pagado" : estado === "PARCIAL" ? "Parcial" : estado === "ANULADO" ? "Anulado" : "Pendiente"}</span>;
}

export default async function GastosPage({ searchParams }: { searchParams: Promise<Params> }) {
    await exigirRol(["SUPER_ADMIN", "ADMIN"]);
    const p = await searchParams;
    const q = (p.q ?? "").trim().slice(0, 100);
    const estado = estados.find(e => e === p.estado) ?? null;
    const moneda = divisas.find(m => m === p.moneda) ?? null;
    const categoriaId = /^\d+$/.test(p.categoria ?? "") ? Number(p.categoria) : null;
    const paginaSolicitada = Number(p.pagina);
    const pagina = Number.isSafeInteger(paginaSolicitada) && paginaSolicitada > 0 ? paginaSolicitada : 1;
    const desdeTexto = p.desde && fechaLima(p.desde) ? p.desde : "";
    const hastaTexto = p.hasta && fechaLima(p.hasta, true) ? p.hasta : "";
    const desde = fechaLima(desdeTexto), hasta = fechaLima(hastaTexto, true);
    const rangoValido = !desdeTexto || !hastaTexto || Boolean(desde && hasta && desde <= hasta);
    const limite = 20;
    const whereSql = Prisma.sql`
        WHERE (${q} = '' OR g."id"::text ILIKE '%' || ${q} || '%' OR g."tipoGasto" ILIKE '%' || ${q} || '%' OR COALESCE(c."nombre", '') ILIKE '%' || ${q} || '%' OR COALESCE(g."descripcion", '') ILIKE '%' || ${q} || '%' OR COALESCE(pv."razonSocial", '') ILIKE '%' || ${q} || '%')
          AND (${categoriaId}::int IS NULL OR g."categoriaId" = ${categoriaId})
          AND (${moneda}::text IS NULL OR g."moneda"::text = ${moneda})
          AND (${desde}::timestamp IS NULL OR g."fecha" >= ${desde})
          AND (${hasta}::timestamp IS NULL OR g."fecha" <= ${hasta})
          AND (${estado}::text IS NULL OR CASE
                WHEN g."anuladoEn" IS NOT NULL THEN 'ANULADO'
                WHEN g."monto" - COALESCE(r."devoluciones", 0) = 0 THEN 'PAGADO'
                WHEN COALESCE(pg."pagado", 0) - COALESCE(r."devoluciones", 0) - COALESCE(r."correcciones", 0) <= 0 THEN 'PENDIENTE'
                WHEN (g."monto" - COALESCE(r."devoluciones", 0)) - (COALESCE(pg."pagado", 0) - COALESCE(r."devoluciones", 0) - COALESCE(r."correcciones", 0)) <= 0 THEN 'PAGADO'
                ELSE 'PARCIAL' END = ${estado})`;
    const ctes = Prisma.sql`
        WITH pg AS (SELECT "gastoId", SUM("monto") AS "pagado" FROM "PagoGasto" GROUP BY "gastoId"),
        r AS (SELECT "gastoId", SUM("monto") FILTER (WHERE "tipo" = 'DEVOLUCION_REAL') AS "devoluciones", SUM("monto") FILTER (WHERE "tipo" = 'CORRECCION_ERROR') AS "correcciones" FROM "ReversionPagoGasto" GROUP BY "gastoId")`;
    const [identificadores, resumen, total, categorias, proveedores] = await Promise.all([
        rangoValido ? prisma.$queryRaw<{ id: number }[]>(Prisma.sql`${ctes} SELECT g."id" FROM "Gasto" g LEFT JOIN "CategoriaGasto" c ON c."id" = g."categoriaId" LEFT JOIN "Proveedor" pv ON pv."id" = g."proveedorId" LEFT JOIN pg ON pg."gastoId" = g."id" LEFT JOIN r ON r."gastoId" = g."id" ${whereSql} ORDER BY g."fecha" DESC, g."id" DESC LIMIT ${limite} OFFSET ${(pagina - 1) * limite}`) : Promise.resolve([]),
        rangoValido ? prisma.$queryRaw<{ moneda: "PEN" | "USD"; total: Prisma.Decimal; efectivo: Prisma.Decimal; pagado: Prisma.Decimal; saldo: Prisma.Decimal }[]>(Prisma.sql`${ctes} SELECT g."moneda", SUM(g."monto") AS "total", SUM(CASE WHEN g."anuladoEn" IS NULL THEN g."monto" - COALESCE(r."devoluciones", 0) ELSE 0 END) AS "efectivo", SUM(CASE WHEN g."anuladoEn" IS NULL THEN COALESCE(pg."pagado", 0) - COALESCE(r."devoluciones", 0) - COALESCE(r."correcciones", 0) ELSE 0 END) AS "pagado", SUM(CASE WHEN g."anuladoEn" IS NULL THEN GREATEST(0, (g."monto" - COALESCE(r."devoluciones", 0)) - (COALESCE(pg."pagado", 0) - COALESCE(r."devoluciones", 0) - COALESCE(r."correcciones", 0))) ELSE 0 END) AS "saldo" FROM "Gasto" g LEFT JOIN "CategoriaGasto" c ON c."id" = g."categoriaId" LEFT JOIN "Proveedor" pv ON pv."id" = g."proveedorId" LEFT JOIN pg ON pg."gastoId" = g."id" LEFT JOIN r ON r."gastoId" = g."id" ${whereSql} GROUP BY g."moneda"`) : Promise.resolve([]),
        rangoValido ? prisma.$queryRaw<{ total: number }[]>(Prisma.sql`${ctes} SELECT COUNT(*)::int AS "total" FROM "Gasto" g LEFT JOIN "CategoriaGasto" c ON c."id" = g."categoriaId" LEFT JOIN "Proveedor" pv ON pv."id" = g."proveedorId" LEFT JOIN pg ON pg."gastoId" = g."id" LEFT JOIN r ON r."gastoId" = g."id" ${whereSql}`) : Promise.resolve([{ total: 0 }]),
        prisma.categoriaGasto.findMany({ orderBy: { nombre: "asc" }, select: { id: true, nombre: true, activa: true } }),
        prisma.proveedor.findMany({ where: { estado: true }, orderBy: { razonSocial: "asc" }, take: 500, select: { id: true, razonSocial: true } }),
    ]);
    const totalRegistros = total[0]?.total ?? 0;
    const paginas = Math.max(1, Math.ceil(totalRegistros / limite));
    const paginaActual = Math.min(pagina, paginas);
    const idsPagina = paginaActual === pagina ? identificadores : rangoValido ? await prisma.$queryRaw<{ id: number }[]>(Prisma.sql`${ctes} SELECT g."id" FROM "Gasto" g LEFT JOIN "CategoriaGasto" c ON c."id" = g."categoriaId" LEFT JOIN "Proveedor" pv ON pv."id" = g."proveedorId" LEFT JOIN pg ON pg."gastoId" = g."id" LEFT JOIN r ON r."gastoId" = g."id" ${whereSql} ORDER BY g."fecha" DESC, g."id" DESC LIMIT ${limite} OFFSET ${(paginaActual - 1) * limite}`) : [];
    const ids = idsPagina.map(row => row.id);
    const gastosDb = ids.length ? await prisma.gasto.findMany({ where: { id: { in: ids } }, include: { categoria: { select: { nombre: true } }, proveedor: { select: { razonSocial: true } }, responsable: { select: { nombre: true } }, pagos: { select: { monto: true, reversiones: { select: { tipo: true, monto: true } } } } } }) : [];
    const porId = new Map(gastosDb.map(g => [g.id, g]));
    const gastos = ids.map(id => porId.get(id)).filter((g): g is NonNullable<typeof g> => Boolean(g));
    const resPEN = resumen.find(x => x.moneda === "PEN"); const resUSD = resumen.find(x => x.moneda === "USD");
    const opcionesQuery = new URLSearchParams({ ...(q ? { q } : {}), ...(estado ? { estado } : {}), ...(categoriaId ? { categoria: String(categoriaId) } : {}), ...(moneda ? { moneda } : {}), ...(desdeTexto ? { desde: desdeTexto } : {}), ...(hastaTexto ? { hasta: hastaTexto } : {}) });
    const hrefPagina = (n: number) => `/dashboard/gastos?${new URLSearchParams([...opcionesQuery.entries(), ["pagina", String(n)]])}`;

    return <main className="mx-auto max-w-[1500px] space-y-6 pb-10">
        <header className="flex flex-wrap items-end justify-between gap-4"><div><p className="text-xs text-slate-500">Gestión / Finanzas</p><h1 className="mt-1 flex items-center gap-2 text-3xl font-bold text-[#123E70]"><ReceiptText className="h-7 w-7"/> Gastos</h1><p className="mt-1 text-sm text-slate-600">Obligaciones y pagos operativos, con seguimiento de saldos y devoluciones.</p></div><div className="flex flex-wrap gap-2"><CrearGastoForm categorias={categorias} proveedores={proveedores}/><Link href="/dashboard/configuracion" className="inline-flex items-center rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-[#123E70] hover:bg-slate-50">Administrar categorías en Configuración</Link></div></header>
        <section className="grid gap-4 lg:grid-cols-2">{([ ["PEN", resPEN], ["USD", resUSD] ] as const).map(([m, r]) => <article key={m} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><div className="flex items-center justify-between"><div><p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Resumen en</p><h2 className="mt-1 text-xl font-bold text-[#123E70]">{m}</h2></div><span className="rounded-xl bg-blue-50 p-3 text-[#123E70]"><BadgeDollarSign className="h-5 w-5"/></span></div><div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4"><div><p className="text-xs text-slate-500">Importe original</p><p className="mt-1 text-sm font-semibold">{dinero(m, r?.total ?? new Prisma.Decimal(0))}</p></div><div><p className="text-xs text-slate-500">Gasto efectivo</p><p className="mt-1 text-sm font-semibold">{dinero(m, r?.efectivo ?? new Prisma.Decimal(0))}</p></div><div><p className="text-xs text-slate-500">Neto pagado</p><p className="mt-1 text-sm font-semibold">{dinero(m, r?.pagado ?? new Prisma.Decimal(0))}</p></div><div><p className="text-xs text-slate-500">Pendiente</p><p className="mt-1 text-sm font-semibold text-amber-800">{dinero(m, r?.saldo ?? new Prisma.Decimal(0))}</p></div></div></article>)}</section>
        <section className="overflow-hidden rounded-2xl border bg-white">
            <div className="border-b p-5"><h2 className="font-semibold text-[#123E70]">Directorio de gastos</h2><p className="mt-1 text-xs text-slate-500">Indicadores monetarios separados por divisa. Los estados se calculan desde pagos y reversiones.</p>
                <form method="get" className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-7">
                    <label className="relative lg:col-span-2"><Search className="absolute left-3 top-3 h-4 w-4 text-slate-400"/><input name="q" defaultValue={q} placeholder="Buscar descripción, categoría, proveedor…" className="h-10 w-full rounded-lg border pl-9 pr-3 text-sm"/></label>
                    <select name="categoria" defaultValue={categoriaId ?? ""} className="h-10 rounded-lg border px-2 text-sm"><option value="">Todas las categorías</option>{categorias.map(c => <option key={c.id} value={c.id}>{c.nombre}{c.activa ? "" : " (inactiva)"}</option>)}</select>
                    <select name="estado" defaultValue={estado ?? ""} className="h-10 rounded-lg border px-2 text-sm"><option value="">Todos los estados</option>{estados.map(e => <option key={e} value={e}>{e}</option>)}</select>
                    <select name="moneda" defaultValue={moneda ?? ""} className="h-10 rounded-lg border px-2 text-sm"><option value="">Todas las monedas</option>{divisas.map(m => <option key={m}>{m}</option>)}</select>
                    <input type="date" name="desde" defaultValue={desdeTexto} className="h-10 rounded-lg border px-2 text-sm" aria-label="Desde"/>
                    <div className="flex gap-2"><input type="date" name="hasta" defaultValue={hastaTexto} className="h-10 min-w-0 flex-1 rounded-lg border px-2 text-sm" aria-label="Hasta"/><button className="h-10 rounded-lg bg-[#123E70] px-3 text-sm font-semibold text-white">Filtrar</button></div>
                </form>{!rangoValido && <p role="alert" className="mt-3 text-sm text-rose-700">El rango de fechas no es válido.</p>}
            </div>
            <Table className="min-w-[1250px] text-left">
                <TableHeader><TableRow className="bg-slate-50 text-xs text-slate-500 hover:bg-slate-50">{["Fecha / categoría", "Gasto / proveedor", "Vencimiento", "Moneda", "Importe", "Efectivo", "Neto pagado", "Saldo", "Estado", ""].map(h => <TableHead key={h} className="px-3 py-3 text-xs text-slate-500">{h}</TableHead>)}</TableRow></TableHeader>
                <TableBody>
                    {gastos.map(g => {
                        const calc = calcularGasto(g);
                        const vencimiento = estadoVencimiento(g.fechaVencimiento, g.anuladoEn ? new Prisma.Decimal(0) : calc.saldo);
                        return <TableRow key={g.id} className="align-top">
                            <TableCell className="px-3 py-3"><div>{g.fecha.toLocaleDateString("es-PE", { timeZone: "America/Lima" })}</div><div className="text-xs text-slate-500">{g.categoria?.nombre ?? g.categoriaNombreRegistrado}</div></TableCell>
                            <TableCell className="max-w-64 px-3 py-3"><div className="truncate font-medium">{g.descripcion || "Sin descripción"}</div><div className="truncate text-xs text-slate-500">{g.proveedor?.razonSocial ?? "Sin proveedor"}</div></TableCell>
                            <TableCell className="px-3 py-3"><div>{g.fechaVencimiento?.toLocaleDateString("es-PE", { timeZone: "America/Lima" }) ?? "—"}</div><div className={`text-xs ${vencimiento === "VENCIDO" ? "text-rose-700" : vencimiento === "PROXIMO" ? "text-amber-700" : "text-slate-500"}`}>{vencimiento === "VENCIDO" ? "Vencido" : vencimiento === "PROXIMO" ? "Próximo a vencer" : "Al día"}</div></TableCell>
                            <TableCell className="px-3 py-3">{g.moneda}</TableCell>
                            <TableCell className="px-3 py-3">{dinero(g.moneda, g.monto)}</TableCell>
                            <TableCell className="px-3 py-3">{dinero(g.moneda, calc.efectivo)}</TableCell>
                            <TableCell className="px-3 py-3">{dinero(g.moneda, calc.netoPagado)}</TableCell>
                            <TableCell className="px-3 py-3 font-semibold">{g.anuladoEn ? "—" : dinero(g.moneda, calc.saldo)}</TableCell>
                            <TableCell className="px-3 py-3"><div>{badgeEstado(calc.estado)}</div>{calc.efectivo.isZero() && calc.devoluciones.gt(0) && <span className="mt-1 inline-block text-xs font-medium text-sky-700">Devuelto totalmente</span>}</TableCell>
                            <TableCell className="px-3 py-3"><Link href={`/dashboard/gastos/${g.id}`} className="whitespace-nowrap font-semibold text-sky-700 hover:underline">Ver detalle</Link></TableCell>
                        </TableRow>;
                    })}
                    {gastos.length === 0 && <TableRow><TableCell colSpan={10} className="px-4 py-12 text-center text-slate-500">{rangoValido ? "No hay gastos para los filtros seleccionados." : "Corrige el rango de fechas."}</TableCell></TableRow>}
                </TableBody>
            </Table>
            <footer className="flex items-center justify-between border-t p-4 text-sm"><span className="text-slate-500">{totalRegistros} gastos · página {paginaActual} de {paginas}</span><div className="flex gap-2"><Link aria-disabled={paginaActual <= 1} className={`rounded-lg border px-3 py-2 ${paginaActual <= 1 ? "pointer-events-none text-slate-300" : "text-[#123E70]"}`} href={hrefPagina(Math.max(1, paginaActual - 1))}>Anterior</Link><Link aria-disabled={paginaActual >= paginas} className={`rounded-lg border px-3 py-2 ${paginaActual >= paginas ? "pointer-events-none text-slate-300" : "text-[#123E70]"}`} href={hrefPagina(Math.min(paginas, paginaActual + 1))}>Siguiente</Link></div></footer>
        </section>
    </main>;
}
