import { existsSync, realpathSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { extname, isAbsolute, relative, resolve, sep } from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFImage, type PDFPage } from "pdf-lib";
import { auth } from "@/auth";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { obtenerConfiguracionEmpresa } from "@/lib/configuracion/empresa";
import { ROLES_COMPRAS_LECTURA } from "@/lib/compras-roles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const WIDTH = 595.28;
const HEIGHT = 841.89;
const MARGIN = 40;
const BOTTOM = 76;
const NAVY = rgb(0.055, 0.16, 0.29);
const GREEN = rgb(0.04, 0.48, 0.34);
const INK = rgb(0.12, 0.17, 0.23);
const MUTED = rgb(0.40, 0.46, 0.53);
const PALE = rgb(0.95, 0.97, 0.99);
const WHITE = rgb(1, 1, 1);

function safe(value: string) {
  return value.replace(/[\r\n\t]+/g, " ").replace(/\s+/g, " ").trim()
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/[\u2018\u2019]/g, String.fromCharCode(39))
    .replace(/[\u201c\u201d]/g, String.fromCharCode(34))
    .replace(/\u2026/g, "...").replace(/\u2022/g, "-")
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, " ")
    .replace(/[^\u0020-\u00ff]/g, "?");
}

function fit(value: string, font: PDFFont, size: number, width: number) {
  const content = safe(value);
  if (font.widthOfTextAtSize(content, size) <= width) return content;
  let end = content.length;
  while (end > 0 && font.widthOfTextAtSize(`${content.slice(0, end)}...`, size) > width) end--;
  return `${content.slice(0, end)}...`;
}

function lines(value: string, font: PDFFont, size: number, width: number) {
  const result: string[] = [];
  let current = "";
  for (const word of safe(value).split(" ")) {
    const candidate = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, size) <= width) current = candidate;
    else {
      if (current) result.push(current);
      current = font.widthOfTextAtSize(word, size) <= width ? word : fit(word, font, size, width);
    }
  }
  if (current) result.push(current);
  return result.length ? result : [""];
}

function draw(page: PDFPage, value: string, x: number, y: number, font: PDFFont, size = 9, color = INK, maxWidth?: number) {
  page.drawText(maxWidth ? fit(value, font, size, maxWidth) : safe(value), { x, y, font, size, color });
}

function drawRight(page: PDFPage, value: string, right: number, y: number, font: PDFFont, size = 9, color = INK) {
  const content = safe(value);
  draw(page, content, right - font.widthOfTextAtSize(content, size), y, font, size, color);
}

function fechaPeru(value: Date | null) {
  if (!value) return "No especificada";
  return new Intl.DateTimeFormat("es-PE", { timeZone: "America/Lima", day: "2-digit", month: "long", year: "numeric" }).format(value);
}

