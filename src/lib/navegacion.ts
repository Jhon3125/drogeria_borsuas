import type { RolUsuario } from "@/generated/prisma/enums";

export type IconoNav =
    | "layout-dashboard"
    | "users-round"
    | "target"
    | "file-text"
    | "shopping-cart"
    | "package"
    | "tags"
    | "boxes"
    | "building-2"
    | "shopping-basket"
    | "package-search"
    | "wallet-cards"
    | "receipt-text"
    | "file-check"
    | "receipt"
    | "scale"
    | "truck"
    | "route"
    | "car-front"
    | "chart-pie"
    | "sparkles"
    | "history"
    | "settings"
    | "user-round-cog";

export type GrupoNav = "inicio" | "comercial" | "inventario" | "logistica" | "finanzas" | "gestion" | "administracion";

export type ItemNav = {
    titulo: string;
    href: string;
    roles: RolUsuario[];
    icono: IconoNav;
    grupo: GrupoNav;
};

const TODOS: RolUsuario[] = [
    "SUPER_ADMIN",
    "ADMIN",
    "COMERCIAL",
    "COMPRAS",
    "ALMACEN",
    "CONDUCTOR",
];

export const NAVEGACION: ItemNav[] = [
    { titulo: "Dashboard", href: "/dashboard", roles: TODOS, icono: "layout-dashboard", grupo: "inicio" },
    { titulo: "Clientes", href: "/dashboard/clientes", roles: ["SUPER_ADMIN", "ADMIN", "COMERCIAL"], icono: "users-round", grupo: "comercial" },
    { titulo: "Oportunidades", href: "/dashboard/ventas/crm", roles: ["SUPER_ADMIN", "ADMIN", "COMERCIAL"], icono: "target", grupo: "comercial" },
    { titulo: "Cotizaciones", href: "/dashboard/cotizaciones", roles: ["SUPER_ADMIN", "ADMIN", "COMERCIAL"], icono: "file-text", grupo: "comercial" },
    { titulo: "Ventas", href: "/dashboard/ventas", roles: ["SUPER_ADMIN", "ADMIN", "COMERCIAL"], icono: "shopping-cart", grupo: "comercial" },
    { titulo: "Productos", href: "/dashboard/productos", roles: ["SUPER_ADMIN", "ADMIN", "COMPRAS", "COMERCIAL"], icono: "package", grupo: "inventario" },
    { titulo: "Categorías", href: "/dashboard/categorias", roles: ["SUPER_ADMIN", "ADMIN", "COMPRAS", "COMERCIAL"], icono: "tags", grupo: "inventario" },
    { titulo: "Inventario", href: "/dashboard/inventario", roles: ["SUPER_ADMIN", "ADMIN", "COMPRAS", "COMERCIAL", "ALMACEN"], icono: "boxes", grupo: "inventario" },
    { titulo: "Proveedores", href: "/dashboard/proveedores", roles: ["SUPER_ADMIN", "ADMIN", "COMPRAS", "ALMACEN"], icono: "building-2", grupo: "inventario" },
    { titulo: "Compras", href: "/dashboard/compras", roles: ["SUPER_ADMIN", "ADMIN", "COMPRAS", "ALMACEN"], icono: "shopping-basket", grupo: "inventario" },
    { titulo: "Lotes y vencimientos", href: "/dashboard/lotes", roles: ["SUPER_ADMIN", "ADMIN", "COMPRAS", "ALMACEN"], icono: "package-search", grupo: "inventario" },
    { titulo: "Despachos", href: "/dashboard/logistica/despachos", roles: ["SUPER_ADMIN", "ADMIN", "ALMACEN", "CONDUCTOR"], icono: "truck", grupo: "logistica" },
    { titulo: "Hojas de ruta", href: "/dashboard/logistica/rutas", roles: ["SUPER_ADMIN", "ADMIN", "ALMACEN", "CONDUCTOR"], icono: "route", grupo: "logistica" },
    { titulo: "Vehículos", href: "/dashboard/logistica/vehiculos", roles: ["SUPER_ADMIN", "ADMIN"], icono: "car-front", grupo: "logistica" },
    { titulo: "Flujo de caja", href: "/dashboard/caja", roles: ["SUPER_ADMIN", "ADMIN"], icono: "wallet-cards", grupo: "finanzas" },
    { titulo: "Cuentas por cobrar", href: "/dashboard/cuentas-por-cobrar", roles: ["SUPER_ADMIN", "ADMIN"], icono: "receipt-text", grupo: "finanzas" },
    { titulo: "Órdenes de pago", href: "/dashboard/ordenes-pago", roles: ["SUPER_ADMIN", "ADMIN", "COMPRAS"], icono: "file-check", grupo: "finanzas" },
    { titulo: "Gastos", href: "/dashboard/gastos", roles: ["SUPER_ADMIN", "ADMIN"], icono: "receipt", grupo: "finanzas" },
    { titulo: "Conciliación financiera", href: "/dashboard/ordenes-pago/conciliacion", roles: ["SUPER_ADMIN", "ADMIN", "COMPRAS"], icono: "scale", grupo: "finanzas" },
    { titulo: "Reportes y BI", href: "/dashboard/reportes", roles: ["SUPER_ADMIN", "ADMIN"], icono: "chart-pie", grupo: "gestion" },
    { titulo: "Historial y trazabilidad", href: "/dashboard/trazabilidad", roles: ["SUPER_ADMIN", "ADMIN"], icono: "history", grupo: "gestion" },
    { titulo: "Asistente IA", href: "/dashboard/asistente", roles: ["SUPER_ADMIN", "ADMIN"], icono: "sparkles", grupo: "gestion" },
    { titulo: "Configuración", href: "/dashboard/configuracion", roles: ["SUPER_ADMIN", "ADMIN"], icono: "settings", grupo: "administracion" },
    { titulo: "Usuarios", href: "/dashboard/usuarios", roles: ["SUPER_ADMIN"], icono: "user-round-cog", grupo: "administracion" },
];
export const ETIQUETA_ROL: Record<RolUsuario, string> = {
    SUPER_ADMIN: "Super Admin",
    ADMIN: "Administrador",
    COMERCIAL: "Comercial",
    COMPRAS: "Compras",
    ALMACEN: "Almacén",
    CONDUCTOR: "Conductor",
};


