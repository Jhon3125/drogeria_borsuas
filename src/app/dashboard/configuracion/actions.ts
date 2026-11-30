"use server";
import { existsSync, realpathSync } from "node:fs";
import { extname, isAbsolute, relative, resolve, sep } from "node:path";
import { z } from "zod";
import { exigirRol } from "@/lib/guard";
import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
export async function guardarConfiguracion(data: FormData) {
 await exigirRol(["SUPER_ADMIN", "ADMIN"]);
 const dias = Number(data.get("diasAlertaVencimiento"));
 if (!Number.isInteger(dias) || dias < 1 || dias > 365) throw new Error("El rango permitido es de 1 a 365 días.");
 await prisma.configuracionSistema.upsert({where:{id:1},create:{id:1,diasAlertaVencimiento:dias},update:{diasAlertaVencimiento:dias}});
 revalidatePath("/dashboard/alertas"); revalidatePath("/dashboard/configuracion");
 redirect("/dashboard/configuracion?tab=alertas&ok=guardado");
}

export type ResultadoConfiguracionEmpresa = { ok?: string; error?: string } | undefined;

function rucPeruValido(valor: string) {
 if (!/^\d{11}$/.test(valor)) return false;
 const pesos = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
 const suma = pesos.reduce((total, peso, indice) => total + Number(valor[indice]) * peso, 0);
 const resto = suma % 11;
 const verificador = 11 - resto;
 const digito = verificador === 10 ? 0 : verificador === 11 ? 1 : verificador;
 return Number(valor[10]) === digito;
}

function logoLocalDisponible(valor: string) {
 if (!valor) return true;
 if (!valor.startsWith("/") || valor.startsWith("//") || valor.includes("\\") || /[?#]/.test(valor)) return false;
 if (![".svg", ".png", ".jpg", ".jpeg", ".webp"].includes(extname(valor).toLowerCase())) return false;
 const raizPublica = resolve(process.cwd(), "public");
 const archivo = resolve(raizPublica, `.${valor}`);
 if (!existsSync(archivo)) return false;
 const destino = realpathSync(archivo);
 const relativo = relative(raizPublica, destino);
 return Boolean(relativo) && !isAbsolute(relativo) && relativo !== ".." && !relativo.startsWith(`..${sep}`);
}

const opcional = (limite: number) => z.string().trim().max(limite).transform(valor => valor || null);
const configuracionEmpresaSchema = z.object({
 razonSocial: opcional(180),
 nombreComercial: opcional(180),
 ruc: z.string().trim().max(11, "El RUC debe tener 11 dígitos.").refine(valor => !valor || rucPeruValido(valor), "Ingresa un RUC de 11 dígitos con checksum válido.").transform(valor => valor || null),
 direccionFiscal: opcional(300),
 telefono: z.string().trim().max(40).refine(valor => !valor || /^[+]?[\d\s().-]{7,25}$/.test(valor), "Ingresa un teléfono válido.").transform(valor => valor || null),
 correo: z.string().trim().max(254).refine(valor => !valor || z.string().email().safeParse(valor).success, "Ingresa un correo electrónico válido.").transform(valor => valor || null),
 sitioWeb: z.string().trim().max(255).refine(valor => {
  if (!valor) return true;
  try { const url = new URL(valor); return url.protocol === "http:" || url.protocol === "https:"; } catch { return false; }
 }, "Ingresa una URL válida que comience con https:// o http://.").transform(valor => valor || null),
 logoLocal: z.string().trim().max(500).refine(logoLocalDisponible, "Usa la ruta de una imagen local existente dentro de public/.").transform(valor => valor || null),
 pieDocumento: opcional(1000),
});

export async function guardarConfiguracionEmpresa(_previo: ResultadoConfiguracionEmpresa, formulario: FormData): Promise<ResultadoConfiguracionEmpresa> {
 const usuario = await exigirRol(["ADMIN", "SUPER_ADMIN"]);
 const datos = configuracionEmpresaSchema.safeParse({
  razonSocial: String(formulario.get("razonSocial") ?? ""),
  nombreComercial: String(formulario.get("nombreComercial") ?? ""),
  ruc: String(formulario.get("ruc") ?? ""),
  direccionFiscal: String(formulario.get("direccionFiscal") ?? ""),
  telefono: String(formulario.get("telefono") ?? ""),
  correo: String(formulario.get("correo") ?? ""),
  sitioWeb: String(formulario.get("sitioWeb") ?? ""),
  logoLocal: String(formulario.get("logoLocal") ?? ""),
  pieDocumento: String(formulario.get("pieDocumento") ?? ""),
 });
 if (!datos.success) return { error: datos.error.issues[0]?.message ?? "Revisa los datos ingresados." };
 const actualizadaPorId = Number(usuario.id);
 try {
  await prisma.configuracionEmpresa.upsert({
   where: { id: 1 },
   create: { id: 1, ...datos.data, actualizadaPorId },
   update: { ...datos.data, actualizadaPorId },
  });
  revalidatePath("/dashboard/configuracion");
  return { ok: "Datos de la empresa guardados correctamente." };
 } catch (error) {
  console.error("Error al guardar los datos de la empresa:", error);
  return { error: "No se pudieron guardar los datos empresariales. Revisa la conexión e inténtalo nuevamente." };
 }
}
