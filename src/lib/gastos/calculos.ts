import { Prisma } from "@/generated/prisma/client";

export type GastoFinanciero = {
    monto: Prisma.Decimal;
    anuladoEn: Date | null;
    fechaVencimiento: Date | null;
    pagos: { monto: Prisma.Decimal; reversiones: { tipo: "DEVOLUCION_REAL" | "CORRECCION_ERROR"; monto: Prisma.Decimal }[] }[];
};

export function calcularGasto(gasto: GastoFinanciero) {
    let pagado = new Prisma.Decimal(0);
    let devoluciones = new Prisma.Decimal(0);
    let correcciones = new Prisma.Decimal(0);
    for (const pago of gasto.pagos) {
        pagado = pagado.add(pago.monto);
        for (const reversion of pago.reversiones) {
            if (reversion.tipo === "DEVOLUCION_REAL") devoluciones = devoluciones.add(reversion.monto);
            else correcciones = correcciones.add(reversion.monto);
        }
    }
    const efectivo = gasto.monto.sub(devoluciones);
    const netoPagado = pagado.sub(devoluciones).sub(correcciones);
    const saldo = efectivo.sub(netoPagado);
    const estado = gasto.anuladoEn ? "ANULADO" : efectivo.isZero() ? "PAGADO" : netoPagado.lte(0) ? "PENDIENTE" : saldo.lte(0) ? "PAGADO" : "PARCIAL";
    return { efectivo, netoPagado, saldo, estado, devoluciones, correcciones };
}

export function estadoVencimiento(fechaVencimiento: Date | null, saldo: Prisma.Decimal, ahora = new Date()) {
    if (!fechaVencimiento || saldo.lte(0)) return "AL_DIA" as const;
    const hoy = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima", year: "numeric", month: "2-digit", day: "2-digit" }).format(ahora);
    const limite = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ahora.getTime() + 7 * 86_400_000));
    const vencimiento = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima", year: "numeric", month: "2-digit", day: "2-digit" }).format(fechaVencimiento);
    if (vencimiento < hoy) return "VENCIDO" as const;
    if (vencimiento <= limite) return "PROXIMO" as const;
    return "AL_DIA" as const;
}