export type GrupoFuturo =
    | "compras"
    | "comercial"
    | "finanzas"
    | "logistica"
    | "analitica"
    | "administracion";

export type IconoFuturo =
    | "truck"
    | "shopping-cart"
    | "building"
    | "users-round"
    | "file-text"
    | "wallet"
    | "receipt"
    | "credit-card"
    | "route"
    | "car"
    | "calendar-clock"
    | "bell-ring"
    | "chart"
    | "sparkles"
    | "settings"
    | "history"
    | "package-search";

export type ItemNavFuturo = {
    titulo: string;
    roles: RolUsuario[];
    grupo: GrupoFuturo;
    icono: IconoFuturo;
};

const GERENCIA: RolUsuario[] = [
    "SUPER_ADMIN",
    "ADMIN",
];

const ABASTECIMIENTO: RolUsuario[] = [
    "SUPER_ADMIN",
    "ADMIN",
    "COMPRAS",
    "ALMACEN",
];

const COMERCIALES: RolUsuario[] = [
    "SUPER_ADMIN",
    "ADMIN",
    "COMERCIAL",
];

const LOGISTICA: RolUsuario[] = [
    "SUPER_ADMIN",
    "ADMIN",
    "ALMACEN",
    "CONDUCTOR",
];

export const NAVEGACION_FUTURA: ItemNavFuturo[] = [
    { titulo: "Asistente IA", roles: GERENCIA, grupo: "analitica", icono: "sparkles" },
];
