"use server";

import { Prisma } from "@/generated/prisma/client";
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { prisma } from "@/lib/prisma";
import { exigirRol } from "@/lib/guard";

const ROLES_GASTOS = ["ADMIN", "SUPER_ADMIN"] as const;
const mediosPago = ["EFECTIVO", "TRANSFERENCIA", "TARJETA"] as const;

export type ResultadoGasto = { ok?: string; error?: string; gastoId?: number } | undefined;

class ErrorNegocio extends Error {
    constructor(mensaje: string) {
        super(mensaje);
        this.name = "ErrorNegocio";
    }
}

const decimalSchema = z.string().trim().regex(/^\d{1,10}(\.\d{1,2})?$/, "Ingresa un importe válido con hasta dos decimales.");
const fechaSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Selecciona una fecha válida.");
const idSchema = z.coerce.number().int().positive();

function texto(formulario: FormData, campo: string) {
    return String(formulario.get(campo) ?? "").trim();
}

function fechaCalendarioUTC(valor: string): Date {
    const fecha = new Date(`${valor}T12:00:00.000Z`);
    if (Number.isNaN(fecha.getTime()) || fecha.toISOString().slice(0, 10) !== valor) {
        throw new ErrorNegocio("La fecha indicada no es válida.");
    }
    return fecha;
}

function montoDecimal(valor: string) {
    const monto = new Prisma.Decimal(valor);
    if (!monto.isFinite() || monto.lte(0) || monto.gt("9999999999.99")) {
        throw new ErrorNegocio("El importe debe ser mayor que cero y no superar el límite permitido.");
    }
    return monto;
}

function idUsuario(valor: string) {
    const id = Number(valor);
    if (!Number.isSafeInteger(id) || id <= 0) throw new ErrorNegocio("No se pudo identificar al usuario autenticado.");
    return id;
}

function manejarError(error: unknown, operacion: string): ResultadoGasto {
    if (error instanceof ErrorNegocio) return { error: error.message };
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
        if (error.code === "P2034") return { error: "Otra operación modificó este gasto. Actualiza la página e inténtalo nuevamente." };
        if (error.code === "P2002") return { error: "La operación ya existe o el dato debe ser único. Verifica el historial antes de reintentar." };
    }
    console.error(`Error al ${operacion}:`, error);
    return { error: `No se pudo ${operacion}. Verifica el estado del gasto antes de volver a intentar.` };
}

function conflictoConcurrente(error: unknown) {
    return error instanceof Prisma.PrismaClientKnownRequestError && ["P2002", "P2034"].includes(error.code);
}

function revalidarGastos(gastoId?: number) {
    revalidatePath("/dashboard/gastos");
    revalidatePath("/dashboard/caja");
    revalidatePath("/dashboard/reportes");
    if (gastoId) revalidatePath(`/dashboard/gastos/${gastoId}`);
}

function mismoPagoExistente(
    existente: { gastoId: number; monto: Prisma.Decimal; medioPago: string; fecha: Date; referencia: string | null; responsableId: number },
    datos: { gastoId: number; monto: Prisma.Decimal; medioPago: string; fecha: Date; referencia: string | null; responsableId: number },
) {
    return existente.gastoId === datos.gastoId && existente.monto.eq(datos.monto) && existente.medioPago === datos.medioPago &&
        existente.fecha.getTime() === datos.fecha.getTime() && (existente.referencia ?? null) === datos.referencia && existente.responsableId === datos.responsableId;
}

function mismoReembolsoExistente(
    existente: { gastoId: number; pagoGastoId: number; tipo: string; monto: Prisma.Decimal; fecha: Date; motivo: string; referencia: string | null; medioReintegro: string | null; responsableId: number },
    datos: { gastoId: number; pagoGastoId: number; tipo: string; monto: Prisma.Decimal; fecha: Date; motivo: string; referencia: string | null; medioReintegro: string | null; responsableId: number },
) {
    return existente.gastoId === datos.gastoId && existente.pagoGastoId === datos.pagoGastoId && existente.tipo === datos.tipo &&
        existente.monto.eq(datos.monto) && existente.fecha.getTime() === datos.fecha.getTime() && existente.motivo === datos.motivo &&
        (existente.referencia ?? null) === datos.referencia && existente.medioReintegro === datos.medioReintegro && existente.responsableId === datos.responsableId;
}

