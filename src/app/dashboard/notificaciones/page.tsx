import Link from "next/link";
import { Prisma } from "@/generated/prisma/client";
import type { CategoriaNotificacion, PrioridadNotificacion } from "@/generated/prisma/enums";
import { prisma } from "@/lib/prisma";
import { usuarioVigente } from "@/lib/guard";
import { MarcarHistorialLeida } from "./historial-cliente";

const POR_PAGINA = 20;
const CATEGORIAS: Record<string, string> = {
    INVENTARIO: "Inventario", COMPRAS: "Compras", VENTAS: "Ventas",
    LOGISTICA: "Logística", FINANZAS: "Finanzas", SISTEMA: "Sistema",
};

type Params = Promise<Record<string, string | string[] | undefined>>;

function valor(params: Record<string, string | string[] | undefined>, clave: string) {
    const item = params[clave];
    return typeof item === "string" ? item : "";
}

function fechaValida(texto: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(texto)) return undefined;
    const fecha = new Date(`${texto}T00:00:00.000Z`);
    return Number.isNaN(fecha.getTime()) || fecha.toISOString().slice(0, 10) !== texto
        ? undefined
        : fecha;
}

function urlPagina(pagina: number, filtros: Record<string, string>) {
    const params = new URLSearchParams();
    for (const [clave, valorFiltro] of Object.entries(filtros)) {
        if (valorFiltro) params.set(clave, valorFiltro);
    }
    params.set("page", String(pagina));
    return `/dashboard/notificaciones?${params.toString()}`;
}

