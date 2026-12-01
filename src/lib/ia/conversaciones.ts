import "server-only";

import type { RolMensajeIA } from "@/generated/prisma/enums";
import { usuarioVigente } from "@/lib/guard";
import { prisma } from "@/lib/prisma";

const MAX_CONTENIDO_MENSAJE = 20_000;
const MAX_TERMINO_BUSQUEDA = 120;

async function obtenerPropietarioAutorizado(): Promise<number> {
  const usuario = await usuarioVigente();
  if (usuario.rol !== "ADMIN" && usuario.rol !== "SUPER_ADMIN") {
    throw new Error("No tienes permiso para gestionar conversaciones del asistente.");
  }

  const usuarioId = Number(usuario.id);
  if (!Number.isSafeInteger(usuarioId) || usuarioId <= 0) {
    throw new Error("La sesión no contiene un usuario válido.");
  }
  return usuarioId;
}

function validarConversacionId(valor: unknown): number {
  const id = typeof valor === "number"
    ? valor
    : typeof valor === "string" && /^\d+$/.test(valor)
      ? Number(valor)
      : NaN;

  if (!Number.isSafeInteger(id) || id <= 0) {
    throw new Error("El identificador de conversación no es válido.");
  }
  return id;
}

function validarRolMensaje(valor: unknown): RolMensajeIA {
  if (valor !== "USUARIO" && valor !== "ASISTENTE") {
    throw new Error("El rol del mensaje no es válido.");
  }
  return valor;
}

function validarContenido(valor: unknown): string {
  if (typeof valor !== "string") {
    throw new Error("El contenido del mensaje debe ser texto.");
  }
  const contenido = valor.trim();
  if (contenido.length === 0) {
    throw new Error("El contenido del mensaje no puede estar vacío.");
  }
  if (contenido.length > MAX_CONTENIDO_MENSAJE) {
    throw new Error(`El contenido del mensaje no puede superar ${MAX_CONTENIDO_MENSAJE} caracteres.`);
  }
  return contenido;
}

/** Lista solo las conversaciones del usuario autenticado, de más reciente actividad a más antigua. */
export async function listarConversacionesIA() {
  const usuarioId = await obtenerPropietarioAutorizado();
  return prisma.conversacionIA.findMany({
    where: { usuarioId },
    orderBy: { actualizadaEn: "desc" },
    select: {
      id: true,
      titulo: true,
      creadaEn: true,
      actualizadaEn: true,
    },
  });
}

/** Busca por título o contenido de mensajes, limitado siempre al propietario autenticado. */
export async function buscarConversacionesIA(terminoEntrada: unknown) {
  const usuarioId = await obtenerPropietarioAutorizado();
  if (typeof terminoEntrada !== "string") {
    throw new Error("La búsqueda debe ser texto.");
  }

  const termino = terminoEntrada.trim();
  if (!termino || termino.length > MAX_TERMINO_BUSQUEDA) {
    throw new Error(`La búsqueda debe tener entre 1 y ${MAX_TERMINO_BUSQUEDA} caracteres.`);
  }

  return prisma.conversacionIA.findMany({
    where: {
      usuarioId,
      OR: [
        { titulo: { contains: termino, mode: "insensitive" } },
        { mensajes: { some: { contenido: { contains: termino, mode: "insensitive" } } } },
      ],
    },
    orderBy: { actualizadaEn: "desc" },
    select: {
      id: true,
      titulo: true,
      creadaEn: true,
      actualizadaEn: true,
    },
  });
}

/** Crea una conversación para el usuario autenticado. */
export async function crearConversacionIA() {
  const usuarioId = await obtenerPropietarioAutorizado();
  return prisma.conversacionIA.create({
    data: {
      usuarioId,
      titulo: "Nueva conversación",
    },
    select: {
      id: true,
      titulo: true,
      creadaEn: true,
      actualizadaEn: true,
    },
  });
}

/** Devuelve null tanto para una conversación inexistente como para una ajena. */
export async function obtenerConversacionIA(
  conversacionIdEntrada: unknown,
  opciones: { limiteMensajes?: number } = {}
) {
  const usuarioId = await obtenerPropietarioAutorizado();
  const conversacionId = validarConversacionId(conversacionIdEntrada);
  const limiteMensajes = opciones.limiteMensajes;
  if (limiteMensajes !== undefined && (!Number.isInteger(limiteMensajes) || limiteMensajes < 1 || limiteMensajes > 20)) {
    throw new Error("El límite de mensajes debe estar entre 1 y 20.");
  }

  const conversacion = await prisma.conversacionIA.findFirst({
    where: { id: conversacionId, usuarioId },
    select: {
      id: true,
      titulo: true,
      creadaEn: true,
      actualizadaEn: true,
      mensajes: {
        orderBy: { creadoEn: limiteMensajes ? "desc" : "asc" },
        ...(limiteMensajes ? { take: limiteMensajes } : {}),
        select: {
          id: true,
          rol: true,
          contenido: true,
          creadoEn: true,
        },
      },
    },
  });
  if (conversacion && limiteMensajes) conversacion.mensajes.reverse();
  return conversacion;
}

/** Asigna un título derivado del primer mensaje solo si la conversación conserva el título inicial. */
export async function asignarTituloInicialConversacionIA(
  conversacionIdEntrada: unknown,
  tituloEntrada: unknown
): Promise<boolean> {
  const usuarioId = await obtenerPropietarioAutorizado();
  const conversacionId = validarConversacionId(conversacionIdEntrada);
  if (typeof tituloEntrada !== "string") throw new Error("El título debe ser texto.");
  const titulo = tituloEntrada.trim();
  if (!titulo || titulo.length > 160) throw new Error("El título debe tener entre 1 y 160 caracteres.");

  const resultado = await prisma.conversacionIA.updateMany({
    where: { id: conversacionId, usuarioId, titulo: "Nueva conversación" },
    data: { titulo, actualizadaEn: new Date() },
  });
  return resultado.count === 1;
}

/** Guarda un mensaje y actualiza la fecha de actividad de su conversación atómicamente. */
export async function guardarMensajeIA(
  conversacionIdEntrada: unknown,
  rolEntrada: unknown,
  contenidoEntrada: unknown
) {
  const usuarioId = await obtenerPropietarioAutorizado();
  const conversacionId = validarConversacionId(conversacionIdEntrada);
  const rol = validarRolMensaje(rolEntrada);
  const contenido = validarContenido(contenidoEntrada);

  return prisma.$transaction(async (tx) => {
    const actualizada = await tx.conversacionIA.updateMany({
      where: { id: conversacionId, usuarioId },
      data: { actualizadaEn: new Date() },
    });
    if (actualizada.count !== 1) {
      throw new Error("Conversación no encontrada.");
    }

    return tx.mensajeIA.create({
      data: { conversacionId, rol, contenido },
      select: {
        id: true,
        conversacionId: true,
        rol: true,
        contenido: true,
        creadoEn: true,
      },
    });
  });
}

/** Elimina solo conversaciones propias; los mensajes se eliminan por la FK en cascada. */
export async function eliminarConversacionIA(conversacionIdEntrada: unknown): Promise<boolean> {
  const usuarioId = await obtenerPropietarioAutorizado();
  const conversacionId = validarConversacionId(conversacionIdEntrada);
  const resultado = await prisma.conversacionIA.deleteMany({
    where: { id: conversacionId, usuarioId },
  });
  return resultado.count === 1;
}