export async function crearGasto(_previo: ResultadoGasto, formulario: FormData): Promise<ResultadoGasto> {
    const usuario = await exigirRol([...ROLES_GASTOS]);
    const usuarioId = idUsuario(usuario.id);
    let intentoInicial: { clave: string; categoriaId: number; monto: Prisma.Decimal; moneda: "PEN" | "USD"; fecha: Date; fechaVencimiento: Date | null; proveedorId: number | null; descripcion: string; comprobante: string; numeroComprobante: string; pagoMonto: Prisma.Decimal; medioPago: string; pagoFecha: Date; referencia: string } | null = null;
    try {
        const categoriaId = idSchema.parse(texto(formulario, "categoriaId"));
        const monto = montoDecimal(decimalSchema.parse(texto(formulario, "monto")));
        const moneda = z.enum(["PEN", "USD"]).parse(texto(formulario, "moneda"));
        const fecha = fechaCalendarioUTC(fechaSchema.parse(texto(formulario, "fecha")));
        const fechaVencimientoTexto = texto(formulario, "fechaVencimiento");
        const fechaVencimiento = fechaVencimientoTexto ? fechaCalendarioUTC(fechaSchema.parse(fechaVencimientoTexto)) : null;
        const descripcion = texto(formulario, "descripcion");
        const comprobante = texto(formulario, "tipoComprobante");
        const numeroComprobante = texto(formulario, "numeroComprobante");
        const proveedorTexto = texto(formulario, "proveedorId");
        const proveedorId = proveedorTexto ? idSchema.parse(proveedorTexto) : null;
        const pagoMontoTexto = texto(formulario, "pagoInicialMonto");
        const pagoInicial = Boolean(pagoMontoTexto);
        const pagoMonto = pagoInicial ? montoDecimal(decimalSchema.parse(pagoMontoTexto)) : null;
        const claveIdempotencia = pagoInicial ? z.string().uuid().parse(texto(formulario, "claveIdempotencia")) : null;
        const medioPago = pagoInicial ? z.enum(mediosPago).parse(texto(formulario, "medioPago")) : null;
        const pagoFecha = pagoInicial ? fechaCalendarioUTC(fechaSchema.parse(texto(formulario, "pagoFecha"))) : null;
        const referencia = texto(formulario, "referencia");

        if (descripcion.length > 2000 || comprobante.length > 50 || numeroComprobante.length > 120 || referencia.length > 150) throw new ErrorNegocio("Uno de los campos excede la longitud permitida.");
        if (pagoMonto && pagoMonto.gt(monto)) throw new ErrorNegocio("El pago inicial no puede superar el importe total del gasto.");
        if (fechaVencimiento && fechaVencimiento < fecha) throw new ErrorNegocio("El vencimiento no puede ser anterior a la fecha del gasto.");
        if (claveIdempotencia && pagoMonto && medioPago && pagoFecha) intentoInicial = { clave: claveIdempotencia, categoriaId, monto, moneda, fecha, fechaVencimiento, proveedorId, descripcion, comprobante, numeroComprobante, pagoMonto, medioPago, pagoFecha, referencia };

        const creadoId = await prisma.$transaction(async (tx) => {
            if (pagoInicial && claveIdempotencia && pagoMonto && medioPago && pagoFecha) {
                await tx.$queryRaw`WITH bloqueo AS MATERIALIZED (SELECT pg_advisory_xact_lock(847203, hashtext(${claveIdempotencia}))) SELECT 1::int AS bloqueado FROM bloqueo`;
                const pagoPreexistente = await tx.pagoGasto.findUnique({
                    where: { claveIdempotencia },
                    include: { gasto: { select: { id: true, categoriaId: true, monto: true, moneda: true, fecha: true, fechaVencimiento: true, proveedorId: true, descripcion: true, tipoComprobante: true, numeroComprobante: true } } },
                });
                if (pagoPreexistente) {
                    const coincide = pagoPreexistente.monto.eq(pagoMonto) && pagoPreexistente.medioPago === medioPago && pagoPreexistente.fecha.getTime() === pagoFecha.getTime() &&
                        (pagoPreexistente.referencia ?? null) === (referencia || null) && pagoPreexistente.responsableId === usuarioId &&
                        pagoPreexistente.gasto.categoriaId === categoriaId && pagoPreexistente.gasto.monto.eq(monto) && pagoPreexistente.gasto.moneda === moneda &&
                        pagoPreexistente.gasto.fecha.getTime() === fecha.getTime() && pagoPreexistente.gasto.fechaVencimiento?.getTime() === fechaVencimiento?.getTime() &&
                        pagoPreexistente.gasto.proveedorId === proveedorId && (pagoPreexistente.gasto.descripcion ?? "") === descripcion &&
                        (pagoPreexistente.gasto.tipoComprobante ?? "") === comprobante && (pagoPreexistente.gasto.numeroComprobante ?? "") === numeroComprobante;
                    if (!coincide) throw new ErrorNegocio("La clave de idempotencia ya fue usada con datos diferentes.");
                    return pagoPreexistente.gastoId;
                }
            }
            const [categoria, proveedor] = await Promise.all([
                tx.categoriaGasto.findUnique({ where: { id: categoriaId }, select: { id: true, nombre: true, activa: true } }),
                proveedorId ? tx.proveedor.findUnique({ where: { id: proveedorId }, select: { id: true, estado: true } }) : Promise.resolve(null),
            ]);
            if (!categoria || !categoria.activa) throw new ErrorNegocio("Selecciona una categoría activa.");
            if (proveedorId && (!proveedor || !proveedor.estado)) throw new ErrorNegocio("El proveedor seleccionado no existe o está inactivo.");

            const gasto = await tx.gasto.create({
                data: {
                    categoriaId, categoriaNombreRegistrado: categoria.nombre, descripcion: descripcion || null, monto, moneda,
                    fecha, fechaVencimiento, proveedorId, responsableId: usuarioId, tipoComprobante: comprobante || null,
                    numeroComprobante: numeroComprobante || null, flujoCajaLegacy: false, medioPagoLegacy: null,
                },
                select: { id: true },
            });
            await tx.historialGasto.create({
                data: { gastoId: gasto.id, usuarioId, tipo: "CREACION", descripcion: `Gasto creado por ${moneda} ${monto.toFixed(2)}.` },
            });

            if (pagoInicial && pagoMonto && claveIdempotencia && medioPago && pagoFecha) {
                const pagoCreado = await tx.pagoGasto.create({ data: {
                    gastoId: gasto.id, moneda, monto: pagoMonto, fecha: pagoFecha, medioPago, referencia: referencia || null,
                    responsableId: usuarioId, claveIdempotencia,
                }, select: { id: true } });
                await tx.historialGasto.create({
                    data: { gastoId: gasto.id, usuarioId, tipo: "PAGO_REGISTRADO", descripcion: `Pago inicial ${moneda} ${pagoMonto.toFixed(2)} mediante ${medioPago}.`, pagoGastoId: pagoCreado.id },
                });
            }
            return gasto.id;
        }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 20000, maxWait: 10000 });
        revalidarGastos(creadoId);
        return { ok: "Gasto registrado correctamente.", gastoId: creadoId };
    } catch (error) {
        if (intentoInicial && conflictoConcurrente(error)) {
            const previo = await prisma.pagoGasto.findUnique({ where: { claveIdempotencia: intentoInicial.clave }, include: { gasto: { select: { id: true, categoriaId: true, monto: true, moneda: true, fecha: true, fechaVencimiento: true, proveedorId: true, descripcion: true, tipoComprobante: true, numeroComprobante: true } } } });
            if (previo) {
                const coincide = previo.monto.eq(intentoInicial.pagoMonto) && previo.medioPago === intentoInicial.medioPago && previo.fecha.getTime() === intentoInicial.pagoFecha.getTime() &&
                    (previo.referencia ?? null) === (intentoInicial.referencia || null) && previo.responsableId === usuarioId && previo.gasto.categoriaId === intentoInicial.categoriaId &&
                    previo.gasto.monto.eq(intentoInicial.monto) && previo.gasto.moneda === intentoInicial.moneda && previo.gasto.fecha.getTime() === intentoInicial.fecha.getTime() &&
                    previo.gasto.fechaVencimiento?.getTime() === intentoInicial.fechaVencimiento?.getTime() && previo.gasto.proveedorId === intentoInicial.proveedorId &&
                    (previo.gasto.descripcion ?? "") === intentoInicial.descripcion && (previo.gasto.tipoComprobante ?? "") === intentoInicial.comprobante && (previo.gasto.numeroComprobante ?? "") === intentoInicial.numeroComprobante;
                if (coincide) { revalidarGastos(previo.gastoId); return { ok: "Gasto registrado correctamente.", gastoId: previo.gastoId }; }
                return { error: "La clave de idempotencia ya fue usada con datos diferentes." };
            }
        }
        return manejarError(error, "registrar el gasto");
    }
}

