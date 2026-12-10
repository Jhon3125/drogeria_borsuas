import { existsSync, realpathSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { extname, isAbsolute, relative, resolve, sep } from "node:path";
import { NextRequest } from "next/server";
import ExcelJS from "exceljs";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFImage, type PDFPage } from "pdf-lib";
import { Prisma } from "@/generated/prisma/client";
import type { MetodoPago } from "@/generated/prisma/enums";
import { prisma } from "@/lib/prisma";
import { exigirRol } from "@/lib/guard";
import { calcularGasto } from "@/lib/gastos/calculos";
import { obtenerConfiguracionEmpresa } from "@/lib/configuracion/empresa";

export const dynamic = "force-dynamic";
const dinero = (n: number) => `S/ ${n.toFixed(2)}`;
const total = (n: number[]) => n.reduce((a,b)=>a+b,0);
type MonedaGasto = "PEN" | "USD";
type GastoReporte = {
  id: number; fecha: Date; monto: Prisma.Decimal; moneda: MonedaGasto; categoriaNombreRegistrado: string;
  anuladoEn: Date | null; motivoAnulacion: string | null; fechaVencimiento: Date | null;
  flujoCajaLegacy: boolean; medioPagoLegacy: MetodoPago | null;
  pagos: { monto: Prisma.Decimal; reversiones: { tipo: "DEVOLUCION_REAL" | "CORRECCION_ERROR"; monto: Prisma.Decimal }[] }[];
};
type ResumenGasto = { original: Prisma.Decimal; efectivo: Prisma.Decimal; netoPagado: Prisma.Decimal; saldo: Prisma.Decimal; cantidad: number; anuladosOriginal: Prisma.Decimal; anuladosCantidad: number };
const cero = () => new Prisma.Decimal(0);
const nuevoResumenGasto = (): ResumenGasto => ({ original: cero(), efectivo: cero(), netoPagado: cero(), saldo: cero(), cantidad: 0, anuladosOriginal: cero(), anuladosCantidad: 0 });
function resumirGastos(gastos: GastoReporte[]) {
  const resumen: Record<MonedaGasto, ResumenGasto> = { PEN: nuevoResumenGasto(), USD: nuevoResumenGasto() };
  for (const gasto of gastos) {
    const moneda = resumen[gasto.moneda];
    if (gasto.anuladoEn) { moneda.anuladosOriginal = moneda.anuladosOriginal.add(gasto.monto); moneda.anuladosCantidad += 1; continue; }
    const calculo = calcularGastoReporte(gasto);
    moneda.original = moneda.original.add(gasto.monto);
    moneda.efectivo = moneda.efectivo.add(calculo.efectivo);
    moneda.netoPagado = moneda.netoPagado.add(calculo.netoPagado);
    moneda.saldo = moneda.saldo.add(calculo.saldo);
    moneda.cantidad += 1;
  }
  return resumen;
}
const dineroGasto = (moneda: MonedaGasto, importe: Prisma.Decimal) => `${moneda} ${importe.toFixed(2)}`;
function calcularGastoReporte(gasto: GastoReporte) {
  const sinPagosRegistrados = gasto.flujoCajaLegacy && gasto.pagos.length === 0;
  const tienePagoLegado = sinPagosRegistrados && gasto.medioPagoLegacy !== null && gasto.medioPagoLegacy !== "CREDITO";
  // Alineado con Caja: solo se infiere el pago legado si no hay PagoGasto backfilleado.
  return calcularGasto(tienePagoLegado ? { ...gasto, pagos: [{ monto: gasto.monto, reversiones: [] }] } : gasto);
}
const campo = (v: unknown) => {
  const raw = String(v ?? "");
  const seguro = /^[\s]*[=+@-]/.test(raw) && !/^-?\d+(?:\.\d+)?$/.test(raw.trim()) ? `'${raw}` : raw;
  return `"${seguro.replace(/"/g, '""')}"`;
};

