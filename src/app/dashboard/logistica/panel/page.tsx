import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { exigirRol } from "@/lib/guard";

export default async function PanelLogistico() {
  const usuario = await exigirRol(["SUPER_ADMIN", "ADMIN", "ALMACEN", "CONDUCTOR"]);
  const conductor = usuario.rol === "CONDUCTOR";

  const hoy = new Date().toLocaleDateString("en-CA", {
    timeZone: "America/Lima",
  });

  const fechaInicio = new Date(`${hoy}T05:00:00.000Z`);
  const fechaFin = new Date(fechaInicio.getTime() + 24 * 60 * 60 * 1000);

  const filtro = conductor ? { hojaRuta: { conductorId: Number(usuario.id) } } : {};
  const filtroHoy = conductor ? { hojaRuta: { conductorId: Number(usuario.id), fecha: { gte: fechaInicio, lt: fechaFin } } } : { hojaRuta: { fecha: { gte: fechaInicio, lt: fechaFin } } };
  const [hoyDespachos, pendientes, enRuta, entregados, reprogramados, vehiculosActivos, conductoresActivos, recursosOcupados] = await Promise.all([
    prisma.despacho.findMany({ where: filtroHoy, include: { venta: { include: { cliente: { select: { razonSocial: true } } } }, hojaRuta: { include: { conductor: { select: { nombre: true } }, vehiculo: { select: { placa: true } } } } }, orderBy: { id: "desc" }, take: 80 }),
    prisma.despacho.count({ where: { ...filtro, estado: "PENDIENTE" } }),
    prisma.despacho.count({ where: { ...filtro, estado: "EN_RUTA" } }),
    prisma.despacho.count({ where: { ...filtro, estado: "ENTREGADO", entregadoEn: { gte: new Date(`${hoy}T05:00:00Z`), lt: new Date(new Date(`${hoy}T05:00:00Z`).getTime() + 86400000) } } }),
    prisma.despacho.count({ where: { ...filtro, estado: "REPROGRAMADO" } }),
    conductor ? Promise.resolve([] as { id: number }[]) : prisma.vehiculo.findMany({ where: { estado: true }, select: { id: true } }),
    conductor ? Promise.resolve([] as { id: number }[]) : prisma.usuario.findMany({ where: { rol: "CONDUCTOR", estado: "ACTIVO" }, select: { id: true } }),
    conductor ? Promise.resolve([] as { vehiculoId: number; conductorId: number }[]) : prisma.hojaRuta.findMany({
      where: { OR: [
        { fecha: { gte: fechaInicio, lt: fechaFin }, despachos: { some: { estado: { in: ["PENDIENTE", "SALIDA_CONFIRMADA", "EN_RUTA"] } } } },
        { despachos: { some: { estado: "REPROGRAMADO", salidaInventarioEn: { not: null }, devolucionInventarioEn: null } } },
      ] },
      select: { vehiculoId: true, conductorId: true },
    }),
  ]);
  const vehiculosOcupados = new Set(recursosOcupados.map((ruta) => ruta.vehiculoId));
  const conductoresOcupados = new Set(recursosOcupados.map((ruta) => ruta.conductorId));
  const vehiculos = vehiculosActivos.filter((recurso) => !vehiculosOcupados.has(recurso.id)).length;
  const conductores = conductoresActivos.filter((recurso) => !conductoresOcupados.has(recurso.id)).length;
  const rutaRecursos = usuario.rol === "SUPER_ADMIN" || usuario.rol === "ADMIN" ? "/dashboard/logistica/vehiculos" : "/dashboard/logistica/rutas";
  const resumen: [string, number, string][] = [["Pendientes", pendientes, "/dashboard/logistica/despachos"], ["En ruta", enRuta, "/dashboard/logistica/despachos"], ["Entregados hoy", entregados, "/dashboard/logistica/despachos"], ["Reprogramados", reprogramados, "/dashboard/logistica/despachos"], ["Vehículos disponibles hoy", vehiculos, rutaRecursos], ["Conductores disponibles hoy", conductores, "/dashboard/logistica/rutas"]];
  return <main className="mx-auto max-w-6xl space-y-6 pb-10">
    <header><p className="text-sm text-slate-500">Logística / Seguimiento</p><h1 className="text-3xl font-bold text-[#123E70]">Panel logístico</h1><p className="text-sm text-slate-500">Situación operativa de las entregas y recursos registrados.</p></header>
    <div className="flex flex-wrap gap-3"><Link className="rounded-lg bg-[#123E70] px-4 py-2 text-sm text-white" href="/dashboard/logistica/despachos">Ver despachos</Link><Link className="rounded-lg border bg-white px-4 py-2 text-sm" href="/dashboard/logistica/movimientos">Ver movimientos por lote</Link></div>
    <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{resumen.filter((_, i) => !conductor || i < 4).map(([nombre, cantidad, href]) => <Link key={nombre} href={href} aria-label={`Ver registros: ${nombre}`} className="rounded-xl border bg-white p-4 transition hover:border-sky-300 hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"><p className="text-sm text-slate-500">{nombre}</p><p className="mt-2 text-3xl font-bold text-[#123E70]">{cantidad}</p><span className="mt-2 block text-xs font-semibold text-sky-700">Ver registros</span></Link>)}</section>
    <section className="rounded-xl border bg-white p-5"><h2 className="mb-4 text-lg font-bold">Rutas programadas hoy ({hoyDespachos.length})</h2><div className="space-y-3">{hoyDespachos.map(d => <Link href={`/dashboard/logistica/despachos/${d.id}`} key={d.id} className="flex flex-wrap justify-between gap-2 border-b pb-3 text-sm hover:bg-slate-50"><div><strong>Despacho #{d.id} · Venta #{d.ventaId}</strong><p>{d.venta.cliente.razonSocial} · {d.hojaRuta ? `${d.hojaRuta.conductor.nombre} · ${d.hojaRuta.vehiculo.placa}` : "Sin ruta asignada"}</p></div><div className="font-semibold">{d.estado.replaceAll("_", " ")}</div></Link>)}{!hoyDespachos.length && <p className="text-sm text-slate-500">Sin rutas programadas para hoy.</p>}</div></section>
    <p className="text-xs text-slate-500">Pendientes, en ruta y reprogramados muestran el total histórico abierto; entregados muestra los confirmados hoy en horario de Lima.</p>
  </main>;
}