export async function registrarPagoGasto(_previo: ResultadoGasto, formulario: FormData): Promise<ResultadoGasto> {
    const usuario = await exigirRol([...ROLES_GASTOS]);
    const usuarioId = idUsuario(usuario.id);
    let intento: { gastoId: number; monto: Prisma.Decimal; medioPago: string; fecha: Date; clave: string; referencia: string } | null = null;
    try {
        const gastoId = idSchema.parse(texto(formulario, "gastoId"));
        const monto = montoDecimal(decimalSchema.parse(texto(formulario, "monto")));
        const medioPago = z.enum(mediosPago).parse(texto(formulario, "medioPago"));
        const fecha = fechaCalendarioUTC(fechaSchema.parse(texto(formulario, "fecha")));
        const claveIdempotencia = z.string().uuid().parse(texto(formulario, "claveIdempotencia"));
        const referencia = texto(formulario, "referencia");
        if (referencia.length > 150) throw new ErrorNegocio("La referencia no puede superar 150 caracteres.");
        intento = { gastoId, monto, medioPago, fecha, clave: claveIdempotencia, referencia };
        await prisma.$transaction(async (tx) => {
            await tx.$queryRaw`WITH bloqueo AS MATERIALIZED (SELECT pg_advisory_xact_lock(847203, hashtext(${claveIdempotencia}))) SELECT 1::int AS bloqueado FROM bloqueo`;
            await tx.$queryRaw`SELECT "id" FROM "Gasto" WHERE "id" = ${gastoId} FOR UPDATE`;
            const existente = await tx.pagoGasto.findUnique({ where: { claveIdempotencia } });
            const datosPago = { gastoId, monto, medioPago, fecha, referencia: referencia || null, responsableId: usuarioId };
            if (existente) {
                if (!mismoPagoExistente(existente, datosPago)) throw new ErrorNegocio("La clave de idempotencia ya fue usada con datos diferentes.");
                return;
            }
            const gasto = await tx.gasto.findUnique({ where: { id: gastoId }, select: { id: true, monto: true, moneda: true, anuladoEn: true, flujoCajaLegacy: true, pagos: { select: { monto: true, reversiones: { select: { tipo: true, monto: true } } } }, reversiones: { select: { tipo: true, monto: true } } } });
            if (!gasto) throw new ErrorNegocio("El gasto no existe.");
            if (gasto.anuladoEn) throw new ErrorNegocio("No se pueden registrar pagos en un gasto anulado.");
            const devoluciones = gasto.reversiones.filter((r) => r.tipo === "DEVOLUCION_REAL").reduce((s, r) => s.add(r.monto), new Prisma.Decimal(0));
            const correcciones = gasto.reversiones.filter((r) => r.tipo === "CORRECCION_ERROR").reduce((s, r) => s.add(r.monto), new Prisma.Decimal(0));
            const netoPagado = gasto.pagos.reduce((s, p) => s.add(p.monto), new Prisma.Decimal(0)).sub(devoluciones).sub(correcciones);
            const saldo = gasto.monto.sub(devoluciones).sub(netoPagado);
            if (saldo.lte(0) || monto.gt(saldo)) throw new ErrorNegocio(`El pago supera el saldo pendiente de ${gasto.moneda} ${Prisma.Decimal.max(saldo, 0).toFixed(2)}.`);
            const pago = await tx.pagoGasto.create({ data: { ...datosPago, moneda: gasto.moneda, responsableId: usuarioId, claveIdempotencia } });
            await tx.historialGasto.create({ data: { gastoId, usuarioId, tipo: "PAGO_REGISTRADO", descripcion: `Pago ${gasto.moneda} ${monto.toFixed(2)} mediante ${medioPago}. Referencia: ${referencia || "Sin referencia"}.`, pagoGastoId: pago.id } });
        }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 20000, maxWait: 10000 });
        revalidarGastos(gastoId);
        return { ok: "Pago registrado correctamente." };
    } catch (error) {
        if (intento && conflictoConcurrente(error)) {
            const previo = await prisma.pagoGasto.findUnique({ where: { claveIdempotencia: intento.clave } });
            if (previo) {
                if (mismoPagoExistente(previo, { gastoId: intento.gastoId, monto: intento.monto, medioPago: intento.medioPago, fecha: intento.fecha, referencia: intento.referencia || null, responsableId: usuarioId })) {
                    revalidarGastos(intento.gastoId);
                    return { ok: "Pago registrado correctamente." };
                }
                return { error: "La clave de idempotencia ya fue usada con datos diferentes." };
            }
        }
        return manejarError(error, "registrar el pago");
    }
}

