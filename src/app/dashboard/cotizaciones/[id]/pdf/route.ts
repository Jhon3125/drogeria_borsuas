import { existsSync, realpathSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { extname, isAbsolute, relative, resolve, sep } from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { PDFDocument, StandardFonts, rgb, type PDFImage, type PDFPage, type PDFFont } from "pdf-lib";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { obtenerConfiguracionEmpresa } from "@/lib/configuracion/empresa";
import { ROLES_COMERCIAL } from "@/lib/comercial-roles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BLUE = rgb(0.055, 0.16, 0.29);
const INK = rgb(0.12, 0.17, 0.23);
const MUTED = rgb(0.40, 0.46, 0.53);
const PALE = rgb(0.95, 0.97, 0.99);
const GREEN = rgb(0.04, 0.48, 0.34);
const LIGHT_GREEN = rgb(0.91, 0.97, 0.94);
const WHITE = rgb(1, 1, 1);
const WIDTH = 595.28;
const HEIGHT = 841.89;
const MARGIN = 40;
const CONTENT_BOTTOM = 76;
const MONEY = (value: number, moneda: "PEN" | "USD") => `${moneda === "USD" ? "US$" : "S/"} ${value.toFixed(2)}`;
const cents = (value: { toString(): string }) => Math.round(Number(value.toString()) * 100);
const clean = (value: string) => value.replace(/[\r\n\t]+/g, " ").replace(/\s+/g, " ").trim();

// Helvetica/WinAnsi admite los caracteres latinos usados en español.
function safe(value: string) {
  return clean(value)
    .replace(/[\u2013\u2014]/g, "-").replace(/[\u2018\u2019]/g, String.fromCharCode(39)).replace(/[\u201c\u201d]/g, String.fromCharCode(34)).replace(/\u2026/g, "...").replace(/\u2022/g, "-")
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, " ").replace(/[^\u0020-\u00ff]/g, "?");
}
function fit(value: string, font: PDFFont, size: number, maxWidth: number) {
  const content = safe(value);
  if (font.widthOfTextAtSize(content, size) <= maxWidth) return content;
  let end = content.length;
  while (end > 0 && font.widthOfTextAtSize(`${content.slice(0, end)}...`, size) > maxWidth) end--;
  return `${content.slice(0, end)}...`;
}
function text(page: PDFPage, value: string, x: number, y: number, font: PDFFont, size = 10, color = INK, maxWidth?: number) {
  page.drawText(maxWidth ? fit(value, font, size, maxWidth) : safe(value), { x, y, font, size, color });
}
function right(page: PDFPage, value: string, xRight: number, y: number, font: PDFFont, size = 10, color = INK) {
  const content = safe(value);
  text(page, content, xRight - font.widthOfTextAtSize(content, size), y, font, size, color);
}
function splitLines(value: string, font: PDFFont, size: number, maxWidth: number) {
  const lines: string[] = [];
  let current = "";
  for (const word of safe(value).split(" ")) {
    const candidate = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, size) <= maxWidth) { current = candidate; continue; }
    if (current) lines.push(current);
    current = font.widthOfTextAtSize(word, size) <= maxWidth ? word : fit(word, font, size, maxWidth);
  }
  if (current) lines.push(current);
  return lines.length ? lines : [""];
}
function fechaPE(fecha: Date, zona = "America/Lima") {
  return new Intl.DateTimeFormat("es-PE", { timeZone: zona, day: "2-digit", month: "2-digit", year: "numeric" }).format(fecha);
}
function rutaPublicaValida(ruta: string) {
  if (!ruta.startsWith("/") || ruta.startsWith("//") || ruta.includes("\\") || /[?#]/.test(ruta)) return null;
  const raiz = resolve(process.cwd(), "public");
  const archivo = resolve(raiz, `.${ruta}`);
  if (!existsSync(archivo)) return null;
  const real = realpathSync(archivo);
  const relativa = relative(raiz, real);
  if (!relativa || isAbsolute(relativa) || relativa === ".." || relativa.startsWith(`..${sep}`)) return null;
  return { archivo: real, extension: extname(real).toLowerCase() };
}
async function cargarLogotipo(pdf: PDFDocument, ruta: string | null | undefined): Promise<PDFImage | null> {
  if (!ruta) return null;
  try {
    const local = rutaPublicaValida(ruta);
    if (!local) return null;
    const bytes = await readFile(local.archivo);
    if (local.extension === ".png") return await pdf.embedPng(bytes);
    if (local.extension === ".jpg" || local.extension === ".jpeg") return await pdf.embedJpg(bytes);
    // pdf-lib no convierte SVG; se conserva el nombre corporativo como alternativa tipográfica.
    return null;
  } catch {
    return null;
  }
}

export async function GET(_request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user) return new NextResponse("No autenticado", { status: 401 });
  const usuarioId = Number(session.user.id);
  if (!Number.isSafeInteger(usuarioId) || usuarioId <= 0) return new NextResponse("Sin permisos", { status: 403 });
  const usuario = await prisma.usuario.findUnique({ where: { id: usuarioId }, select: { estado: true, rol: true } });
  if (!usuario || usuario.estado !== "ACTIVO" || !ROLES_COMERCIAL.includes(usuario.rol)) {
    return new NextResponse("Sin permisos", { status: 403 });
  }

  const { id } = await context.params;
  if (!/^\d+$/.test(id) || !Number.isSafeInteger(Number(id)) || Number(id) <= 0) {
    return new NextResponse("Identificador inválido", { status: 400 });
  }
  const cotizacion = await prisma.cotizacion.findFirst({
    where: { id: Number(id), ...(usuario.rol === "COMERCIAL" ? { vendedorId: usuarioId } : {}) },
    include: {
      cliente: { select: { razonSocial: true, documento: true, direccion: true, correo: true, telefono: true } },
      detalles: { orderBy: { id: "asc" }, include: { producto: { select: { nombre: true, codigo: true, descripcion: true, unidadMedida: true } } } },
    },
  });
  if (!cotizacion) return new NextResponse("Cotización no encontrada", { status: 404 });
  const empresa = await obtenerConfiguracionEmpresa();
  const moneda = cotizacion.moneda;
  const numeroCotizacion = `COT-${String(cotizacion.id).padStart(5, "0")}`;
  const versionCotizacion = cotizacion.version;
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Cotización ${numeroCotizacion}`);
  if (empresa?.razonSocial || empresa?.nombreComercial) pdf.setAuthor(empresa.nombreComercial || empresa.razonSocial || "");
  const logo = await cargarLogotipo(pdf, empresa?.logoLocal);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const emision = fechaPE(cotizacion.fecha);
  const vigencia = cotizacion.validezHasta ? fechaPE(cotizacion.validezHasta, "UTC") : null;
  const pagina = pdf.addPage([WIDTH, HEIGHT]);
  const paginas: PDFPage[] = [pagina];
  let page = pagina;
  let y = 0;

  function encabezado(p: PDFPage, continuacion: boolean) {
    p.drawRectangle({ x: 0, y: HEIGHT - 120, width: WIDTH, height: 120, color: BLUE });
    p.drawRectangle({ x: 0, y: HEIGHT - 124, width: WIDTH, height: 4, color: GREEN });
    const logoX = MARGIN;
    const nombreX = logo ? MARGIN + 73 : MARGIN;
    if (logo) {
      const escala = Math.min(58 / logo.width, 62 / logo.height);
      const ancho = logo.width * escala;
      const alto = logo.height * escala;
      p.drawImage(logo, { x: logoX, y: HEIGHT - 92 + (62 - alto) / 2, width: ancho, height: alto });
    }
    const nombre = empresa?.nombreComercial || empresa?.razonSocial;
    if (nombre) text(p, nombre, nombreX, HEIGHT - 43, bold, 14, WHITE, 292 - (nombreX - MARGIN));
    if (!continuacion) {
      const detalleEmpresa = [
        empresa?.razonSocial && empresa?.nombreComercial ? `Razón social: ${empresa.razonSocial}` : null,
        empresa?.ruc ? `RUC: ${empresa.ruc}` : null,
        empresa?.direccionFiscal,
        [empresa?.telefono, empresa?.correo].filter(Boolean).join(" · ") || null,
      ].filter((value): value is string => Boolean(value));
      detalleEmpresa.slice(0, 3).forEach((value, index) => text(p, value, nombreX, HEIGHT - 61 - index * 13, regular, 8, rgb(0.87, 0.92, 0.96), 305 - (nombreX - MARGIN)));
    }
    const titulo = continuacion ? "COTIZACI\u00D3N - CONTINUACI\u00D3N" : "COTIZACI\u00D3N";
    right(p, titulo, WIDTH - MARGIN, HEIGHT - 39, bold, continuacion ? 11 : 17, WHITE);
    right(p, numeroCotizacion, WIDTH - MARGIN, HEIGHT - 60, bold, 11, rgb(0.87, 0.94, 1));
    right(p, `Versión ${versionCotizacion}`, WIDTH - MARGIN, HEIGHT - 78, regular, 8, rgb(0.87, 0.94, 1));
    if (continuacion) right(p, "Detalle de productos", WIDTH - MARGIN, HEIGHT - 96, regular, 8, rgb(0.87, 0.94, 1));
  }
  function nuevaPagina(conTabla: boolean) {
    page = pdf.addPage([WIDTH, HEIGHT]);
    paginas.push(page);
    encabezado(page, true);
    y = HEIGHT - 145;
    if (conTabla) encabezadoTabla();
  }
  function encabezadoTabla() {
    const top = y;
    page.drawRectangle({ x: MARGIN, y: top - 23, width: WIDTH - 2 * MARGIN, height: 28, color: PALE });
    const starts = [MARGIN, 65, 117, 265, 307, 347, 419, 483];
    const labels = ["\u00CDTEM", "C\u00D3DIGO", "DESCRIPCI\u00D3N", "CANT.", "UNID.", "P. UNIT.", "DESC.", "IMPORTE"];
    labels.forEach((label, i) => text(page, label, starts[i] + 3, top - 13, bold, 7, BLUE, (starts[i + 1] ?? WIDTH - MARGIN) - starts[i] - 6));
    y -= 33;
  }
  encabezado(page, false);

  const clienteCampos = [
    { value: cotizacion.cliente.razonSocial, strong: true },
    cotizacion.cliente.documento ? { value: `RUC / documento: ${cotizacion.cliente.documento}` } : null,
    cotizacion.cliente.direccion ? { value: `Dirección: ${cotizacion.cliente.direccion}` } : null,
    cotizacion.cliente.telefono ? { value: `Teléfono: ${cotizacion.cliente.telefono}` } : null,
    cotizacion.cliente.correo ? { value: `Correo: ${cotizacion.cliente.correo}` } : null,
  ].filter((item): item is { value: string; strong?: boolean } => Boolean(item));
  const clienteLineas = clienteCampos.flatMap(item => splitLines(item.value, item.strong ? bold : regular, item.strong ? 9 : 8, 300).map((line, index) => ({ line, strong: item.strong && index === 0 })));
  const meta = [
    `Emisión: ${emision}`,
    vigencia ? `Vigencia: ${vigencia}` : null,
    `Estado: ${cotizacion.estado.replaceAll("_", " ")}`,
    `Moneda: ${moneda}`,
  ].filter((item): item is string => Boolean(item));
  const altoTarjeta = Math.max(108, 37 + Math.max(clienteLineas.length, meta.length) * 13);
  const topTarjeta = HEIGHT - 140;
  const baseTarjeta = topTarjeta - altoTarjeta;
  page.drawRectangle({ x: MARGIN, y: baseTarjeta, width: 333, height: altoTarjeta, color: PALE });
  page.drawRectangle({ x: 383, y: baseTarjeta, width: WIDTH - MARGIN - 383, height: altoTarjeta, color: PALE });
  text(page, "CLIENTE", MARGIN + 12, topTarjeta - 19, bold, 8, GREEN);
  clienteLineas.forEach((item, index) => text(page, item.line, MARGIN + 12, topTarjeta - 37 - index * 13, item.strong ? bold : regular, item.strong ? 9 : 8, item.strong ? INK : MUTED, 308));
  text(page, "DATOS DE LA COTIZACI\u00D3N", 395, topTarjeta - 19, bold, 8, GREEN);
  meta.forEach((item, index) => text(page, item, 395, topTarjeta - 39 - index * 14, regular, 8, INK, 150));
  y = baseTarjeta - 27;
  text(page, "DETALLE DE PRODUCTOS", MARGIN, y, bold, 10, BLUE);
  y -= 14;
  encabezadoTabla();

  for (let index = 0; index < cotizacion.detalles.length; index++) {
    const item = cotizacion.detalles[index];
    const unitCents = cents(item.precioUnitario);
    const discountCents = cents(item.descuento);
    const amountCents = unitCents * item.cantidad - discountCents;
    const descripcion = [item.producto.nombre, item.producto.descripcion].filter(Boolean).join(" · ");
    const lineas = splitLines(descripcion, regular, 8, 140);
    let desplazamiento = 0;
    let primeraParte = true;
    while (desplazamiento < lineas.length) {
      if (Math.floor((y - CONTENT_BOTTOM - 14) / 11) < 1) nuevaPagina(true);
      const capacidad = Math.max(1, Math.floor((y - CONTENT_BOTTOM - 14) / 11));
      const parte = lineas.slice(desplazamiento, desplazamiento + capacidad);
      const alto = Math.max(28, parte.length * 11 + 14);
      if (y - alto < CONTENT_BOTTOM) { nuevaPagina(true); continue; }
      const base = y - 13;
      if (primeraParte) {
        right(page, String(index + 1), 61, base, regular, 8, MUTED);
        text(page, item.producto.codigo, 68, base, regular, 7.5, MUTED, 46);
        right(page, String(item.cantidad), 303, base, regular, 8);
        text(page, item.producto.unidadMedida, 310, base, regular, 7.5, MUTED, 34);
        right(page, MONEY(unitCents / 100, moneda), 415, base, regular, 8);
        right(page, discountCents ? MONEY(discountCents / 100, moneda) : "-", 479, base, regular, 8, discountCents ? MUTED : INK);
        right(page, MONEY(amountCents / 100, moneda), WIDTH - MARGIN - 4, base, bold, 8);
      }
      parte.forEach((line, lineIndex) => text(page, line, 120, base - lineIndex * 11, primeraParte && lineIndex === 0 ? bold : regular, 8, INK, 144));
      y -= alto;
      page.drawLine({ start: { x: MARGIN, y: y + 2 }, end: { x: WIDTH - MARGIN, y: y + 2 }, thickness: 0.35, color: rgb(0.87, 0.90, 0.92) });
      desplazamiento += parte.length;
      primeraParte = false;
      if (desplazamiento < lineas.length) nuevaPagina(true);
    }
  }

  const subtotalCents = cents(cotizacion.subtotal);
  const descuentoLineasCents = cotizacion.detalles.reduce((total, item) => total + cents(item.descuento), 0);
  const descuentoGeneralCents = cents(cotizacion.descuento);
  const filasResumen = [
    ["Subtotal", MONEY(subtotalCents / 100, moneda)],
    ["Descuentos por línea", `- ${MONEY(descuentoLineasCents / 100, moneda)}`],
    ["Descuento general", `- ${MONEY(descuentoGeneralCents / 100, moneda)}`],
  ];
  if (y - 132 < CONTENT_BOTTOM) nuevaPagina(false);
  y -= 15;
  const resumenX = 306;
  const resumenAncho = WIDTH - MARGIN - resumenX;
  filasResumen.forEach(([label, amount]) => {
    text(page, label, resumenX + 8, y, regular, 8, MUTED, 130);
    right(page, amount, WIDTH - MARGIN - 8, y, regular, 8, INK);
    y -= 17;
  });
  page.drawRectangle({ x: resumenX, y: y - 7, width: resumenAncho, height: 31, color: LIGHT_GREEN });
  page.drawRectangle({ x: resumenX, y: y - 7, width: 3, height: 31, color: GREEN });
  text(page, "TOTAL COTIZADO", resumenX + 10, y + 4, bold, 9, GREEN);
  right(page, MONEY(cents(cotizacion.importeTotal) / 100, moneda), WIDTH - MARGIN - 8, y + 4, bold, 11, GREEN);
  y -= 34;

  const condiciones = [
    vigencia ? `Vigencia de la cotización: hasta ${vigencia}` : null,
    cotizacion.condicionPago ? `Forma de pago: ${cotizacion.condicionPago}` : null,
    cotizacion.plazoEntrega ? `Tiempo de entrega: ${cotizacion.plazoEntrega}` : null,
    cotizacion.observaciones ? `Observaciones: ${cotizacion.observaciones}` : null,
  ].filter((value): value is string => Boolean(value));
  if (condiciones.length) {
    if (y - 45 < CONTENT_BOTTOM) nuevaPagina(false);
    y -= 8;
    text(page, "CONDICIONES COMERCIALES", MARGIN, y, bold, 9, BLUE);
    y -= 17;
    for (const condicion of condiciones) {
      const lineasCondicion = splitLines(condicion, regular, 8, WIDTH - 2 * MARGIN - 8);
      for (const linea of lineasCondicion) {
        if (y - 12 < CONTENT_BOTTOM) nuevaPagina(false);
        text(page, linea, MARGIN + 4, y, regular, 8, INK, WIDTH - 2 * MARGIN - 8);
        y -= 12;
      }
    }
  }

  if (y - 78 < CONTENT_BOTTOM) nuevaPagina(false);
  y -= 22;
  text(page, "CONFORMIDAD DEL CLIENTE", MARGIN, y, bold, 8, BLUE);
  const firmaY = y - 31;
  page.drawLine({ start: { x: MARGIN, y: firmaY }, end: { x: MARGIN + 210, y: firmaY }, thickness: 0.7, color: MUTED });
  page.drawLine({ start: { x: MARGIN + 275, y: firmaY }, end: { x: MARGIN + 485, y: firmaY }, thickness: 0.7, color: MUTED });
  text(page, "Nombre y documento", MARGIN, firmaY - 13, regular, 7, MUTED);
  text(page, "Firma y fecha", MARGIN + 275, firmaY - 13, regular, 7, MUTED);

  const pie = empresa?.pieDocumento?.trim() || "Documento comercial informativo. No es comprobante de pago.";
  const pieLineas = splitLines(pie, regular, 7, WIDTH - 2 * MARGIN - 96).slice(0, 2);
  paginas.forEach((p, index) => {
    p.drawLine({ start: { x: MARGIN, y: 58 }, end: { x: WIDTH - MARGIN, y: 58 }, thickness: 0.6, color: rgb(0.83, 0.87, 0.90) });
    pieLineas.forEach((linea, i) => text(p, linea, MARGIN, 45 - i * 9, regular, 7, MUTED, WIDTH - 2 * MARGIN - 96));
    right(p, `Página ${index + 1} de ${paginas.length}`, WIDTH - MARGIN, 30, regular, 7, MUTED);
  });

  const bytes = await pdf.save();
  return new NextResponse(new Uint8Array(bytes), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="Cotizacion-${numeroCotizacion}.pdf"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