export default async function HistorialNotificacionesPage({ searchParams }: { searchParams: Params }) {
    const [usuario, params] = await Promise.all([usuarioVigente(), searchParams]);
    const usuarioId = Number(usuario.id);
    const categoria = valor(params, "categoria");
    const prioridad = valor(params, "prioridad");
    const lectura = valor(params, "lectura");
    const estado = valor(params, "estado");
    const busqueda = valor(params, "q").trim().slice(0, 120);
    const desdeTexto = valor(params, "desde");
    const hastaTexto = valor(params, "hasta");
    const desde = fechaValida(desdeTexto);
    const hasta = fechaValida(hastaTexto);
    const paginaSolicitada = Number.parseInt(valor(params, "page"), 10);
    const pagina = Number.isSafeInteger(paginaSolicitada) && paginaSolicitada > 0 ? paginaSolicitada : 1;

    const filtros: Record<string, string> = {
        categoria: ["INVENTARIO", "COMPRAS", "VENTAS", "LOGISTICA", "FINANZAS", "SISTEMA"].includes(categoria) ? categoria : "",
        prioridad: ["INFO", "ADVERTENCIA", "CRITICA"].includes(prioridad) ? prioridad : "",
        lectura: ["leida", "no_leida"].includes(lectura) ? lectura : "",
        estado: ["pendiente", "resuelta"].includes(estado) ? estado : "",
        q: busqueda,
        desde: desde ? desdeTexto : "",
        hasta: hasta ? hastaTexto : "",
    };

    const condiciones: Prisma.NotificacionWhereInput[] = [
        { usuarioId },
        ...(filtros.categoria ? [{ categoria: filtros.categoria as CategoriaNotificacion }] : []),
        ...(filtros.prioridad ? [{ prioridad: filtros.prioridad as PrioridadNotificacion }] : []),
        ...(filtros.lectura === "leida" ? [{ leidaEn: { not: null } }] : []),
        ...(filtros.lectura === "no_leida" ? [{ leidaEn: null }] : []),
        ...(filtros.estado === "resuelta" ? [{ resueltaEn: { not: null } }] : []),
        ...(filtros.estado === "pendiente" ? [{ resueltaEn: null }] : []),
        ...(filtros.desde || filtros.hasta ? [{ creadaEn: {
            ...(desde ? { gte: desde } : {}),
            ...(hasta ? { lt: new Date(hasta.getTime() + 86400000) } : {}),
        } }] : []),
        ...(busqueda ? [{ OR: [
            { titulo: { contains: busqueda, mode: "insensitive" as const } },
            { mensaje: { contains: busqueda, mode: "insensitive" as const } },
        ] }] : []),
    ];
    const where = { AND: condiciones };
    const total = await prisma.notificacion.count({ where });
    const totalPaginas = Math.max(1, Math.ceil(total / POR_PAGINA));
    const paginaActual = Math.min(pagina, totalPaginas);
    const notificaciones = await prisma.notificacion.findMany({
        where,
        orderBy: [{ creadaEn: "desc" }, { id: "desc" }],
        skip: (paginaActual - 1) * POR_PAGINA,
        take: POR_PAGINA,
        select: {
            id: true, categoria: true, prioridad: true, titulo: true, mensaje: true,
            enlace: true, leidaEn: true, resueltaEn: true, creadaEn: true,
        },
    });

    return (
        <main className="mx-auto max-w-6xl space-y-5">
            <header>
                <p className="text-sm text-slate-500">Sistema / Notificaciones</p>
                <h1 className="text-3xl font-bold text-[#123E70]">Historial de notificaciones</h1>
                <p className="text-sm text-slate-500">Consulta y filtra tus notificaciones. Se muestran {total} resultados.</p>
            </header>

            <form method="get" className="grid gap-3 rounded-xl border bg-white p-4 sm:grid-cols-2 lg:grid-cols-4">
                <label className="text-xs font-semibold text-slate-600">Categoría
                    <select name="categoria" defaultValue={filtros.categoria} className="mt-1 block w-full rounded-lg border p-2 text-sm">
                        <option value="">Todas</option>{Object.entries(CATEGORIAS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                    </select>
                </label>
                <label className="text-xs font-semibold text-slate-600">Prioridad
                    <select name="prioridad" defaultValue={filtros.prioridad} className="mt-1 block w-full rounded-lg border p-2 text-sm">
                        <option value="">Todas</option><option value="INFO">Informativa</option><option value="ADVERTENCIA">Advertencia</option><option value="CRITICA">Crítica</option>
                    </select>
                </label>
                <label className="text-xs font-semibold text-slate-600">Lectura
                    <select name="lectura" defaultValue={filtros.lectura} className="mt-1 block w-full rounded-lg border p-2 text-sm">
                        <option value="">Todas</option><option value="leida">Leída</option><option value="no_leida">No leída</option>
                    </select>
                </label>
                <label className="text-xs font-semibold text-slate-600">Estado
                    <select name="estado" defaultValue={filtros.estado} className="mt-1 block w-full rounded-lg border p-2 text-sm">
                        <option value="">Todos</option><option value="pendiente">Pendiente</option><option value="resuelta">Resuelta</option>
                    </select>
                </label>
                <label className="text-xs font-semibold text-slate-600">Desde
                    <input type="date" name="desde" defaultValue={filtros.desde} className="mt-1 block w-full rounded-lg border p-2 text-sm" />
                </label>
                <label className="text-xs font-semibold text-slate-600">Hasta
                    <input type="date" name="hasta" defaultValue={filtros.hasta} className="mt-1 block w-full rounded-lg border p-2 text-sm" />
                </label>
                <label className="text-xs font-semibold text-slate-600 sm:col-span-2">Buscar en título o mensaje
                    <input type="search" name="q" maxLength={120} defaultValue={filtros.q} placeholder="Escribe para buscar" className="mt-1 block w-full rounded-lg border p-2 text-sm" />
                </label>
                <div className="flex items-end gap-2">
                    <button className="rounded-lg bg-[#123E70] px-4 py-2 text-sm font-semibold text-white">Filtrar</button>
                    <Link href="/dashboard/notificaciones" className="rounded-lg border px-4 py-2 text-sm font-semibold text-slate-600">Limpiar</Link>
                </div>
            </form>

            <section className="overflow-hidden rounded-xl border bg-white">
                {notificaciones.length === 0 ? <p className="p-8 text-center text-sm text-slate-500">No hay notificaciones para estos filtros.</p> : (
                    <div className="divide-y">
                        {notificaciones.map((item) => <article key={item.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between">
                            <div className="min-w-0">
                                <div className="mb-1 flex flex-wrap items-center gap-2 text-xs">
                                    <span className="font-semibold text-slate-500">{CATEGORIAS[item.categoria] ?? item.categoria}</span>
                                    <span className="rounded-full bg-slate-100 px-2 py-0.5 font-semibold">{item.prioridad}</span>
                                    <span className={`rounded-full px-2 py-0.5 font-semibold ${item.resueltaEn ? "bg-slate-100 text-slate-600" : "bg-amber-50 text-amber-700"}`}>{item.resueltaEn ? "Resuelta" : "Pendiente"}</span>
                                    <span className={`rounded-full px-2 py-0.5 font-semibold ${item.leidaEn ? "bg-slate-100 text-slate-600" : "bg-blue-50 text-blue-700"}`}>{item.leidaEn ? "Leída" : "No leída"}</span>
                                </div>
                                <h2 className="font-semibold text-slate-900">{item.titulo}</h2>
                                <p className="mt-1 whitespace-pre-wrap text-sm text-slate-600">{item.mensaje}</p>
                                <time dateTime={item.creadaEn.toISOString()} className="mt-2 block text-xs text-slate-400">{item.creadaEn.toLocaleString("es-PE", { timeZone: "America/Lima" })}</time>
                            </div>
                            <div className="flex shrink-0 items-center gap-2">
                                {!item.leidaEn && <MarcarHistorialLeida id={item.id} />}
                                {item.enlace && <Link href={item.enlace} className="rounded-lg border px-2.5 py-1.5 text-xs font-semibold text-[#123E70] hover:bg-blue-50">Abrir módulo</Link>}
                            </div>
                        </article>)}
                    </div>
                )}
            </section>

            <nav aria-label="Paginación del historial" className="flex items-center justify-between text-sm">
                <span className="text-slate-500">Página {paginaActual} de {totalPaginas}</span>
                <div className="flex gap-2">
                    {paginaActual > 1 && <Link href={urlPagina(paginaActual - 1, filtros)} className="rounded-lg border bg-white px-3 py-2">Anterior</Link>}
                    {paginaActual < totalPaginas && <Link href={urlPagina(paginaActual + 1, filtros)} className="rounded-lg border bg-white px-3 py-2">Siguiente</Link>}
                </div>
            </nav>
        </main>
    );
}