export async function registrarReversionGasto(_previo: ResultadoGasto, formulario: FormData): Promise<ResultadoGasto> {
    const usuario = await exigirRol([...ROLES_GASTOS]);
    const usuarioId = idUsuario(usuario.id);
    let intento: { pagoGastoId: number; tipo: "DEVOLUCION_REAL" | "CORRECCION_ERROR"; monto: Prisma.Decimal; fecha: Date; motivo: string; referencia: string; medioReintegro: string | null; clave: string } | null = null;
    try {
        const pagoGastoId = idSchema.parse(texto(formulario, "pagoGastoId"));
        const tipo = z.enum(["DEVOLUCION_REAL", "CORRECCION_ERROR"]).parse(texto(formulario, "tipo"));
        const monto = montoDecimal(decimalSchema.parse(texto(formulario, "monto")));
        const fecha = fechaCalendarioUTC(fechaSchema.parse(texto(formulario, "fecha")));
        const motivo = texto(formulario, "motivo");
        const referencia = texto(formulario, "referencia");
        const medioReintegro = tipo === "DEVOLUCION_REAL" ? z.enum(mediosPago).parse(texto(formulario, "medioReintegro")) : null;
        const claveIdempotencia = z.string().uuid().parse(texto(formulario, "claveIdempotencia"));
        if (motivo.length < 3 || motivo.length > 2000) throw new ErrorNegocio("El motivo debe tener entre 3 y 2000 caracteres.");
        if (referencia.length > 150) throw new ErrorNegocio("La referencia no puede superar 150 caracteres.");
        intento = { pagoGastoId, tipo, monto, fecha, motivo, referencia, medioReintegro, clave: claveIdempotencia };

        const gastoId = await prisma.$transaction(async (tx) => {
            await tx.$queryRaw`WITH bloqueo AS MATERIALIZED (SELECT pg_advisory_xact_lock(847203, hashtext(${claveIdempotencia}))) SELECT 1::int AS bloqueado FROM bloqueo`;
            await tx.$queryRaw`SELECT "id" FROM "PagoGasto" WHERE "id" = ${pagoGastoId} FOR UPDATE`;
            const pago = await tx.pagoGasto.findUnique({ where: { id: pagoGastoId }, include: { reversiones: { select: { tipo: true, monto: true } } } });
            if (!pago) throw new ErrorNegocio("El pago original no existe.");
            const datos = { gastoId: pago.gastoId, pagoGastoId, tipo, monto, fecha, motivo, referencia: referencia || null, medioReintegro, responsableId: usuarioId };
            const existente = await tx.reversionPagoGasto.findUnique({ where: { claveIdempotencia } });
            if (existente) {
                if (!mismoReembolsoExistente(existente, datos)) throw new ErrorNegocio("La clave de idempotencia ya fue usada con datos diferentes.");
                return pago.gastoId;
            }
            await tx.$queryRaw`SELECT "id" FROM "Gasto" WHERE "id" = ${pago.gastoId} FOR UPDATE`;
            const devoluciones = pago.reversiones.filter((r) => r.tipo === "DEVOLUCION_REAL").reduce((s, r) => s.add(r.monto), new Prisma.Decimal(0));
            const correcciones = pago.reversiones.filter((r) => r.tipo === "CORRECCION_ERROR").reduce((s, r) => s.add(r.monto), new Prisma.Decimal(0));
            if (tipo === "CORRECCION_ERROR") {
                if (pago.reversiones.length > 0) throw new ErrorNegocio("No se puede corregir un pago que ya tiene devoluciones o correcciones.");
                if (!monto.eq(pago.monto)) throw new ErrorNegocio("La corrección debe revertir el pago completo.");
            } else {
                if (correcciones.gt(0)) throw new ErrorNegocio("No se puede devolver dinero de un pago corregido.");
                const disponible = pago.monto.sub(devoluciones);
                if (monto.gt(disponible)) throw new ErrorNegocio(`El importe supera el disponible para devolución de ${pago.moneda} ${Prisma.Decimal.max(disponible, 0).toFixed(2)}.`);
            }
            const reversion = await tx.reversionPagoGasto.create({ data: { ...datos, claveIdempotencia } });
            const descripcion = tipo === "DEVOLUCION_REAL"
                ? `Devolución real ${pago.moneda} ${monto.toFixed(2)} mediante ${medioReintegro}. Referencia: ${referencia || "Sin referencia"}.`
                : `Corrección completa del pago #${pago.id} por ${pago.moneda} ${monto.toFixed(2)}. No ocurrió movimiento de dinero.`;
            await tx.historialGasto.create({ data: { gastoId: pago.gastoId, usuarioId, tipo: "REVERSION_REGISTRADA", descripcion, motivo, reversionPagoGastoId: reversion.id } });
            return pago.gastoId;
        }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 20000, maxWait: 10000 });
        revalidarGastos(gastoId);
        return { ok: "Operación registrada correctamente." };
    } catch (error) {
        if (intento && conflictoConcurrente(error)) {
            const previo = await prisma.reversionPagoGasto.findUnique({ where: { claveIdempotencia: intento.clave } });
            if (previo) {
                const pagoOriginal = await prisma.pagoGasto.findUnique({ where: { id: intento.pagoGastoId }, select: { gastoId: true } });
                if (pagoOriginal && mismoReembolsoExistente(previo, { gastoId: pagoOriginal.gastoId, pagoGastoId: intento.pagoGastoId, tipo: intento.tipo, monto: intento.monto, fecha: intento.fecha, motivo: intento.motivo, referencia: intento.referencia || null, medioReintegro: intento.medioReintegro, responsableId: usuarioId })) {
                    revalidarGastos(pagoOriginal.gastoId);
                    return { ok: "Operación registrada correctamente." };
                }
                return { error: "La clave de idempotencia ya fue usada con datos diferentes." };
            }
        }
        return manejarError(error, "registrar la devolución o corrección");
    }
}

