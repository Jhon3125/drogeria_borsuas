import "server-only";

import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import sharp from "sharp";
import { rgb, type PDFDocument, type PDFFont, type PDFImage, type PDFPage } from "pdf-lib";

export const ALTURA_ENCABEZADO_PDF = 92;
export const INICIO_CONTENIDO_PDF = 112;

type EmpresaDocumento = {
  razonSocial?: string | null;
  nombreComercial?: string | null;
  ruc?: string | null;
  direccionFiscal?: string | null;
  telefono?: string | null;
  correo?: string | null;
} | null;

type OpcionesEncabezado = {
  pagina: PDFPage;
  logotipo: PDFImage;
  ancho: number;
  alto: number;
  margen: number;
  regular: PDFFont;
  negrita: PDFFont;
  empresa: EmpresaDocumento;
  titulo: string;
  referencia?: string;
  periodo?: string;
  detalle?: string;
};

const azulMarino = rgb(0.055, 0.16, 0.29);
const verde = rgb(0.04, 0.48, 0.34);
const blanco = rgb(1, 1, 1);
const textoSecundario = rgb(0.87, 0.92, 0.96);

export async function cargarLogotipoPdf(pdf: PDFDocument): Promise<PDFImage> {
  const rutaLogo = resolve(process.cwd(), "public", "branding", "borsuas-logo.svg");
  const svg = await readFile(rutaLogo);
  // Sharp respeta la transparencia del SVG; no se compone ningún fondo.
  const pngTransparente = await sharp(svg).ensureAlpha().png().toBuffer();
  return pdf.embedPng(pngTransparente);
}

function textoSeguro(valor: string) {
  return valor.replace(/[\r\n\t]+/g, " ").replace(/\s+/g, " ").trim()
    .replace(/[\u2013\u2014]/g, "-").replace(/[\u2018\u2019]/g, String.fromCharCode(39))
    .replace(/[\u201c\u201d]/g, String.fromCharCode(34)).replace(/\u2026/g, "...")
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, " ").replace(/[^\u0020-\u00ff]/g, "?");
}

function ajustar(valor: string, fuente: PDFFont, tamano: number, ancho: number) {
  const contenido = textoSeguro(valor);
  if (fuente.widthOfTextAtSize(contenido, tamano) <= ancho) return contenido;
  let final = contenido.length;
  while (final > 0 && fuente.widthOfTextAtSize(`${contenido.slice(0, final)}...`, tamano) > ancho) final--;
  return `${contenido.slice(0, final)}...`;
}

/** Dibuja una cabecera horizontal común para documentos PDF corporativos. */
export function dibujarEncabezadoPdf({ pagina, logotipo, ancho, alto, margen, regular, negrita, empresa, titulo, referencia, periodo, detalle }: OpcionesEncabezado) {
  pagina.drawRectangle({ x: 0, y: alto - ALTURA_ENCABEZADO_PDF, width: ancho, height: ALTURA_ENCABEZADO_PDF, color: azulMarino });
  pagina.drawRectangle({ x: 0, y: alto - ALTURA_ENCABEZADO_PDF - 4, width: ancho, height: 4, color: verde });

  const anchoLogoMaximo = 126;
  const altoLogoMaximo = 40;
  const escalaLogo = Math.min(anchoLogoMaximo / logotipo.width, altoLogoMaximo / logotipo.height);
  const anchoLogo = logotipo.width * escalaLogo;
  const altoLogo = logotipo.height * escalaLogo;
  pagina.drawImage(logotipo, {
    x: margen,
    y: alto - ALTURA_ENCABEZADO_PDF + (ALTURA_ENCABEZADO_PDF - altoLogo) / 2,
    width: anchoLogo,
    height: altoLogo,
  });

  const derecha = ancho - margen;
  const xCentral = margen + 128;
  const xDocumento = derecha - 128;
  const anchoCentral = xDocumento - xCentral - 10;
  const razonSocial = empresa?.razonSocial || empresa?.nombreComercial;
  const lineaEmpresa = [
    razonSocial ? { valor: razonSocial, fuente: negrita, tamano: 7.3 } : null,
    empresa?.ruc ? { valor: `RUC: ${empresa.ruc}`, fuente: regular, tamano: 6.7 } : null,
    empresa?.direccionFiscal ? { valor: empresa.direccionFiscal, fuente: regular, tamano: 6.4 } : null,
    [empresa?.telefono, empresa?.correo].filter(Boolean).join(" · ") ? { valor: [empresa?.telefono, empresa?.correo].filter(Boolean).join(" · "), fuente: regular, tamano: 6.2 } : null,
  ].filter((linea): linea is { valor: string; fuente: PDFFont; tamano: number } => Boolean(linea));
  lineaEmpresa.slice(0, 4).forEach((linea, indice) => {
    pagina.drawText(ajustar(linea.valor, linea.fuente, linea.tamano, anchoCentral), {
      x: xCentral, y: alto - 27 - indice * 13, font: linea.fuente, size: linea.tamano, color: indice === 0 ? blanco : textoSecundario,
    });
  });

  const anchoDocumento = derecha - xDocumento;
  const dibujarDerecha = (valor: string | undefined, y: number, fuente: PDFFont, tamano: number, color: typeof blanco) => {
    if (!valor) return;
    const texto = ajustar(valor, fuente, tamano, anchoDocumento);
    pagina.drawText(texto, { x: derecha - fuente.widthOfTextAtSize(texto, tamano), y, font: fuente, size: tamano, color });
  };
  dibujarDerecha(titulo, alto - 32, negrita, 10.5, blanco);
  dibujarDerecha(referencia, alto - 49, negrita, 7.4, textoSecundario);
  dibujarDerecha(periodo, alto - 63, regular, 6.6, textoSecundario);
  dibujarDerecha(detalle, alto - 76, regular, 6.2, textoSecundario);
}