function rutaPublicaValida(ruta: string) {
  if (!ruta.startsWith("/") || ruta.startsWith("//") || ruta.includes("\\") || /[?#]/.test(ruta)) return null;
  const publicRoot = resolve(process.cwd(), "public");
  const candidate = resolve(publicRoot, `.${ruta}`);
  if (!existsSync(candidate)) return null;
  const real = realpathSync(candidate);
  const inside = relative(publicRoot, real);
  if (!inside || isAbsolute(inside) || inside === ".." || inside.startsWith(`..${sep}`)) return null;
  return { file: real, extension: extname(real).toLowerCase() };
}

async function cargarLogo(pdf: PDFDocument, ruta: string | null | undefined): Promise<PDFImage | null> {
  if (!ruta) return null;
  try {
    const local = rutaPublicaValida(ruta);
    if (!local) return null;
    const bytes = await readFile(local.file);
    if (local.extension === ".png") return await pdf.embedPng(bytes);
    if ([".jpg", ".jpeg"].includes(local.extension)) return await pdf.embedJpg(bytes);
  } catch {
    return null;
  }
  return null;
}

export async function GET(_request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user) return new NextResponse("No autenticado", { status: 401 });
  const usuarioId = Number(session.user.id);
  if (!Number.isSafeInteger(usuarioId) || usuarioId <= 0) return new NextResponse("Sin permisos", { status: 403 });
  const usuario = await prisma.usuario.findUnique({ where: { id: usuarioId }, select: { estado: true, rol: true } });
  if (!usuario || usuario.estado !== "ACTIVO" || !ROLES_COMPRAS_LECTURA.includes(usuario.rol)) {
    return new NextResponse("Sin permisos", { status: 403 });
  }

  const { id } = await context.params;
  if (!/^\d+$/.test(id) || !Number.isSafeInteger(Number(id)) || Number(id) <= 0) {
    return new NextResponse("Identificador invalido", { status: 400 });
  }
  const compra = await prisma.compra.findUnique({
    where: { id: Number(id) },
    include: {
      proveedor: { select: { razonSocial: true, ruc: true, direccion: true, telefono: true, correo: true } },
      detalles: {
        orderBy: { id: "asc" },
        include: { producto: { select: { codigo: true, nombre: true, descripcion: true, unidadMedida: true } } },
      },
    },
  });
  if (!compra) return new NextResponse("Orden de compra no encontrada", { status: 404 });

  const empresa = await obtenerConfiguracionEmpresa();
  const pdf = await PDFDocument.create();
  const codigo = `OC-${String(compra.id).padStart(5, "0")}`;
  pdf.setTitle(`Orden de compra ${codigo}`);
  if (empresa?.razonSocial || empresa?.nombreComercial) pdf.setAuthor(empresa.nombreComercial || empresa.razonSocial || "");
  const logo = await cargarLogo(pdf, empresa?.logoLocal);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  let page = pdf.addPage([WIDTH, HEIGHT]);
  const pages: PDFPage[] = [page];
  let y = 0;

  function header(target: PDFPage, continuation: boolean) {
    target.drawRectangle({ x: 0, y: HEIGHT - 120, width: WIDTH, height: 120, color: NAVY });
    target.drawRectangle({ x: 0, y: HEIGHT - 124, width: WIDTH, height: 4, color: GREEN });
    const nameX = logo ? MARGIN + 70 : MARGIN;
    if (logo) {
      const scale = Math.min(54 / logo.width, 62 / logo.height);
      const width = logo.width * scale;
      const height = logo.height * scale;
      target.drawImage(logo, { x: MARGIN, y: HEIGHT - 91 + (62 - height) / 2, width, height });
    }
    const companyName = empresa?.nombreComercial || empresa?.razonSocial;
    if (companyName) draw(target, companyName, nameX, HEIGHT - 41, bold, 13, WHITE, 300 - (nameX - MARGIN));
    if (!continuation) {
      const details = [
        empresa?.razonSocial && empresa?.nombreComercial ? `Raz\u00F3n social: ${empresa.razonSocial}` : null,
        empresa?.ruc ? `RUC: ${empresa.ruc}` : null,
        empresa?.direccionFiscal,
        [empresa?.telefono, empresa?.correo].filter(Boolean).join(" | ") || null,
      ].filter((value): value is string => Boolean(value));
      details.slice(0, 4).forEach((value, index) => draw(target, value, nameX, HEIGHT - 60 - index * 13, regular, 7.5, rgb(0.87, 0.92, 0.96), 300 - (nameX - MARGIN)));
    }
    drawRight(target, continuation ? "ORDEN DE COMPRA - CONTINUACION" : "ORDEN DE COMPRA", WIDTH - MARGIN, HEIGHT - 40, bold, continuation ? 10 : 14, WHITE);
    drawRight(target, codigo, WIDTH - MARGIN, HEIGHT - 62, bold, 11, rgb(0.87, 0.94, 1));
    if (continuation) drawRight(target, "Detalle de productos", WIDTH - MARGIN, HEIGHT - 83, regular, 8, rgb(0.87, 0.94, 1));
  }

  function tableHeader() {
    const top = y;
    page.drawRectangle({ x: MARGIN, y: top - 23, width: WIDTH - 2 * MARGIN, height: 28, color: PALE });
    const starts = [MARGIN, 66, 117, 283, 324, 367, 455, WIDTH - MARGIN];
    const labels = ["\u00CDTEM", "C\u00D3DIGO", "DESCRIPCI\u00D3N", "CANT.", "UNID.", "P. UNIT.", "IMPORTE"];
    labels.forEach((label, index) => draw(page, label, starts[index] + 3, top - 13, bold, 7, NAVY, starts[index + 1] - starts[index] - 6));
    y -= 33;
  }

  function newPage(withTable: boolean) {
    page = pdf.addPage([WIDTH, HEIGHT]);
    pages.push(page);
    header(page, true);
    y = HEIGHT - 145;
    if (withTable) tableHeader();
  }

  header(page, false);
  const infoTop = HEIGHT - 142;
  const infoHeight = 132;
  page.drawRectangle({ x: MARGIN, y: infoTop - infoHeight, width: 250, height: infoHeight, color: PALE });
  page.drawRectangle({ x: 300, y: infoTop - infoHeight, width: WIDTH - MARGIN - 300, height: infoHeight, color: PALE });
  draw(page, "PROVEEDOR", MARGIN + 12, infoTop - 19, bold, 8, GREEN);
  const provider = [
    { text: compra.proveedor.razonSocial, strong: true },
    compra.proveedor.ruc ? { text: `RUC: ${compra.proveedor.ruc}` } : null,
    compra.proveedor.direccion ? { text: `Direcci\u00F3n: ${compra.proveedor.direccion}` } : null,
    compra.proveedor.telefono ? { text: `Tel\u00E9fono: ${compra.proveedor.telefono}` } : null,
    compra.proveedor.correo ? { text: `Correo: ${compra.proveedor.correo}` } : null,
  ].filter((item): item is { text: string; strong?: boolean } => Boolean(item));
  let providerY = infoTop - 38;
  for (const field of provider) {
    for (const line of lines(field.text, field.strong ? bold : regular, field.strong ? 9 : 8, 222)) {
      draw(page, line, MARGIN + 12, providerY, field.strong ? bold : regular, field.strong ? 9 : 8, field.strong ? INK : MUTED, 222);
      providerY -= 13;
    }
  }
  draw(page, "DATOS DE LA ORDEN", 312, infoTop - 19, bold, 8, GREEN);
  [
    `C\u00F3digo: ${codigo}`,
    `Emisi\u00F3n: ${fechaPeru(compra.fecha)}`,
    `Estado: ${compra.estado.replaceAll("_", " ")}`,
    `Entrega esperada: ${fechaPeru(compra.fechaEntregaEstimada)}`,
    `Moneda: ${compra.moneda}`,
    compra.tipoCambio ? `Tipo de cambio: ${compra.tipoCambio.toFixed(6)}` : null,
  ].filter((value): value is string => Boolean(value)).forEach((value, index) => draw(page, value, 312, infoTop - 39 - index * 14, regular, 8, INK, WIDTH - MARGIN - 324));

  y = infoTop - infoHeight - 27;
  draw(page, "PRODUCTOS SOLICITADOS", MARGIN, y, bold, 10, NAVY);
  y -= 14;
  tableHeader();
  for (const [index, detail] of compra.detalles.entries()) {
    const description = lines(`${detail.producto.nombre}${detail.producto.descripcion ? ` - ${detail.producto.descripcion}` : ""}`, regular, 8, 152);
    let offset = 0;
    let firstSegment = true;
    while (offset < description.length) {
      if (y - BOTTOM - 14 < 11) newPage(true);
      const capacity = Math.max(1, Math.floor((y - BOTTOM - 14) / 11));
      const segment = description.slice(offset, offset + capacity);
      const rowHeight = Math.max(29, segment.length * 11 + 14);
      if (y - rowHeight < BOTTOM) { newPage(true); continue; }
      const baseline = y - 13;
      if (firstSegment) {
        drawRight(page, String(index + 1), 62, baseline, regular, 8, MUTED);
        draw(page, detail.producto.codigo, 69, baseline, regular, 7.5, MUTED, 43);
        drawRight(page, String(detail.cantidad), 315, baseline, regular, 8);
        draw(page, detail.producto.unidadMedida, 322, baseline, regular, 7.5, MUTED, 40);
        drawRight(page, `${compra.moneda === "USD" ? "US$" : "S/"} ${detail.precioUnitario.toFixed(2)}`, 450, baseline, regular, 8);
        drawRight(page, `${compra.moneda === "USD" ? "US$" : "S/"} ${detail.precioUnitario.mul(detail.cantidad).toFixed(2)}`, WIDTH - MARGIN - 4, baseline, bold, 8);
      }
      segment.forEach((line, lineIndex) => draw(page, line, 119, baseline - lineIndex * 11, firstSegment && lineIndex === 0 ? bold : regular, 8, INK, 152));
      y -= rowHeight;
      page.drawLine({ start: { x: MARGIN, y: y + 2 }, end: { x: WIDTH - MARGIN, y: y + 2 }, thickness: 0.35, color: rgb(0.87, 0.90, 0.92) });
      offset += segment.length;
      firstSegment = false;
      if (offset < description.length) newPage(true);
    }
  }
  if (compra.detalles.length === 0) {
    draw(page, "No hay productos registrados en esta orden.", MARGIN + 8, y - 10, regular, 8, MUTED);
    y -= 28;
  }

  if (y - 78 < BOTTOM) newPage(false);
  y -= 13;
  const currency = compra.moneda === "USD" ? "US$" : "S/";
  const subtotal = compra.detalles.reduce(
    (total, detail) => total.add(detail.precioUnitario.mul(detail.cantidad)),
    new Prisma.Decimal(0),
  );
  draw(page, "Subtotal de productos", 340, y, regular, 8, MUTED);
  drawRight(page, `${currency} ${subtotal.toFixed(2)}`, WIDTH - MARGIN - 8, y, regular, 8);
  y -= 19;
  page.drawRectangle({ x: 330, y: y - 7, width: WIDTH - MARGIN - 330, height: 32, color: rgb(0.91, 0.97, 0.94) });
  page.drawRectangle({ x: 330, y: y - 7, width: 3, height: 32, color: GREEN });
  draw(page, "TOTAL DE LA ORDEN", 340, y + 4, bold, 9, GREEN);
  drawRight(page, `${currency} ${compra.importeTotal.toFixed(2)}`, WIDTH - MARGIN - 8, y + 4, bold, 11, GREEN);
  y -= 38;

  if (compra.observaciones?.trim()) {
    const observationLines = lines(`Observaciones: ${compra.observaciones}`, regular, 8, WIDTH - 2 * MARGIN - 8);
    if (y - 31 < BOTTOM) newPage(false);
    y -= 9;
    draw(page, "CONDICIONES Y OBSERVACIONES", MARGIN, y, bold, 9, NAVY);
    y -= 16;
    for (const line of observationLines) {
      if (y - 12 < BOTTOM) newPage(false);
      draw(page, line, MARGIN + 4, y, regular, 8, INK, WIDTH - 2 * MARGIN - 8);
      y -= 12;
    }
  }

  const footer = empresa?.pieDocumento?.trim() || "Documento de compra generado por Borsuas ERP.";
  pages.forEach((target, index) => {
    target.drawLine({ start: { x: MARGIN, y: 58 }, end: { x: WIDTH - MARGIN, y: 58 }, thickness: 0.6, color: rgb(0.83, 0.87, 0.90) });
    draw(target, footer, MARGIN, 43, regular, 7, MUTED, WIDTH - 2 * MARGIN - 100);
    drawRight(target, `P\u00E1gina ${index + 1} de ${pages.length}`, WIDTH - MARGIN, 30, regular, 7, MUTED);
  });

  const bytes = await pdf.save();
  return new NextResponse(new Uint8Array(bytes), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="OrdenCompra-${codigo}.pdf"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