export async function actualizarGasto(_previo: ResultadoGasto, formulario: FormData): Promise<ResultadoGasto> {
    const usuario = await exigirRol([...ROLES_GASTOS]);
    const usuarioId = idUsuario(usuario.id);
    try {
        const gastoId = idSchema.parse(texto(formulario, "gastoId"));
        const categoriaId = idSchema.parse(texto(formulario, "categoriaId"));
        const monto = montoDecimal(decimalSchema.parse(texto(formulario, "monto")));
        const moneda = z.enum(["PEN", "USD"]).parse(texto(formulario, "moneda"));
        const fecha = fechaCalendarioUTC(fechaSchema.parse(texto(formulario, "fecha")));
        const fechaVencimientoTexto = texto(formulario, "fechaVencimiento");
        const fechaVencimiento = fechaVencimientoTexto ? fechaCalendarioUTC(fechaSchema.parse(fechaVencimientoTexto)) : null;
        const descripcion = texto(formulario, "descripcion");
        const motivo = texto(formulario, "motivo");
        const tipoComprobante = texto(formulario, "tipoComprobante");
        const numeroComprobante = texto(formulario, "numeroComprobante");
        const proveedorTexto = texto(formulario, "proveedorId");
        const proveedorId = proveedorTexto ? idSchema.parse(proveedorTexto) : null;
        if (!motivo || motivo.length > 2000) throw new ErrorNegocio("Indica un motivo de edición (máximo 2000 caracteres).");
        await prisma.$transaction(async (tx) => {
            await tx.$queryRaw`SELECT "id" FROM "Gasto" WHERE "id" = ${gastoId} FOR UPDATE`;
            const anterior = await tx.gasto.findUnique({ where: { id: gastoId }, include: { pagos: { select: { id: true } }, categoria: { select: { nombre: true } } } });
            if (!anterior) throw new ErrorNegocio("El gasto no existe.");
            if (anterior.anuladoEn) throw new ErrorNegocio("No se puede editar un gasto anulado.");
            if (anterior.pagos.length > 0) throw new ErrorNegocio("Un gasto con pagos no permite modificar directamente sus datos financieros.");
            const categoria = await tx.categoriaGasto.findUnique({ where: { id: categoriaId }, select: { id: true, nombre: true, activa: true } });
            if (!categoria || (!categoria.activa && categoriaId !== anterior.categoriaId)) throw new ErrorNegocio("Selecciona una categoría activa.");
            if (proveedorId) {
                const proveedor = await tx.proveedor.findUnique({ where: { id: proveedorId }, select: { estado: true } });
                if (!proveedor || (!proveedor.estado && proveedorId !== anterior.proveedorId)) throw new ErrorNegocio("El proveedor seleccionado no existe o está inactivo.");
            }
            if (fechaVencimiento && fechaVencimiento < fecha) throw new ErrorNegocio("El vencimiento no puede ser anterior a la fecha del gasto.");
            const cambios: string[] = [];
            const agregarCambio = (nombre: string, antes: string, despues: string) => { if (antes !== despues) cambios.push(`${nombre}: ${antes || "—"} → ${despues || "—"}.`); };
            agregarCambio("Importe", `${anterior.moneda} ${anterior.monto.toFixed(2)}`, `${moneda} ${monto.toFixed(2)}`);
            agregarCambio("Categoría", anterior.categoria?.nombre ?? anterior.categoriaNombreRegistrado, categoria.nombre);
            agregarCambio("Descripción", anterior.descripcion ?? "", descripcion);
            agregarCambio("Fecha", anterior.fecha.toISOString().slice(0, 10), fecha.toISOString().slice(0, 10));
            agregarCambio("Vencimiento", anterior.fechaVencimiento?.toISOString().slice(0, 10) ?? "", fechaVencimiento?.toISOString().slice(0, 10) ?? "");
            agregarCambio("Proveedor", anterior.proveedorId ? `#${anterior.proveedorId}` : "", proveedorId ? `#${proveedorId}` : "");
            agregarCambio("Comprobante", `${anterior.tipoComprobante ?? ""} ${anterior.numeroComprobante ?? ""}`.trim(), `${tipoComprobante} ${numeroComprobante}`.trim());
            if (cambios.length === 0) throw new ErrorNegocio("No hay cambios para guardar.");
            await tx.gasto.update({ where: { id: gastoId }, data: { categoriaId, categoriaNombreRegistrado: categoria.nombre, descripcion: descripcion || null, monto, moneda, fecha, fechaVencimiento, proveedorId, tipoComprobante: tipoComprobante || null, numeroComprobante: numeroComprobante || null } });
            await tx.historialGasto.create({ data: { gastoId, usuarioId, tipo: "EDICION", descripcion: cambios.join(" "), motivo } });
        }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 20000, maxWait: 10000 });
        revalidarGastos(gastoId);
        return { ok: "Gasto actualizado correctamente." };
    } catch (error) { return manejarError(error, "actualizar el gasto"); }
}