function textoSeguro(value: string) {
  return value.replace(/[\r\n\t]+/g, " ").replace(/\s+/g, " ").trim()
    .replace(/[\u2013\u2014]/g, "-").replace(/[\u2018\u2019]/g, String.fromCharCode(39))
    .replace(/[\u201c\u201d]/g, String.fromCharCode(34)).replace(/\u2026/g, "...").replace(/\u2022/g, "-")
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, " ").replace(/[^\u0020-\u00ff]/g, "?");
}
function ajustarTexto(value: string, font: PDFFont, size: number, width: number) {
  const text = textoSeguro(value);
  if (font.widthOfTextAtSize(text, size) <= width) return text;
  let end = text.length;
  while (end > 0 && font.widthOfTextAtSize(`${text.slice(0, end)}...`, size) > width) end--;
  return `${text.slice(0, end)}...`;
}
function dividirLineas(value: string, font: PDFFont, size: number, width: number) {
  const result: string[] = [];
  let current = "";
  for (const word of textoSeguro(value).split(" ")) {
    const candidate = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, size) <= width) current = candidate;
    else {
      if (current) result.push(current);
      current = font.widthOfTextAtSize(word, size) <= width ? word : ajustarTexto(word, font, size, width);
    }
  }
  if (current) result.push(current);
  return result.length ? result : [""];
}
function archivoPublico(ruta: string) {
  if (!ruta.startsWith("/") || ruta.startsWith("//") || ruta.includes("\\") || /[?#]/.test(ruta)) return null;
  const root = resolve(process.cwd(), "public");
  const candidate = resolve(root, `.${ruta}`);
  if (!existsSync(candidate)) return null;
  const real = realpathSync(candidate);
  const rel = relative(root, real);
  if (!rel || isAbsolute(rel) || rel === ".." || rel.startsWith(`..${sep}`)) return null;
  return { path: real, extension: extname(real).toLowerCase() };
}
async function cargarLogo(pdf: PDFDocument, ruta: string | null | undefined): Promise<PDFImage | null> {
  if (!ruta) return null;
  try {
    const local = archivoPublico(ruta);
    if (!local) return null;
    const bytes = await readFile(local.path);
    if (local.extension === ".png") return await pdf.embedPng(bytes);
    if ([".jpg", ".jpeg"].includes(local.extension)) return await pdf.embedJpg(bytes);
  } catch { return null; }
  return null;
}

export async function GET(req: NextRequest) {
  await exigirRol(["SUPER_ADMIN", "ADMIN"]);
  const mes = req.nextUrl.searchParams.get("mes") ?? "";
  const formato = req.nextUrl.searchParams.get("formato");
  if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(mes) || !["csv", "xlsx", "pdf"].includes(formato ?? "")) {
    return new Response("Parámetros inválidos", {status: 400});
  }
  const [y,m] = mes.split("-").map(Number);
  const inicio = new Date(Date.UTC(y,m-1,1));
  const fin = new Date(Date.UTC(y,m,1));
  const anterior = new Date(Date.UTC(y,m-2,1));
  const seisInicio = new Date(Date.UTC(y,m-6,1));
  const [ventas,pagos,gastos,despachos,cuentasAbiertas,productosActivos] = await Promise.all([
    prisma.venta.findMany({where:{fecha:{gte:seisInicio,lt:fin},moneda:"PEN",estado:{not:"ANULADA"}},orderBy:{fecha:"asc"},select:{id:true,fecha:true,estado:true,importeTotal:true,saldoPendiente:true,cliente:{select:{razonSocial:true}},detalles:{select:{cantidad:true,precioUnitario:true,descuento:true,producto:{select:{nombre:true,precioCompra:true}}}}}}),
    prisma.pago.findMany({where:{fecha:{gte:seisInicio,lt:fin},venta:{moneda:"PEN",estado:{not:"ANULADA"}}},select:{monto:true,fecha:true,metodoPago:true}}),
    prisma.gasto.findMany({where:{fecha:{gte:seisInicio,lt:fin}},select:{id:true,monto:true,moneda:true,fecha:true,categoriaNombreRegistrado:true,anuladoEn:true,motivoAnulacion:true,fechaVencimiento:true,flujoCajaLegacy:true,medioPagoLegacy:true,pagos:{select:{monto:true,reversiones:{select:{tipo:true,monto:true}}}}}}),
    prisma.despacho.findMany({where:{OR:[{hojaRuta:{fecha:{gte:inicio,lt:fin}}},{entregadoEn:{gte:inicio,lt:fin}}]},select:{id:true,estado:true,entregadoEn:true,hojaRuta:{select:{fecha:true}}}}),
    prisma.venta.aggregate({where:{moneda:"PEN",estado:{not:"ANULADA"},saldoPendiente:{gt:0}},_sum:{saldoPendiente:true},_count:{id:true}}),
    prisma.producto.count({where:{estado:true}}),
  ]);
  const dentro=(d:Date,a:Date,b:Date)=>d>=a&&d<b;
  const vm=ventas.filter(v=>dentro(v.fecha,inicio,fin));
  const va=ventas.filter(v=>dentro(v.fecha,anterior,inicio));
  const pm=pagos.filter(p=>dentro(p.fecha,inicio,fin));
  const pa=pagos.filter(p=>dentro(p.fecha,anterior,inicio));
  const gastosReporte = gastos as GastoReporte[];
  const gm=gastosReporte.filter(g=>dentro(g.fecha,inicio,fin));
  const ga=gastosReporte.filter(g=>dentro(g.fecha,anterior,inicio));
  const resumenMes = resumirGastos(gm);
  const resumenAnterior = resumirGastos(ga);
  const ventasMes=total(vm.map(v=>Number(v.importeTotal)));
  const cobrosMes=total(pm.map(p=>Number(p.monto)));
  const comparativo=[
    ["Ventas",ventasMes,total(va.map(v=>Number(v.importeTotal)))],
    ["Cobros",cobrosMes,total(pa.map(p=>Number(p.monto)))],
  ] as const;
  const productos = new Map<string,{cantidad:number,ingreso:number,costo:number,sinCosto:boolean}>();
  for (const v of vm) {
    const pesos=v.detalles.map(d=>Math.max(0,d.cantidad*Number(d.precioUnitario)-Number(d.descuento)));
    const pesoTotal=total(pesos);
    v.detalles.forEach((d,i)=>{
      const nombre=d.producto.nombre;
      const dato=productos.get(nombre)??{cantidad:0,ingreso:0,costo:0,sinCosto:false};
      dato.cantidad+=d.cantidad;
      dato.ingreso+=pesoTotal>0?Number(v.importeTotal)*pesos[i]/pesoTotal:0;
      const costo=Number(d.producto.precioCompra);
      if(costo<=0)dato.sinCosto=true; else dato.costo+=costo*d.cantidad;
      productos.set(nombre,dato);
    });
  }
  const rentables=[...productos.entries()].sort((a,b)=>b[1].ingreso-a[1].ingreso);
  const clientesDelMes=new Map<string,{total:number,ventas:number}>();
  const productosDelMes=new Map<string,{unidades:number,ventas:number}>();
  for(const venta of vm){
    const cliente=clientesDelMes.get(venta.cliente.razonSocial)??{total:0,ventas:0};cliente.total+=Number(venta.importeTotal);cliente.ventas++;clientesDelMes.set(venta.cliente.razonSocial,cliente);
    for(const detalle of venta.detalles){const producto=productosDelMes.get(detalle.producto.nombre)??{unidades:0,ventas:0};producto.unidades+=detalle.cantidad;producto.ventas++;productosDelMes.set(detalle.producto.nombre,producto);}
  }
  const mejoresClientes=[...clientesDelMes.entries()].sort((a,b)=>b[1].total-a[1].total).slice(0,10);
  const mejoresProductos=[...productosDelMes.entries()].sort((a,b)=>b[1].unidades-a[1].unidades).slice(0,10);
  const variacion=(a:number,b:number)=>b>0?`${((a-b)/b*100).toFixed(1)}%`:"Sin base";
  if (formato==="csv") {
    const rows:unknown[][]=[
      ["BORSUAS ERP - REPORTE OPERATIVO",mes],
      ["Moneda", "PEN"],
      ["Advertencia", "Margen estimado usando precioCompra actual; no es utilidad contable ni costo historico"],
      [],["COMPARATIVO","Mes actual","Mes anterior","Variacion"],
      ...comparativo.map(([n,a,b])=>[n,a.toFixed(2),b.toFixed(2),variacion(a,b)]),
      [],["GASTOS ACTIVOS POR FECHA DEL GASTO","Moneda","Medida","Periodo","Mes anterior"],
      ...(["PEN", "USD"] as const).flatMap(moneda => {
        const actual = resumenMes[moneda], previo = resumenAnterior[moneda];
        return [[moneda,"Importe original",actual.original.toFixed(2),previo.original.toFixed(2)],[moneda,"Gasto efectivo",actual.efectivo.toFixed(2),previo.efectivo.toFixed(2)],[moneda,"Neto pagado",actual.netoPagado.toFixed(2),previo.netoPagado.toFixed(2)],[moneda,"Saldo pendiente",actual.saldo.toFixed(2),previo.saldo.toFixed(2)]];
      }),
      [],["GASTOS ANULADOS - HISTORICO","Moneda","Cantidad","Importe original"],
      ...(["PEN", "USD"] as const).map(moneda => [moneda,resumenMes[moneda].anuladosCantidad,resumenMes[moneda].anuladosOriginal.toFixed(2)]),
      [],["GASTOS ACTIVOS - DETALLE","ID","Fecha del gasto","Categoria","Moneda","Importe original","Gasto efectivo","Neto pagado","Saldo pendiente"],
      ...gm.filter(g=>!g.anuladoEn).map(g=>{const c=calcularGastoReporte(g);return [g.id,g.fecha.toISOString().slice(0,10),g.categoriaNombreRegistrado,g.moneda,g.monto.toFixed(2),c.efectivo.toFixed(2),c.netoPagado.toFixed(2),c.saldo.toFixed(2)];}),
      [],["GASTOS ANULADOS - DETALLE HISTORICO","ID","Fecha del gasto","Fecha de anulacion","Categoria","Moneda","Importe original","Motivo"],
      ...gm.filter(g=>g.anuladoEn).map(g=>[g.id,g.fecha.toISOString().slice(0,10),g.anuladoEn?.toISOString().slice(0,10),g.categoriaNombreRegistrado,g.moneda,g.monto.toFixed(2),g.motivoAnulacion??""]),
      [],["PRODUCTO","Unidades","Ingreso asignado PEN","Costo estimado PEN","Margen estimado PEN"],
      ...rentables.map(([n,d])=>[n,d.cantidad,d.ingreso.toFixed(2),d.sinCosto?"No disponible":d.costo.toFixed(2),d.sinCosto?"Sin calculo":(d.ingreso-d.costo).toFixed(2)]),
      [],["VENTA","Fecha UTC","Cliente","Estado","Total PEN","Saldo actual PEN"],
      ...vm.map(v=>[`VEN-${String(v.id).padStart(5,"0")}`,v.fecha.toISOString().slice(0,10),v.cliente.razonSocial,v.estado,Number(v.importeTotal).toFixed(2),Number(v.saldoPendiente).toFixed(2)]),
    ];
    const contenido="\uFEFF"+rows.map(r=>r.map(campo).join(";")).join("\r\n");
    return new Response(contenido,{headers:{"Content-Type":"text/csv; charset=utf-8","Content-Disposition":`attachment; filename="BORSUAS-reporte-${mes}.csv"`,"Cache-Control":"private, no-store"}});
  }
  const empresa=await obtenerConfiguracionEmpresa();
  if(formato==="xlsx"){
    const workbook=new ExcelJS.Workbook();
    workbook.creator=empresa?.nombreComercial||empresa?.razonSocial||"Borsuas ERP";
    workbook.created=new Date();
    workbook.modified=new Date();
    workbook.company=empresa?.razonSocial||"";
    const companyLine=[empresa?.razonSocial,empresa?.nombreComercial,empresa?.ruc?`RUC ${empresa.ruc}`:null,empresa?.direccionFiscal,empresa?.telefono,empresa?.correo].filter(Boolean).join(" | ");
    const generated=new Date();
    const periodLabel=new Intl.DateTimeFormat("es-PE",{month:"long",year:"numeric",timeZone:"UTC"}).format(inicio);
    const addSheet=(name:string,title:string,headers:string[],widths:number[],rows:(string|number|Date|null)[][],dateCols:number[]=[],moneyCols:number[]=[])=>{
      const sheet=workbook.addWorksheet(name,{views:[{state:"frozen",ySplit:6,showGridLines:false}]});
      headers.forEach((_,i)=>{sheet.getColumn(i+1).width=widths[i]??18;});
      sheet.mergeCells(1,2,1,headers.length);
      const titleCell=sheet.getCell(1,2);titleCell.value=title;titleCell.font={name:"Aptos Display",size:16,bold:true,color:{argb:"FFFFFFFF"}};titleCell.fill={type:"pattern",pattern:"solid",fgColor:{argb:"FF123E70"}};titleCell.alignment={vertical:"middle"};
      sheet.getRow(1).height=34;sheet.getCell(1,1).fill={type:"pattern",pattern:"solid",fgColor:{argb:"FF123E70"}};
      sheet.mergeCells(2,1,2,headers.length);sheet.getCell(2,1).value=companyLine||"Datos empresariales no configurados";sheet.getCell(2,1).font={name:"Aptos",size:9,bold:true,color:{argb:"FF123E70"}};
      sheet.mergeCells(3,1,3,headers.length);sheet.getCell(3,1).value=`Período: ${periodLabel} (${mes}) | Generado: ${generated.toLocaleString("es-PE",{timeZone:"America/Lima"})} (America/Lima)`;sheet.getCell(3,1).font={name:"Aptos",size:9,color:{argb:"FF475569"}};
      sheet.mergeCells(4,1,4,headers.length);sheet.getCell(4,1).value="Filtro aplicado: mes seleccionado en Reportes y BI. Las tendencias abarcan seis meses terminando en el período elegido.";sheet.getCell(4,1).font={name:"Aptos",size:8,italic:true,color:{argb:"FF64748B"}};
      sheet.addRow([]);
      const heading=sheet.addRow(headers);heading.height=24;heading.font={name:"Aptos",size:10,bold:true,color:{argb:"FFFFFFFF"}};heading.fill={type:"pattern",pattern:"solid",fgColor:{argb:"FF123E70"}};heading.alignment={vertical:"middle",wrapText:true};
      const actualRows=rows.length?rows:[["Sin registros para el período y los filtros seleccionados",...headers.slice(1).map(()=>null)]];
      for(const values of actualRows){
        const row=sheet.addRow(values.map(value=>typeof value==="string"&&/^[\s]*[=+@-]/.test(value)&&! /^-?\d+(?:\.\d+)?$/.test(value.trim())?`'${value}`:value));
        row.eachCell((cell,col)=>{cell.font={name:"Aptos",size:9,color:{argb:"FF1E293B"}};cell.alignment={vertical:"top",wrapText:true};if(row.number%2===0)cell.fill={type:"pattern",pattern:"solid",fgColor:{argb:"FFF8FAFC"}};if(dateCols.includes(col)){cell.numFmt="dd/mm/yyyy";}if(moneyCols.includes(col)){cell.numFmt="#,##0.00;[Red]-#,##0.00";}});
      }
      sheet.autoFilter={from:{row:6,column:1},to:{row:sheet.rowCount,column:headers.length}};
      return sheet;
    };
    const resumenRows:[string,number,string][]=[
      ["Ventas emitidas - PEN",ventasMes,"Importe facturado del período; excluye anuladas."],
      ["Cobros registrados - PEN",cobrosMes,"Pagos recibidos en el período, incluso para ventas de meses previos."],
      ["Cuentas por cobrar - PEN",Number(cuentasAbiertas._sum.saldoPendiente??0),`${cuentasAbiertas._count.id} ventas con saldo; cartera abierta actual.`],
      ["Gasto efectivo - PEN",resumenMes.PEN.efectivo.toNumber(),"Importe original menos devoluciones reales; gastos activos por fecha del gasto."],
      ["Gasto efectivo - USD",resumenMes.USD.efectivo.toNumber(),"Importe original menos devoluciones reales; separado de PEN."],
      ["Neto pagado - PEN",resumenMes.PEN.netoPagado.toNumber(),"Pagos menos devoluciones reales y correcciones de error."],
      ["Saldo pendiente de gastos - PEN",resumenMes.PEN.saldo.toNumber(),"Gasto efectivo menos neto pagado."],
      ["Neto pagado - USD",resumenMes.USD.netoPagado.toNumber(),"Pagos menos devoluciones reales y correcciones de error."],
      ["Saldo pendiente de gastos - USD",resumenMes.USD.saldo.toNumber(),"Gasto efectivo menos neto pagado."],
      ["Saldo de ventas emitidas - PEN",total(vm.map(v=>Number(v.saldoPendiente))),"Saldo actual de las ventas emitidas durante el per\u00EDodo."],
      ["Entregas confirmadas",despachos.filter(d=>d.estado==="ENTREGADO"&&d.entregadoEn&&d.entregadoEn>=inicio&&d.entregadoEn<fin).length,"Entregadas dentro del período."],
      ["Productos activos",productosActivos,"Cat\u00E1logo activo al momento de generar el reporte."],
    ];
    const summarySheet=addSheet("Resumen ejecutivo","RESUMEN EJECUTIVO",["Indicador","Valor","Interpretaci\u00F3n"],[38,20,76],resumenRows);
    resumenRows.forEach((_,index)=>{const cell=summarySheet.getCell(index+7,2);if(index<10)cell.numFmt="#,##0.00;[Red]-#,##0.00";cell.font={name:"Aptos",size:10,bold:true,color:{argb:"FF123E70"}};cell.fill={type:"pattern",pattern:"solid",fgColor:{argb:"FFEAF5F0"}};});
    const logoPath=empresa?.logoLocal?archivoPublico(empresa.logoLocal):null;
    if(logoPath&&[".png",".jpg",".jpeg"].includes(logoPath.extension)){
      const imageId=workbook.addImage({filename:logoPath.path,extension:logoPath.extension===".png"?"png":"jpeg"});
      summarySheet.addImage(imageId,{tl:{col:0,row:0},ext:{width:68,height:42}});
    }
    const evolucionRows=Array.from({length:6},(_,i)=>{
      const date=new Date(Date.UTC(y,m-6+i,1)),yy=date.getUTCFullYear(),mm=date.getUTCMonth();
      const same=(d:Date)=>d.getUTCFullYear()===yy&&d.getUTCMonth()===mm;
      const expense=resumirGastos(gastosReporte.filter(g=>same(g.fecha)));
      return [date,total(ventas.filter(v=>same(v.fecha)).map(v=>Number(v.importeTotal))),total(pagos.filter(p=>same(p.fecha)).map(p=>Number(p.monto))),expense.PEN.original.toNumber(),expense.PEN.efectivo.toNumber(),expense.USD.original.toNumber(),expense.USD.efectivo.toNumber()];
    });
    addSheet("Evolucion","EVOLUCIÓN MENSUAL",["Mes","Ventas PEN","Cobros PEN","Obligación original PEN","Gasto efectivo PEN","Obligación original USD","Gasto efectivo USD"],[18,18,18,25,22,25,22],evolucionRows,[1],[2,3,4,5,6,7]);
    addSheet("Ventas PEN","VENTAS EMITIDAS DEL PERÍODO",["ID","Fecha","Cliente","Estado","Total PEN","Saldo actual PEN"],[16,16,36,20,18,20],vm.map(v=>[`VEN-${String(v.id).padStart(5,"0")}`,v.fecha,v.cliente.razonSocial,v.estado,Number(v.importeTotal),Number(v.saldoPendiente)]),[2],[5,6]);
    addSheet("Cobros PEN","COBROS RECIBIDOS DEL PERÍODO",["Fecha","Medio de pago","Monto PEN"],[18,28,18],pm.map(p=>[p.fecha,p.metodoPago.replaceAll("_"," "),Number(p.monto)]),[1],[3]);
    addSheet("Gastos activos","GASTOS ACTIVOS POR FECHA DEL GASTO",["ID","Fecha del gasto","Categoría","Moneda","Original","Gasto efectivo","Neto pagado","Saldo pendiente"],[14,18,30,12,18,20,18,20],gastosReporte.filter(g=>dentro(g.fecha,inicio,fin)&&!g.anuladoEn).map(g=>{const c=calcularGastoReporte(g);return[g.id,g.fecha,g.categoriaNombreRegistrado,g.moneda,g.monto.toNumber(),c.efectivo.toNumber(),c.netoPagado.toNumber(),c.saldo.toNumber()];}),[2],[5,6,7,8]);
    const gastosPorCategoria=new Map<string,{original:number,efectivo:number,neto:number,saldo:number}>();
    for(const gasto of gastosReporte.filter(g=>dentro(g.fecha,inicio,fin)&&!g.anuladoEn)){const key=`${gasto.moneda} | ${gasto.categoriaNombreRegistrado}`;const c=calcularGastoReporte(gasto);const values=gastosPorCategoria.get(key)??{original:0,efectivo:0,neto:0,saldo:0};values.original+=gasto.monto.toNumber();values.efectivo+=c.efectivo.toNumber();values.neto+=c.netoPagado.toNumber();values.saldo+=c.saldo.toNumber();gastosPorCategoria.set(key,values);}
    addSheet("Gastos categoria","GASTOS ACTIVOS POR CATEGORÍA",["Moneda / categoría","Importe original","Gasto efectivo","Neto pagado","Saldo pendiente"],[35,22,22,22,22],[...gastosPorCategoria.entries()].sort((a,b)=>a[0].localeCompare(b[0])).map(([category,v])=>[category,v.original,v.efectivo,v.neto,v.saldo]),[],[2,3,4,5]);
    addSheet("Gastos anulados","GASTOS ANULADOS - HISTORIAL",["ID","Fecha del gasto","Fecha de anulación","Categoría","Moneda","Importe original","Motivo"],[14,18,20,30,12,20,52],gastosReporte.filter(g=>dentro(g.fecha,inicio,fin)&&g.anuladoEn).map(g=>[g.id,g.fecha,g.anuladoEn,g.categoriaNombreRegistrado,g.moneda,g.monto.toNumber(),g.motivoAnulacion??""]),[2,3],[6]);
    addSheet("Rentabilidad PEN","RENTABILIDAD ESTIMADA POR PRODUCTO",["Producto","Unidades","Ingreso asignado PEN","Costo actual estimado PEN","Margen estimado PEN","Nota"],[36,14,22,26,22,56],rentables.map(([name,data])=>[name,data.cantidad,data.ingreso,data.sinCosto?null:data.costo,data.sinCosto?null:data.ingreso-data.costo,data.sinCosto?"Falta costo de referencia":"Usa Producto.precioCompra actual; no es costo histórico ni utilidad contable."]),[],[3,4,5]);
    const topClients=mejoresClientes.map(([name,data])=>[name,data.ventas,data.total]);
    const topProducts=mejoresProductos.map(([name,data])=>[name,data.unidades,data.ventas]);
    addSheet("Mejores clientes","PRINCIPALES CLIENTES - PEN",["Cliente","Ventas","Importe PEN"],[44,16,22],topClients,[],[3]);
    addSheet("Productos vendidos","PRODUCTOS MÁS VENDIDOS",["Producto","Unidades","Líneas de venta"],[44,18,22],topProducts);
    const xlsx=await workbook.xlsx.writeBuffer();
    return new Response(new Uint8Array(xlsx),{headers:{"Content-Type":"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet","Content-Disposition":`attachment; filename="BORSUAS-reporte-${mes}.xlsx"`,"Cache-Control":"private, no-store"}});
  }
  const pdf=await PDFDocument.create();
  const regular=await pdf.embedFont(StandardFonts.Helvetica);
  const bold=await pdf.embedFont(StandardFonts.HelveticaBold);
  const logo=await cargarLogo(pdf,empresa?.logoLocal);
  const W=595.28,H=841.89,M=40,BOTTOM=64;
  const navy=rgb(0.055,0.16,0.29),green=rgb(0.04,0.48,0.34),ink=rgb(0.12,0.17,0.23),muted=rgb(0.40,0.46,0.53),pale=rgb(0.95,0.97,0.99),white=rgb(1,1,1);
  let page:PDFPage=pdf.addPage([W,H]);
  const pages:PDFPage[]=[page];
  let pos=H-140;
  const print=(value:string,x:number,y:number,font=regular,size=8,color=ink,maxWidth?:number)=>page.drawText(maxWidth?ajustarTexto(value,font,size,maxWidth):textoSeguro(value),{x,y,font,size,color});
  const printRight=(value:string,right:number,y:number,font=regular,size=8,color=ink)=>{const valueSafe=textoSeguro(value);print(valueSafe,right-font.widthOfTextAtSize(valueSafe,size),y,font,size,color);};
  const header=(target:PDFPage,continuation:boolean)=>{
    target.drawRectangle({x:0,y:H-116,width:W,height:116,color:navy});
    target.drawRectangle({x:0,y:H-120,width:W,height:4,color:green});
    const nameX=logo?M+68:M;
    if(logo){const scale=Math.min(52/logo.width,58/logo.height);const width=logo.width*scale;const height=logo.height*scale;target.drawImage(logo,{x:M,y:H-88+(58-height)/2,width,height});}
    const company=empresa?.nombreComercial||empresa?.razonSocial;
    if(company)target.drawText(ajustarTexto(company,bold,12,300-(nameX-M)),{x:nameX,y:H-39,font:bold,size:12,color:white});
    if(!continuation){
      const details=[
        empresa?.razonSocial&&empresa?.nombreComercial?`Raz\u00F3n social: ${empresa.razonSocial}`:null,
        empresa?.ruc?`RUC: ${empresa.ruc}`:null,empresa?.direccionFiscal,
        [empresa?.telefono,empresa?.correo].filter(Boolean).join(" | ")||null,
      ].filter((v):v is string=>Boolean(v));
      details.slice(0,4).forEach((v,i)=>target.drawText(ajustarTexto(v,regular,7.2,300-(nameX-M)),{x:nameX,y:H-56-i*12,font:regular,size:7.2,color:rgb(0.87,0.92,0.96)}));
    }
    const title=continuation?"REPORTES Y BI - CONTINUACI\u00D3N":"REPORTES Y BI";
    const titleWidth=bold.widthOfTextAtSize(title,continuation?9:14);
    target.drawText(title,{x:W-M-titleWidth,y:H-39,font:bold,size:continuation?9:14,color:white});
    const code=`Per\u00EDodo ${mes}`;
    target.drawText(code,{x:W-M-bold.widthOfTextAtSize(code,9),y:H-59,font:bold,size:9,color:rgb(0.87,0.94,1)});
    if(continuation){const sub="Detalle del informe";target.drawText(sub,{x:W-M-regular.widthOfTextAtSize(sub,7.5),y:H-76,font:regular,size:7.5,color:rgb(0.87,0.94,1)});}
  };
  const newPage=()=>{page=pdf.addPage([W,H]);pages.push(page);header(page,pages.length>1);pos=H-140;};
  header(page,false);
  const fechaGeneracion=new Intl.DateTimeFormat("es-PE",{dateStyle:"medium",timeStyle:"short",timeZone:"America/Lima"}).format(new Date());
  const periodo=new Intl.DateTimeFormat("es-PE",{month:"long",year:"numeric",timeZone:"UTC"}).format(inicio);
  print(`Informe gerencial - ${periodo}`,M,pos,bold,14,navy);pos-=16;
  print(`Generado: ${fechaGeneracion} (hora de Per\u00FA) | Filtro: mes ${mes}`,M,pos,regular,8,muted);pos-=23;

  const cardGap=8,cardWidth=(W-2*M-cardGap*3)/4,cardHeight=59;
  const cards:[string,string,string][]=[
    ["Ventas emitidas - PEN",dinero(ventasMes),`${vm.length} ventas`],
    ["Cobros registrados - PEN",dinero(cobrosMes),`${pm.length} pagos`],
    ["Gasto efectivo - PEN",dineroGasto("PEN",resumenMes.PEN.efectivo),`${resumenMes.PEN.cantidad} gastos activos`],
    ["Gasto efectivo - USD",dineroGasto("USD",resumenMes.USD.efectivo),`${resumenMes.USD.cantidad} gastos activos`],
    ["Cuentas por cobrar - PEN",dinero(Number(cuentasAbiertas._sum.saldoPendiente??0)),`${cuentasAbiertas._count.id} ventas con saldo`],
    ["Saldo ventas del mes - PEN",dinero(total(vm.map(v=>Number(v.saldoPendiente)))),"Saldo actual de ventas del per\u00EDodo"],
    ["Entregas confirmadas",String(despachos.filter(d=>d.estado==="ENTREGADO"&&d.entregadoEn&&d.entregadoEn>=inicio&&d.entregadoEn<fin).length),"Durante el mes"],
    ["Productos activos",String(productosActivos),"Cat\u00E1logo activo"],
  ];
  for(const [i,card] of cards.entries()){
    if(i===4){pos-=cardHeight+10;}
    const row=i<4?0:1,col=i%4,x=M+col*(cardWidth+cardGap),y=pos-row*(cardHeight+10)-cardHeight;
    page.drawRectangle({x,y,width:cardWidth,height:cardHeight,color:white,borderColor:rgb(0.84,0.88,0.92),borderWidth:0.8});
    page.drawRectangle({x,y:y+cardHeight-3,width:cardWidth,height:3,color:i%4===2||i%4===3?green:navy});
    print(card[0],x+8,y+cardHeight-17,bold,6.8,muted,cardWidth-16);
    print(card[1],x+8,y+cardHeight-34,bold,10,navy,cardWidth-16);
    print(card[2],x+8,y+7,regular,6.3,muted,cardWidth-16);
  }
  pos-=2*cardHeight+25;

  const section=(title:string,subtitle?:string)=>{
    if(pos<105)newPage();
    print(title,M,pos,bold,10,navy);pos-=14;
    if(subtitle){print(subtitle,M,pos,regular,7,muted,W-2*M);pos-=11;}
    page.drawLine({start:{x:M,y:pos+5},end:{x:W-M,y:pos+5},thickness:0.7,color:rgb(0.83,0.87,0.90)});pos-=8;
  };
  const table=(headers:string[],rows:string[][],widths:number[],repeatHeaders=true)=>{
    const drawHead=()=>{
      page.drawRectangle({x:M,y:pos-4,width:W-2*M,height:19,color:pale});
      let x=M;
      headers.forEach((header,index)=>{print(header,x+4,pos+2,bold,6.8,navy,widths[index]-8);x+=widths[index];});
      pos-=21;
    };
    const tableRows=rows.length?rows:[["Sin registros para los filtros seleccionados",...headers.slice(1).map(()=>"")]];
    drawHead();
    for(const row of tableRows){
      const wrapped=row.map((value,index)=>dividirLineas(value,regular,7,widths[index]-8));
      const height=Math.max(17,...wrapped.map(cell=>cell.length*9+6));
      if(pos-height<BOTTOM){newPage();if(repeatHeaders)drawHead();}
      let x=M;
      wrapped.forEach((cell,index)=>{cell.forEach((value,line)=>print(value,x+4,pos-10-line*9,regular,7,ink,widths[index]-8));x+=widths[index];});
      page.drawLine({start:{x:M,y:pos-height+1},end:{x:W-M,y:pos-height+1},thickness:0.35,color:rgb(0.88,0.90,0.92)});
      pos-=height;
    }
    pos-=9;
  };

  section("Comparaci\u00F3n mensual","Ventas y cobros en PEN; no se mezclan con gastos ni con saldos de otras monedas.");
  table(["Indicador","Mes actual","Mes anterior","Variaci\u00F3n"],comparativo.map(([name,current,previous])=>[name,dinero(current),dinero(previous),variacion(current,previous)]),[170,112,112,121]);

  const meses=Array.from({length:6},(_,i)=>new Date(Date.UTC(y,m-6+i,1)));
  const evolucion=meses.map(date=>{
    const yy=date.getUTCFullYear(),mm=date.getUTCMonth();
    const same=(d:Date)=>d.getUTCFullYear()===yy&&d.getUTCMonth()===mm;
    const sales=total(ventas.filter(v=>same(v.fecha)).map(v=>Number(v.importeTotal)));
    const collections=total(pagos.filter(p=>same(p.fecha)).map(p=>Number(p.monto)));
    const expenses=resumirGastos(gastosReporte.filter(g=>same(g.fecha)));
    return {label:new Intl.DateTimeFormat("es-PE",{month:"short",timeZone:"UTC"}).format(date),sales,collections,expenses};
  });
  section("Evoluci\u00F3n de ventas y cobros - PEN","Seis meses terminando en el per\u00EDodo seleccionado. Los cobros pueden corresponder a ventas de otros meses.");
  const chartHeight=91,chartBase=pos-chartHeight,maxSales=Math.max(1,...evolucion.flatMap(v=>[v.sales,v.collections]));
  page.drawLine({start:{x:M,y:chartBase},end:{x:W-M,y:chartBase},thickness:0.6,color:muted});
  const slot=(W-2*M)/6;
  evolucion.forEach((item,index)=>{
    const center=M+slot*index+slot/2,bw=11;
    const h1=item.sales/maxSales*(chartHeight-8),h2=item.collections/maxSales*(chartHeight-8);
    page.drawRectangle({x:center-bw-1,y:chartBase,width:bw,height:h1,color:navy});
    page.drawRectangle({x:center+1,y:chartBase,width:bw,height:h2,color:green});
    print(item.label,center-17,chartBase-12,regular,6.3,muted,36);
  });
  page.drawRectangle({x:M,y:chartBase+chartHeight+5,width:8,height:8,color:navy});print("Ventas",M+12,chartBase+chartHeight+5,regular,7,muted);
  page.drawRectangle({x:M+72,y:chartBase+chartHeight+5,width:8,height:8,color:green});print("Cobros",M+84,chartBase+chartHeight+5,regular,7,muted);
  pos=chartBase-28;

  section("Evoluci\u00F3n del gasto por moneda","Obligaciones originales y gasto efectivo de los seis meses consultados; monedas separadas.");
  table(["Mes / moneda","Original","Gasto efectivo","Neto pagado","Saldo pendiente"],evolucion.flatMap(item=>[...["PEN","USD"] as const].map(currency=>{
    const value=item.expenses[currency];
    return [`${item.label} / ${currency}`,dineroGasto(currency,value.original),dineroGasto(currency,value.efectivo),dineroGasto(currency,value.netoPagado),dineroGasto(currency,value.saldo)];
  })),[135,95,105,95,85]);

  const metodoMap=new Map<string,number>();
  for(const payment of pm)metodoMap.set(payment.metodoPago,(metodoMap.get(payment.metodoPago)??0)+Number(payment.monto));
  section("Cobros por medio de pago - PEN");
  table(["Medio","Monto recibido"],[...metodoMap.entries()].sort((a,b)=>b[1]-a[1]).map(([method,amount])=>[method.replaceAll("_"," "),dinero(amount)]),[325,190]);
  section("Principales clientes - PEN","Clasificados por ventas emitidas durante el per\u00EDodo.");
  table(["Cliente","Ventas","Importe PEN"],mejoresClientes.map(([name,data])=>[name,String(data.ventas),dinero(data.total)]),[325,65,125]);
  section("Productos m\u00E1s vendidos","Ordenados por unidades en ventas del per\u00EDodo.");
  table(["Producto","Unidades","L\u00EDneas de venta"],mejoresProductos.map(([name,data])=>[name,String(data.unidades),String(data.ventas)]),[325,95,95]);

  section("Gastos por fecha del gasto","Los importes reflejan pagos y reversiones acumulados actualmente. Devoluciones reales reducen gasto efectivo; correcciones reducen neto pagado. Anulados se excluyen de activos.");
  table(["Moneda / medida","Mes actual","Mes anterior"],[...(["PEN","USD"] as const).flatMap(currency=>{
    const current=resumenMes[currency],previous=resumenAnterior[currency];
    return [
      [`${currency} - Importe original`,dineroGasto(currency,current.original),dineroGasto(currency,previous.original)],
      [`${currency} - Gasto efectivo`,dineroGasto(currency,current.efectivo),dineroGasto(currency,previous.efectivo)],
      [`${currency} - Neto pagado`,dineroGasto(currency,current.netoPagado),dineroGasto(currency,previous.netoPagado)],
      [`${currency} - Saldo pendiente`,dineroGasto(currency,current.saldo),dineroGasto(currency,previous.saldo)],
      [`${currency} - Anulados hist\u00F3ricos (${current.anuladosCantidad})`,dineroGasto(currency,current.anuladosOriginal),dineroGasto(currency,previous.anuladosOriginal)],
    ];
  })],[240,137,138]);

  const categorias=new Map<string,{original:Prisma.Decimal,efectivo:Prisma.Decimal,neto:Prisma.Decimal,saldo:Prisma.Decimal}>();
  for(const gasto of gastosReporte.filter(g=>dentro(g.fecha,inicio,fin)&&!g.anuladoEn)){
    const key=`${gasto.moneda} | ${gasto.categoriaNombreRegistrado}`;
    const calc=calcularGastoReporte(gasto);
    const current=categorias.get(key)??{original:cero(),efectivo:cero(),neto:cero(),saldo:cero()};
    current.original=current.original.add(gasto.monto);current.efectivo=current.efectivo.add(calc.efectivo);current.neto=current.neto.add(calc.netoPagado);current.saldo=current.saldo.add(calc.saldo);categorias.set(key,current);
  }
  section("Gastos activos por categor\u00EDa","PEN y USD permanecen en filas identificadas por moneda.");
  table(["Moneda / categor\u00EDa","Original","Efectivo","Neto pagado","Saldo"],[...categorias.entries()].sort((a,b)=>a[0].localeCompare(b[0])).map(([name,v])=>[name,v.original.toFixed(2),v.efectivo.toFixed(2),v.neto.toFixed(2),v.saldo.toFixed(2)]),[190,81,81,81,82]);

  section("Operaci\u00F3n log\u00EDstica","Rutas programadas y entregas dentro del mes seleccionado.");
  const enRutaMes=despachos.filter(d=>d.hojaRuta&&d.hojaRuta.fecha>=inicio&&d.hojaRuta.fecha<fin);
  const entregadosMes=despachos.filter(d=>d.estado==="ENTREGADO"&&d.entregadoEn&&d.entregadoEn>=inicio&&d.entregadoEn<fin);
  table(["Indicador","Cantidad"],[["Pendientes en rutas del mes",String(enRutaMes.filter(d=>d.estado==="PENDIENTE").length)],["En ruta",String(enRutaMes.filter(d=>d.estado==="EN_RUTA").length)],["Reprogramados",String(enRutaMes.filter(d=>d.estado==="REPROGRAMADO").length)],["Entregados durante el mes",String(entregadosMes.length)]],[350,165]);

  section("Rentabilidad estimada por producto","Ingreso distribuido por l\u00EDnea menos el precioCompra de referencia actual. No representa costo hist\u00F3rico de lote ni utilidad contable.");
  table(["Producto","Unidades","Ingreso asignado PEN","Costo estimado PEN","Margen estimado PEN"],rentables.map(([name,d])=>[name,String(d.cantidad),dinero(d.ingreso),d.sinCosto?"No disponible":dinero(d.costo),d.sinCosto?"Sin c\u00E1lculo":dinero(d.ingreso-d.costo)]),[170,55,100,100,111]);

  section("Detalle de gastos activos","El importe original es la obligaci\u00F3n registrada; el gasto efectivo descuenta devoluciones reales.");
  table(["ID / fecha","Categor\u00EDa","Moneda","Original","Efectivo","Neto pagado","Saldo"],gastosReporte.filter(g=>dentro(g.fecha,inicio,fin)&&!g.anuladoEn).map(g=>{const calc=calcularGastoReporte(g);return [`#${g.id} / ${g.fecha.toLocaleDateString("es-PE",{timeZone:"America/Lima"})}`,g.categoriaNombreRegistrado,g.moneda,g.monto.toFixed(2),calc.efectivo.toFixed(2),calc.netoPagado.toFixed(2),calc.saldo.toFixed(2)];}),[86,102,47,70,70,70,70]);
  section("Historial de gastos anulados","Se conservan para consulta hist\u00F3rica y no se incluyen en totales activos.");
  table(["ID / fecha","Categor\u00EDa","Moneda","Importe original","Anulado el","Motivo"],gastosReporte.filter(g=>dentro(g.fecha,inicio,fin)&&g.anuladoEn).map(g=>[`#${g.id} / ${g.fecha.toLocaleDateString("es-PE",{timeZone:"America/Lima"})}`,g.categoriaNombreRegistrado,g.moneda,g.monto.toFixed(2),g.anuladoEn?.toLocaleDateString("es-PE",{timeZone:"America/Lima"})??"",g.motivoAnulacion??"Sin motivo"]),[84,105,45,82,80,119]);

  section("Ventas emitidas del per\u00EDodo","Importes en PEN; se excluyen ventas anuladas.");
  table(["Venta / fecha","Cliente","Estado","Total PEN","Saldo actual"],vm.map(v=>[`VEN-${String(v.id).padStart(5,"0")} / ${v.fecha.toLocaleDateString("es-PE",{timeZone:"America/Lima"})}`,v.cliente.razonSocial,v.estado.replaceAll("_"," "),dinero(Number(v.importeTotal)),dinero(Number(v.saldoPendiente))]),[120,150,91,77,77]);

  const footer=empresa?.pieDocumento?.trim()||"Reporte interno generado por Borsuas ERP.";
  pages.forEach((target,index)=>{
    target.drawLine({start:{x:M,y:51},end:{x:W-M,y:51},thickness:0.6,color:rgb(0.83,0.87,0.90)});
    const footerText=ajustarTexto(footer,regular,6.5,W-2*M-100);
    target.drawText(footerText,{x:M,y:36,font:regular,size:6.5,color:muted});
    const identification=`Reportes y BI | ${mes} | P\u00E1gina ${index+1} de ${pages.length}`;
    target.drawText(identification,{x:W-M-regular.widthOfTextAtSize(identification,6.5),y:36,font:regular,size:6.5,color:muted});
  });
  const bytes=await pdf.save();
  const buffer=new Uint8Array<ArrayBuffer>(new ArrayBuffer(bytes.length));buffer.set(bytes);
  return new Response(buffer,{headers:{"Content-Type":"application/pdf","Content-Disposition":`attachment; filename="BORSUAS-reporte-${mes}.pdf"`,"Cache-Control":"private, no-store"}});
}
