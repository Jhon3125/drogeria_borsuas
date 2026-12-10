import Link from "next/link";
import {
  ArrowRight, Building2, Boxes, CarFront, ChartPie, CheckCircle2,
  ClipboardList, CreditCard, FileCheck, FileText, History, LayoutDashboard,
  Package, PackageSearch, Receipt, ReceiptText, Route, Scale, Settings,
  ShieldCheck, ShoppingBasket, ShoppingCart, Sparkles, Tags, Target, Truck,
  UserRoundCog, Users, UsersRound, Wallet, WalletCards, AlertTriangle,
  type LucideIcon,
} from "lucide-react";
import { usuarioVigente } from "@/lib/guard";
import { prisma } from "@/lib/prisma";
import { Prisma } from "@/generated/prisma/client";
import { ETIQUETA_ROL, NAVEGACION, type IconoNav } from "@/lib/navegacion";
import type { RolUsuario } from "@/generated/prisma/enums";
import { MetricCard } from "@/components/dashboard/metric-card";
import { GraficoVentas, GraficoCotizaciones } from "@/components/dashboard/grafico-ventas";

const ICONOS: Record<IconoNav, LucideIcon> = {
  "layout-dashboard": LayoutDashboard,
  "users-round": UsersRound,
  target: Target,
  "file-text": FileText,
  "shopping-cart": ShoppingCart,
  package: Package,
  tags: Tags,
  boxes: Boxes,
  "building-2": Building2,
  "shopping-basket": ShoppingBasket,
  "package-search": PackageSearch,
  truck: Truck,
  route: Route,
  "car-front": CarFront,
  "wallet-cards": WalletCards,
  "receipt-text": ReceiptText,
  "file-check": FileCheck,
  receipt: Receipt,
  scale: Scale,
  "chart-pie": ChartPie,
  history: History,
  sparkles: Sparkles,
  settings: Settings,
  "user-round-cog": UserRoundCog,
};
const DESCRIPCIONES: Record<string, string> = {
  "/dashboard/clientes": "Fichas y seguimiento de clientes.",
  "/dashboard/ventas/crm": "Gestiona tu embudo de oportunidades.",
  "/dashboard/cotizaciones": "Cotizaciones, versiones y estados.",
  "/dashboard/ventas": "Ventas y preparación de pedidos.",
  "/dashboard/caja": "Consulta cobros y pagos recibidos.",
  "/dashboard/cuentas-por-cobrar": "Seguimiento de saldos pendientes.",
  "/dashboard/logistica/despachos": "Entregas, fotografías e historial.",
  "/dashboard/logistica/rutas": "Programación de hojas de ruta.",
  "/dashboard/reportes": "Indicadores y análisis empresarial.",
  "/dashboard/gastos": "Registro y revisión de gastos.",
  "/dashboard/productos": "Catálogo de productos.",
  "/dashboard/inventario": "Existencias y movimientos de stock.",
  "/dashboard/compras": "Gestión de compras.",
};
const dinero = (n: number, moneda: "PEN" | "USD") => `${moneda === "PEN" ? "S/" : "USD"} ${n.toLocaleString("es-PE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const PARTES_MES_PERU = new Intl.DateTimeFormat("en-US", { timeZone: "America/Lima", year: "numeric", month: "numeric" });
function mesCalendarioPeru(fecha: Date) {
  const partes = PARTES_MES_PERU.formatToParts(fecha);
  return {
    anio: Number(partes.find((parte) => parte.type === "year")?.value),
    mes: Number(partes.find((parte) => parte.type === "month")?.value),
  };
}

export default async function DashboardPage() {
  const usuario = await usuarioVigente();
  const rol: RolUsuario = usuario.rol;
  const modulos = NAVEGACION.filter((m) => m.href !== "/dashboard" && m.roles.includes(rol));
  const catalogo = (["SUPER_ADMIN", "ADMIN", "COMPRAS", "COMERCIAL"] as RolUsuario[]).includes(rol);
  const comercial = (["SUPER_ADMIN", "ADMIN", "COMERCIAL"] as RolUsuario[]).includes(rol);
  const superAdmin = rol === "SUPER_ADMIN";
  const ahora = new Date();
  const { anio: anioActual, mes: mesActual } = mesCalendarioPeru(ahora);
  // Lima se mantiene en UTC-5: cada mes comienza a las 05:00 UTC del día 1.
  const inicioMesActual = new Date(Date.UTC(anioActual, mesActual - 1, 1, 5));
  const inicioGrafico = new Date(Date.UTC(anioActual, mesActual - 6, 1, 5));
  const indiceMesInicial = anioActual * 12 + mesActual - 1 - 5;
  const meses = Array.from({ length: 6 }, (_, i) => {
    const fecha = new Date(Date.UTC(anioActual, mesActual - 6 + i, 1, 5));
    return { etiqueta: fecha.toLocaleDateString("es-PE", { month: "short", timeZone: "America/Lima" }), soles: 0, dolares: 0, cantidad: 0 };
  });

  const [totalProductos, productosActivos, totalCategorias, totalUsuarios, totalClientes, ventas, productosVendidos, cotizaciones, ventaTotales] = await Promise.all([
    catalogo ? prisma.producto.count() : Promise.resolve(null),
    catalogo ? prisma.producto.count({ where: { estado: true } }) : Promise.resolve(null),
    catalogo ? prisma.categoria.count() : Promise.resolve(null),
    superAdmin ? prisma.usuario.count() : Promise.resolve(null),
    comercial ? prisma.cliente.count() : Promise.resolve(null),
    comercial ? prisma.venta.findMany({ where: { fecha: { gte: inicioGrafico, lt: ahora }, estado: { not: "ANULADA" } }, select: { fecha: true, importeTotal: true, moneda: true } }) : Promise.resolve([]),
    comercial ? prisma.detalleVenta.groupBy({
      by: ["productoId"],
      where: { venta: { fecha: { gte: inicioMesActual, lt: ahora }, estado: { not: "ANULADA" } } },
      _sum: { cantidad: true },
      orderBy: [{ _sum: { cantidad: "desc" } }, { productoId: "asc" }],
      take: 5,
    }) : Promise.resolve([]),
    comercial ? prisma.cotizacion.groupBy({ by: ["estado"], _count: { _all: true } }) : Promise.resolve([]),
    comercial ? Promise.all([
      prisma.venta.count({ where: { estado: { not: "ANULADA" } } }),
      prisma.venta.aggregate({ where: { estado: { not: "ANULADA" }, moneda: "PEN" }, _sum: { saldoPendiente: true } }),
      prisma.venta.aggregate({ where: { estado: { not: "ANULADA" }, moneda: "USD" }, _sum: { saldoPendiente: true } }),
      prisma.venta.count({ where: { estado: "EN_PREPARACION" } }),
    ]) : Promise.resolve(null),
  ]);

  const productosTop = productosVendidos.length > 0
    ? await prisma.producto.findMany({
      where: { id: { in: productosVendidos.map((producto) => producto.productoId) } },
      select: { id: true, codigo: true, nombre: true },
    })
    : [];
  const productoPorId = new Map(productosTop.map((producto) => [producto.id, producto]));
  const topProductos = productosVendidos.flatMap((producto) => {
    const datos = productoPorId.get(producto.productoId);
    return datos ? [{ ...datos, unidades: producto._sum.cantidad ?? 0 }] : [];
  });
  let ventasMesPen = new Prisma.Decimal(0);
  let ventasMesUsd = new Prisma.Decimal(0);
  for (const v of ventas) {
    const { anio, mes } = mesCalendarioPeru(v.fecha);
    const i = anio * 12 + mes - 1 - indiceMesInicial;
    if (i >= 0 && i < 6) {
      meses[i].cantidad += 1;
      if (v.moneda === "USD") meses[i].dolares += Number(v.importeTotal);
      else meses[i].soles += Number(v.importeTotal);
      if (anio === anioActual && mes === mesActual) {
        if (v.moneda === "USD") ventasMesUsd = ventasMesUsd.add(v.importeTotal);
        else ventasMesPen = ventasMesPen.add(v.importeTotal);
      }
    }
  }
  const numeroCotizaciones = (estado: string) => cotizaciones.find((c) => c.estado === estado)?._count._all ?? 0;
  const pendientes = numeroCotizaciones("BORRADOR") + numeroCotizaciones("EMITIDA");
  const [totalVentas, saldoPen, saldoUsd, preparando] = ventaTotales ?? [0, null, null, 0];
  const accesos = ["/dashboard/clientes", "/dashboard/ventas/crm", "/dashboard/cotizaciones", "/dashboard/ventas", "/dashboard/caja", "/dashboard/cuentas-por-cobrar", "/dashboard/inventario", "/dashboard/compras", "/dashboard/productos", "/dashboard/logistica/despachos", "/dashboard/logistica/rutas", "/dashboard/reportes", "/dashboard/gastos"];
  const accesoRapido = accesos.map((ruta) => modulos.find((m) => m.href === ruta)).filter((m): m is (typeof modulos)[number] => !!m);

  return (
    <div className="mx-auto max-w-7xl space-y-7 pb-8 sm:space-y-9">
      <section className="relative overflow-hidden rounded-2xl bg-[#123E70] p-5 text-white shadow-md sm:p-8">
        <div className="pointer-events-none absolute -right-16 -top-20 h-64 w-64 rounded-full bg-[#087EBD]/35" />
        <div className="pointer-events-none absolute -bottom-24 right-20 h-56 w-56 rounded-full bg-[#238B55]/25" />
        <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <span className="mb-3 inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-xs font-medium text-blue-100"><LayoutDashboard className="h-3.5 w-3.5" /> Dashboard empresarial</span>
            <h1 className="text-xl font-bold tracking-tight sm:text-3xl">Bienvenido, {usuario.name}</h1>
            <p className="mt-2 max-w-xl text-sm leading-6 text-blue-100/85">Resumen actualizado de la actividad comercial y operativa de Droguería Borsuas.</p>
          </div>
          <div className="flex shrink-0 items-center gap-3 self-start rounded-xl border border-white/20 bg-white/10 px-4 py-3"><ShieldCheck className="h-5 w-5 text-emerald-300" /><div><p className="text-xs text-blue-100/75">Rol de acceso</p><p className="text-sm font-semibold text-white">{ETIQUETA_ROL[rol]}</p></div></div>
        </div>
      </section>

      <section className="space-y-4">
        <div><h2 className="text-lg font-bold text-[#123E70]">Resumen general</h2><p className="text-sm text-slate-500">Indicadores actuales según los permisos de tu rol.</p></div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {comercial && <>
            <MetricCard titulo="Ventas registradas" valor={totalVentas} descripcion="Operaciones no anuladas" icono={ShoppingCart} color="blue" href="/dashboard/ventas" />
            <MetricCard titulo="Cotizaciones pendientes" valor={pendientes} descripcion="Borradores y emitidas" icono={FileText} color="violet" href="/dashboard/cotizaciones" />
            <MetricCard titulo="Clientes registrados" valor={totalClientes} descripcion="Fichas comerciales" icono={Users} color="green" href="/dashboard/clientes" />
            <MetricCard titulo="Ventas en preparación" valor={preparando} descripcion="Pendientes de finalizar preparación" icono={Package} color="blue" href="/dashboard/ventas" />
          </>}
          {catalogo && <>
            <MetricCard titulo="Productos registrados" valor={totalProductos} descripcion="Productos en el catálogo" icono={Package} color="blue" href="/dashboard/productos" />
            <MetricCard titulo="Productos activos" valor={productosActivos} descripcion="Productos habilitados" icono={CheckCircle2} color="green" href="/dashboard/productos" />
            <MetricCard titulo="Categorías" valor={totalCategorias} descripcion="Categorías registradas" icono={Tags} color="violet" href="/dashboard/categorias" />
          </>}
          {superAdmin && <MetricCard titulo="Usuarios registrados" valor={totalUsuarios} descripcion="Cuentas del ERP" icono={Users} color="violet" href="/dashboard/usuarios" />}
          {comercial && <>
            <MetricCard titulo="Ventas del mes · PEN" valor={dinero(ventasMesPen.toNumber(), "PEN")} descripcion="Ventas emitidas no anuladas" icono={Wallet} color="green" href="/dashboard/ventas" />
            <MetricCard titulo="Ventas del mes · USD" valor={dinero(ventasMesUsd.toNumber(), "USD")} descripcion="Ventas emitidas no anuladas; sin conversión" icono={WalletCards} color="blue" href="/dashboard/ventas" />
          </>}
          {!comercial && !catalogo && <MetricCard titulo="Módulos disponibles" valor={modulos.length} descripcion="Accesos habilitados para tu rol" icono={LayoutDashboard} color="blue" />}
        </div>
      </section>

      {comercial && <>
        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><div className="mb-2 flex items-center gap-2 text-sm text-slate-500"><CreditCard className="h-4 w-4" /> Cuentas por cobrar · PEN</div><p className="text-2xl font-bold text-[#123E70]">{dinero(Number(saldoPen?._sum.saldoPendiente ?? 0), "PEN")}</p><p className="mt-1 text-xs text-slate-500">Saldo pendiente registrado en ventas no anuladas</p></div>
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><div className="mb-2 flex items-center gap-2 text-sm text-slate-500"><Wallet className="h-4 w-4" /> Cuentas por cobrar · USD</div><p className="text-2xl font-bold text-[#123E70]">{dinero(Number(saldoUsd?._sum.saldoPendiente ?? 0), "USD")}</p><p className="mt-1 text-xs text-slate-500">Importes en dólares, sin conversión de moneda</p></div>
        </section>
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          <GraficoVentas meses={meses} />
          <GraficoCotizaciones datos={[
            { etiqueta: "Borradores", cantidad: numeroCotizaciones("BORRADOR"), clase: "bg-slate-400" },
            { etiqueta: "Emitidas", cantidad: numeroCotizaciones("EMITIDA"), clase: "bg-sky-500" },
            { etiqueta: "Aceptadas", cantidad: numeroCotizaciones("ACEPTADA"), clase: "bg-emerald-500" },
            { etiqueta: "Rechazadas", cantidad: numeroCotizaciones("RECHAZADA"), clase: "bg-rose-400" },
            { etiqueta: "Vencidas y anuladas", cantidad: numeroCotizaciones("VENCIDA") + numeroCotizaciones("ANULADA"), clase: "bg-amber-400" },
          ]} />
        </div>
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <div className="mb-4"><h2 className="text-base font-bold text-[#123E70]">Productos más vendidos del mes</h2><p className="text-xs text-slate-500">Top 5 por unidades en ventas no anuladas, considerando PEN y USD.</p></div>
          {topProductos.length > 0 ? <ol className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
            {topProductos.map((producto, indice) => <li key={producto.id} className="flex min-w-0 items-center gap-3 rounded-xl border border-slate-100 bg-slate-50/70 p-3">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-sm font-bold text-emerald-700">{indice + 1}</span>
              <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold text-slate-800">{producto.nombre}</p><p className="text-xs text-slate-500">Código: {producto.codigo}</p></div>
              <span className="shrink-0 text-sm font-bold text-[#123E70]">{producto.unidades} uds.</span>
            </li>)}
          </ol> : <p className="text-sm text-slate-500">No hay productos vendidos este mes.</p>}
        </section>
      </>}

      <section className="space-y-4">
        <div className="flex items-center gap-3"><div className="rounded-xl bg-sky-50 p-2.5 text-[#087EBD]"><ClipboardList className="h-5 w-5" /></div><div><h2 className="text-lg font-bold text-[#123E70]">Accesos rápidos</h2><p className="text-sm text-slate-500">Tus módulos de trabajo más utilizados.</p></div></div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {accesoRapido.map((m) => { const Icono = ICONOS[m.icono] ?? LayoutDashboard; return <Link href={m.href} key={m.href} className="group flex min-w-0 flex-col gap-3 rounded-xl border border-slate-200 bg-white p-3 shadow-sm transition-all hover:-translate-y-0.5 hover:border-sky-300 hover:shadow-md sm:p-4"><div className="flex h-9 w-9 items-center justify-center rounded-lg bg-sky-50 text-[#087EBD]"><Icono className="h-4 w-4" /></div><div className="min-w-0"><h3 className="break-words text-sm font-semibold text-[#123E70]">{m.titulo}</h3><p className="mt-1 hidden text-xs leading-5 text-slate-500 sm:block">{DESCRIPCIONES[m.href] ?? "Accede al módulo."}</p></div><span className="flex items-center gap-1 text-xs font-medium text-[#087EBD]">Abrir <ArrowRight className="h-3.5 w-3.5" /></span></Link>; })}
          {accesoRapido.length === 0 && <p className="col-span-full text-sm text-slate-500">No tienes accesos rápidos adicionales habilitados.</p>}
        </div>
      </section>
      <div className="flex items-start gap-2 rounded-xl border border-amber-100 bg-amber-50 p-3 text-xs text-amber-900"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /><p>Los gráficos reflejan datos del sistema. Los importes se muestran por moneda; el dashboard no registra salidas de almacén ni reemplaza el módulo Caja.</p></div>
    </div>
  );
}