export async function anularGasto(_previo: ResultadoGasto, formulario: FormData): Promise<ResultadoGasto> {
    const usuario = await exigirRol([...ROLES_GASTOS]);
    const usuarioId = idUsuario(usuario.id);
    try {
        const gastoId = idSchema.parse(texto(formulario, "gastoId"));
        const motivo = texto(formulario, "motivo");
        if (motivo.length < 3 || motivo.length > 2000) throw new ErrorNegocio("El motivo de anulación debe tener entre 3 y 2000 caracteres.");
        await prisma.$transaction(async (tx) => {
            await tx.$queryRaw`SELECT "id" FROM "Gasto" WHERE "id" = ${gastoId} FOR UPDATE`;
            const gasto = await tx.gasto.findUnique({ where: { id: gastoId }, select: { anuladoEn: true, pagos: { select: { id: true }, take: 1 } } });
            if (!gasto) throw new ErrorNegocio("El gasto no existe.");
            if (gasto.anuladoEn) throw new ErrorNegocio("El gasto ya está anulado.");
            if (gasto.pagos.length > 0) throw new ErrorNegocio("No se puede anular directamente un gasto con pagos registrados.");
            await tx.gasto.update({ where: { id: gastoId }, data: { anuladoEn: new Date(), anuladoPorId: usuarioId, motivoAnulacion: motivo } });
            await tx.historialGasto.create({ data: { gastoId, usuarioId, tipo: "ANULACION", motivo, descripcion: "Gasto anulado." } });
        }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 20000, maxWait: 10000 });
        revalidarGastos(gastoId);
        return { ok: "Gasto anulado correctamente." };
    } catch (error) { return manejarError(error, "anular el gasto"); }
}

export async function guardarCategoriaGasto(_previo: ResultadoGasto, formulario: FormData): Promise<ResultadoGasto> {
    await exigirRol([...ROLES_GASTOS]);
    try {
        const categoriaIdTexto = texto(formulario, "categoriaId");
        const nombre = texto(formulario, "nombre");
        const accion = z.enum(["CREAR", "ACTUALIZAR", "ESTADO"]).parse(texto(formulario, "accion"));
        if (nombre.length < 2 || nombre.length > 120) throw new ErrorNegocio("El nombre debe tener entre 2 y 120 caracteres.");
        if (accion === "CREAR") {
            await prisma.categoriaGasto.create({ data: { nombre } });
        } else {
            const categoriaId = idSchema.parse(categoriaIdTexto);
            if (accion === "ACTUALIZAR") await prisma.categoriaGasto.update({ where: { id: categoriaId }, data: { nombre } });
            else {
                const activa = texto(formulario, "activa") === "true";
                await prisma.categoriaGasto.update({ where: { id: categoriaId }, data: { activa } });
            }
        }
        revalidatePath("/dashboard/gastos");
        revalidatePath("/dashboard/configuracion");
        return { ok: "Categoría guardada correctamente." };
    } catch (error) { return manejarError(error, "guardar la categoría"); }
}
