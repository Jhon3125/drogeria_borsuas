import { existsSync, realpathSync } from "node:fs";
import { extname, isAbsolute, relative, resolve, sep } from "node:path";
import { NextRequest } from "next/server";
import ExcelJS from "exceljs";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { Prisma } from "@/generated/prisma/client";
import type { MetodoPago } from "@/generated/prisma/enums";
import { prisma } from "@/lib/prisma";
import { exigirRol } from "@/lib/guard";
import { calcularGasto } from "@/lib/gastos/calculos";
import { obtenerConfiguracionEmpresa } from "@/lib/configuracion/empresa";
import { desplazarMesReporte, esMesReporteValido, limitesMesPeru } from "@/lib/reportes/periodo";
import { cargarLogotipoPdf, dibujarEncabezadoPdf, INICIO_CONTENIDO_PDF } from "@/lib/documentos/encabezado-pdf";
import { exportarReporteIndividual } from "@/lib/reportes/exportacion-individual";

export const dynamic = "force-dynamic";
const dinero = (n: number, moneda: "PEN" | "USD" = "PEN") => `${moneda} ${n.toFixed(2)}`;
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
const fechaISOPeru = (fecha: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima", year: "numeric", month: "2-digit", day: "2-digit" }).format(fecha);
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
export async function GET(req: NextRequest) {
  await exigirRol(["SUPER_ADMIN", "ADMIN"]);
  const mes = req.nextUrl.searchParams.get("mes") ?? "";
  const formato = req.nextUrl.searchParams.get("formato");
  if (!esMesReporteValido(mes) || !["csv", "xlsx", "pdf"].includes(formato ?? "")) {
    return new Response("Parámetros inválidos", {status: 400});
  }
  if (formato === "xlsx" || formato === "pdf") {
    const archivo = await exportarReporteIndividual("resumen", mes, formato, new URLSearchParams());
    return new Response(archivo.bytes, { headers: {
      "Content-Type": archivo.contentType,
      "Content-Disposition": `attachment; filename="BORSUAS-general-${mes}.${formato}"`,
      "Cache-Control": "private, no-store",
    } });
  }
  const { inicio, fin } = limitesMesPeru(mes);
  const mesAnterior = desplazarMesReporte(mes, -1);
  const inicioAnterior = limitesMesPeru(mesAnterior).inicio;
  const inicioEvolucion = limitesMesPeru(desplazarMesReporte(mes, -5)).inicio;
  const periodosEvolucion = Array.from({ length: 6 }, (_, indice) => {
    const rango = limitesMesPeru(desplazarMesReporte(mes, indice - 5));
    return { ...rango, label: new Intl.DateTimeFormat("es-PE", { month: "short", timeZone: "America/Lima" }).format(rango.inicio) };
  });
  const [ventas,pagos,gastos,despachos,cuentasAbiertas,productosActivos] = await Promise.all([
    prisma.venta.findMany({where:{fecha:{gte:inicioEvolucion,lt:fin},estado:{not:"ANULADA"}},orderBy:{fecha:"asc"},select:{id:true,fecha:true,estado:true,moneda:true,importeTotal:true,saldoPendiente:true,cliente:{select:{id:true,razonSocial:true,documento:true}},detalles:{select:{cantidad:true,precioUnitario:true,descuento:true,producto:{select:{id:true,codigo:true,nombre:true,precioCompra:true}}}}}}),
    prisma.pago.findMany({where:{fecha:{gte:inicioEvolucion,lt:fin},venta:{estado:{not:"ANULADA"}}},select:{monto:true,fecha:true,metodoPago:true,venta:{select:{moneda:true}}}}),
    prisma.gasto.findMany({where:{fecha:{gte:inicioEvolucion,lt:fin}},select:{id:true,monto:true,moneda:true,fecha:true,categoriaNombreRegistrado:true,anuladoEn:true,motivoAnulacion:true,fechaVencimiento:true,flujoCajaLegacy:true,medioPagoLegacy:true,pagos:{select:{monto:true,reversiones:{select:{tipo:true,monto:true}}}}}}),
    prisma.despacho.findMany({where:{OR:[{hojaRuta:{fecha:{gte:inicio,lt:fin}}},{entregadoEn:{gte:inicio,lt:fin}}]},select:{id:true,estado:true,entregadoEn:true,hojaRuta:{select:{fecha:true}}}}),
    prisma.venta.aggregate({where:{moneda:"PEN",estado:{not:"ANULADA"},saldoPendiente:{gt:0}},_sum:{saldoPendiente:true},_count:{id:true}}),
    prisma.producto.count({where:{estado:true}}),
  ]);
  const dentro=(d:Date,a:Date=inicio,b:Date=fin)=>d>=a&&d<b;
  const vm=ventas.filter(v=>dentro(v.fecha,inicio,fin));
  const va=ventas.filter(v=>dentro(v.fecha,inicioAnterior,inicio));
  const pm=pagos.filter(p=>dentro(p.fecha,inicio,fin));
  const pa=pagos.filter(p=>dentro(p.fecha,inicioAnterior,inicio));
  const gastosReporte = gastos as GastoReporte[];
  const gm=gastosReporte.filter(g=>dentro(g.fecha,inicio,fin));
  const ga=gastosReporte.filter(g=>dentro(g.fecha,inicioAnterior,inicio));
  const resumenMes = resumirGastos(gm);
  const resumenAnterior = resumirGastos(ga);
  const ventasMes={PEN:total(vm.filter(v=>v.moneda==="PEN").map(v=>Number(v.importeTotal))),USD:total(vm.filter(v=>v.moneda==="USD").map(v=>Number(v.importeTotal)))};
  const cobrosMes={PEN:total(pm.filter(p=>p.venta.moneda==="PEN").map(p=>Number(p.monto))),USD:total(pm.filter(p=>p.venta.moneda==="USD").map(p=>Number(p.monto)))};
  const comparativo=( ["PEN","USD"] as const).flatMap(moneda=>[
    { nombre:`Ventas emitidas · ${moneda}`,moneda,actual:ventasMes[moneda],anterior:total(va.filter(v=>v.moneda===moneda).map(v=>Number(v.importeTotal))) },
    { nombre:`Cobros · ${moneda}`,moneda,actual:cobrosMes[moneda],anterior:total(pa.filter(p=>p.venta.moneda===moneda).map(p=>Number(p.monto))) },
  ]);
  const productos = new Map<number,{id:number,codigo:string,nombre:string,cantidad:number,ingreso:number,costo:number,sinCosto:boolean}>();
  for (const v of vm.filter(venta=>venta.moneda==="PEN")) {
    const pesos=v.detalles.map(d=>Math.max(0,d.cantidad*Number(d.precioUnitario)-Number(d.descuento)));
    const pesoTotal=total(pesos);
    v.detalles.forEach((d,i)=>{
      const dato=productos.get(d.producto.id)??{id:d.producto.id,codigo:d.producto.codigo,nombre:d.producto.nombre,cantidad:0,ingreso:0,costo:0,sinCosto:false};
      dato.cantidad+=d.cantidad;
      dato.ingreso+=pesoTotal>0?Number(v.importeTotal)*pesos[i]/pesoTotal:0;
      const costo=Number(d.producto.precioCompra);
      if(costo<=0)dato.sinCosto=true; else dato.costo+=costo*d.cantidad;
      productos.set(d.producto.id,dato);
    });
  }
  const rentables=[...productos.values()].sort((a,b)=>b.ingreso-a.ingreso);
  const clientesDelMes=new Map<number,{id:number,nombre:string,documento:string|null,ventasPEN:number,ventasUSD:number,PEN:number,USD:number}>();
  const productosDelMes=new Map<number,{id:number,codigo:string,nombre:string,unidades:number,ventas:number}>();
  for(const venta of vm){
    const cliente=clientesDelMes.get(venta.cliente.id)??{id:venta.cliente.id,nombre:venta.cliente.razonSocial,documento:venta.cliente.documento,ventasPEN:0,ventasUSD:0,PEN:0,USD:0};cliente[venta.moneda]+=Number(venta.importeTotal);if(venta.moneda==="PEN")cliente.ventasPEN++;else cliente.ventasUSD++;clientesDelMes.set(venta.cliente.id,cliente);
    for(const detalle of venta.detalles){const producto=productosDelMes.get(detalle.producto.id)??{id:detalle.producto.id,codigo:detalle.producto.codigo,nombre:detalle.producto.nombre,unidades:0,ventas:0};producto.unidades+=detalle.cantidad;producto.ventas++;productosDelMes.set(detalle.producto.id,producto);}
  }
  const mejoresClientes={PEN:[...clientesDelMes.values()].filter(cliente=>cliente.PEN>0).sort((a,b)=>b.PEN-a.PEN).slice(0,5),USD:[...clientesDelMes.values()].filter(cliente=>cliente.USD>0).sort((a,b)=>b.USD-a.USD).slice(0,5)};
  const mejoresProductos=[...productosDelMes.values()].sort((a,b)=>b.unidades-a.unidades||a.id-b.id).slice(0,5);
  const evolucion=periodosEvolucion.map(periodo=>{
    const sales=ventas.filter(v=>dentro(v.fecha,periodo.inicio,periodo.fin));
    const collections=pagos.filter(p=>dentro(p.fecha,periodo.inicio,periodo.fin));
    const expense=resumirGastos(gastosReporte.filter(g=>dentro(g.fecha,periodo.inicio,periodo.fin)));
    return {label:periodo.label,inicio:periodo.inicio,ventas:{PEN:total(sales.filter(v=>v.moneda==="PEN").map(v=>Number(v.importeTotal))),USD:total(sales.filter(v=>v.moneda==="USD").map(v=>Number(v.importeTotal)))},cobros:{PEN:total(collections.filter(p=>p.venta.moneda==="PEN").map(p=>Number(p.monto))),USD:total(collections.filter(p=>p.venta.moneda==="USD").map(p=>Number(p.monto)))},gastos:expense};
  });
  const variacion=(a:number,b:number)=>b>0?`${((a-b)/b*100).toFixed(1)}%`:"Sin base";
  const empresa=await obtenerConfiguracionEmpresa();
  if (formato==="csv") {
    const rows:unknown[][]=[
      ["BORSUAS ERP - REPORTE OPERATIVO",mes],
      ["Razón social",empresa?.razonSocial??""],
      ["Nombre comercial",empresa?.nombreComercial??""],
      ["RUC",empresa?.ruc??""],
      ["Dirección fiscal",empresa?.direccionFiscal??""],
      ["Teléfono",empresa?.telefono??""],
      ["Correo",empresa?.correo??""],
      ["Monedas de ventas y cobros","PEN y USD, informadas por separado"],
      [],["VENTAS Y COBROS DEL PERÍODO","Moneda","Importe","Operaciones"],
      ...(["PEN","USD"] as const).flatMap(moneda=>[
        ["Ventas emitidas",moneda,ventasMes[moneda],vm.filter(v=>v.moneda===moneda).length],
        ["Cobros registrados",moneda,cobrosMes[moneda],pm.filter(p=>p.venta.moneda===moneda).length],
      ]),
      ["Advertencia", "Margen estimado usando precioCompra actual; no es utilidad contable ni costo historico"],
      [],["COMPARATIVO","Mes actual","Mes anterior","Variacion"],
      ...comparativo.map(item=>[item.nombre,item.actual.toFixed(2),item.anterior.toFixed(2),variacion(item.actual,item.anterior)]),
      [],["EVOLUCIÓN VENTAS Y COBROS","Moneda","Ventas emitidas","Cobros efectivos"],
      ...evolucion.flatMap(item=>(["PEN","USD"] as const).map(moneda=>[item.label,moneda,item.ventas[moneda],item.cobros[moneda]])),
      [],["CLIENTES DESTACADOS","Moneda","Puesto","ID","Cliente","Documento","N.º ventas","Importe"],
      ...(["PEN","USD"] as const).flatMap(moneda=>mejoresClientes[moneda].map((cliente,index)=>[moneda,index+1,cliente.id,cliente.nombre,cliente.documento??"",cliente[moneda==="PEN"?"ventasPEN":"ventasUSD"],cliente[moneda]])),
      [],["PRODUCTOS MÁS VENDIDOS","Puesto","ID","Código","Producto","Unidades","Líneas de venta"],
      ...mejoresProductos.map((producto,index)=>[index+1,producto.id,producto.codigo,producto.nombre,producto.unidades,producto.ventas]),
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
      ...rentables.map(d=>[d.nombre,d.cantidad,d.ingreso.toFixed(2),d.sinCosto?"No disponible":d.costo.toFixed(2),d.sinCosto?"Sin calculo":(d.ingreso-d.costo).toFixed(2)]),
      [],["VENTA","Fecha America/Lima","Cliente","Estado","Moneda","Importe","Saldo actual"],
      ...vm.map(v=>[`VEN-${String(v.id).padStart(5,"0")}`,fechaISOPeru(v.fecha),v.cliente.razonSocial,v.estado,v.moneda,Number(v.importeTotal).toFixed(2),Number(v.saldoPendiente).toFixed(2)]),
    ];
    const contenido="\uFEFF"+rows.map(r=>r.map(campo).join(";")).join("\r\n");
    return new Response(contenido,{headers:{"Content-Type":"text/csv; charset=utf-8","Content-Disposition":`attachment; filename="BORSUAS-reporte-${mes}.csv"`,"Cache-Control":"private, no-store"}});
  }
  if(formato==="xlsx"){
    const workbook=new ExcelJS.Workbook();
    workbook.creator=empresa?.nombreComercial||empresa?.razonSocial||"Borsuas ERP";
    workbook.created=new Date();
    workbook.modified=new Date();
    workbook.company=empresa?.razonSocial||"";
    const companyLine=[empresa?.razonSocial,empresa?.nombreComercial,empresa?.ruc?`RUC ${empresa.ruc}`:null,empresa?.direccionFiscal,empresa?.telefono,empresa?.correo].filter(Boolean).join(" | ");
    const generated=new Date();
    const periodLabel=new Intl.DateTimeFormat("es-PE",{month:"long",year:"numeric",timeZone:"America/Lima"}).format(inicio);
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
      ["Ventas emitidas - PEN",ventasMes.PEN,"Importe facturado del período; excluye anuladas."],
      ["Ventas emitidas - USD",ventasMes.USD,"Importe facturado del período; moneda separada, excluye anuladas."],
      ["Cobros registrados - PEN",cobrosMes.PEN,"Pagos recibidos en el período, incluso para ventas de meses previos."],
      ["Cobros registrados - USD",cobrosMes.USD,"Pagos recibidos en el período, incluso para ventas de meses previos."],
      ["Cuentas por cobrar - PEN",Number(cuentasAbiertas._sum.saldoPendiente??0),`${cuentasAbiertas._count.id} ventas con saldo; cartera abierta actual.`],
      ["Gasto efectivo - PEN",resumenMes.PEN.efectivo.toNumber(),"Importe original menos devoluciones reales; gastos activos por fecha del gasto."],
      ["Gasto efectivo - USD",resumenMes.USD.efectivo.toNumber(),"Importe original menos devoluciones reales; separado de PEN."],
      ["Neto pagado - PEN",resumenMes.PEN.netoPagado.toNumber(),"Pagos menos devoluciones reales y correcciones de error."],
      ["Saldo pendiente de gastos - PEN",resumenMes.PEN.saldo.toNumber(),"Gasto efectivo menos neto pagado."],
      ["Neto pagado - USD",resumenMes.USD.netoPagado.toNumber(),"Pagos menos devoluciones reales y correcciones de error."],
      ["Saldo pendiente de gastos - USD",resumenMes.USD.saldo.toNumber(),"Gasto efectivo menos neto pagado."],
      ["Saldo de ventas emitidas - PEN",total(vm.filter(v=>v.moneda==="PEN").map(v=>Number(v.saldoPendiente))),"Saldo actual de las ventas PEN emitidas durante el per\u00EDodo."],
      ["Entregas confirmadas",despachos.filter(d=>d.estado==="ENTREGADO"&&d.entregadoEn&&d.entregadoEn>=inicio&&d.entregadoEn<fin).length,"Entregadas dentro del período."],
      ["Productos activos",productosActivos,"Cat\u00E1logo activo al momento de generar el reporte."],
    ];
    const summarySheet=addSheet("Resumen ejecutivo","RESUMEN EJECUTIVO",["Indicador","Valor","Interpretaci\u00F3n"],[38,20,76],resumenRows);
    resumenRows.forEach((_,index)=>{const cell=summarySheet.getCell(index+7,2);if(index<12)cell.numFmt="#,##0.00;[Red]-#,##0.00";cell.font={name:"Aptos",size:10,bold:true,color:{argb:"FF123E70"}};cell.fill={type:"pattern",pattern:"solid",fgColor:{argb:"FFEAF5F0"}};});
    const logoPath=empresa?.logoLocal?archivoPublico(empresa.logoLocal):null;
    if(logoPath&&[".png",".jpg",".jpeg"].includes(logoPath.extension)){
      const imageId=workbook.addImage({filename:logoPath.path,extension:logoPath.extension===".png"?"png":"jpeg"});
      summarySheet.addImage(imageId,{tl:{col:0,row:0},ext:{width:68,height:42}});
    }
    const evolucionRows=evolucion.map(item=>[item.inicio,item.ventas.PEN,item.ventas.USD,item.cobros.PEN,item.cobros.USD,item.gastos.PEN.original.toNumber(),item.gastos.PEN.efectivo.toNumber(),item.gastos.USD.original.toNumber(),item.gastos.USD.efectivo.toNumber()]);
    addSheet("Evolucion","EVOLUCIÓN MENSUAL",["Mes","Ventas PEN","Ventas USD","Cobros PEN","Cobros USD","Obligación original PEN","Gasto efectivo PEN","Obligación original USD","Gasto efectivo USD"],[18,18,18,18,18,25,22,25,22],evolucionRows,[1],[2,3,4,5,6,7,8,9]);
    addSheet("Ventas","VENTAS EMITIDAS DEL PERÍODO",["ID","Fecha","Cliente","Estado","Moneda","Total","Saldo actual"],[16,16,36,20,12,18,20],vm.map(v=>[`VEN-${String(v.id).padStart(5,"0")}`,v.fecha,v.cliente.razonSocial,v.estado,v.moneda,Number(v.importeTotal),Number(v.saldoPendiente)]),[2],[6,7]);
    addSheet("Cobros","COBROS RECIBIDOS DEL PERÍODO",["Fecha efectiva","Medio de pago","Moneda","Monto"],[18,28,12,18],pm.map(p=>[p.fecha,p.metodoPago.replaceAll("_"," "),p.venta.moneda,Number(p.monto)]),[1],[4]);
    addSheet("Gastos activos","GASTOS ACTIVOS POR FECHA DEL GASTO",["ID","Fecha del gasto","Categoría","Moneda","Original","Gasto efectivo","Neto pagado","Saldo pendiente"],[14,18,30,12,18,20,18,20],gastosReporte.filter(g=>dentro(g.fecha,inicio,fin)&&!g.anuladoEn).map(g=>{const c=calcularGastoReporte(g);return[g.id,g.fecha,g.categoriaNombreRegistrado,g.moneda,g.monto.toNumber(),c.efectivo.toNumber(),c.netoPagado.toNumber(),c.saldo.toNumber()];}),[2],[5,6,7,8]);
    const gastosPorCategoria=new Map<string,{original:number,efectivo:number,neto:number,saldo:number}>();
    for(const gasto of gastosReporte.filter(g=>dentro(g.fecha,inicio,fin)&&!g.anuladoEn)){const key=`${gasto.moneda} | ${gasto.categoriaNombreRegistrado}`;const c=calcularGastoReporte(gasto);const values=gastosPorCategoria.get(key)??{original:0,efectivo:0,neto:0,saldo:0};values.original+=gasto.monto.toNumber();values.efectivo+=c.efectivo.toNumber();values.neto+=c.netoPagado.toNumber();values.saldo+=c.saldo.toNumber();gastosPorCategoria.set(key,values);}
    addSheet("Gastos categoria","GASTOS ACTIVOS POR CATEGORÍA",["Moneda / categoría","Importe original","Gasto efectivo","Neto pagado","Saldo pendiente"],[35,22,22,22,22],[...gastosPorCategoria.entries()].sort((a,b)=>a[0].localeCompare(b[0])).map(([category,v])=>[category,v.original,v.efectivo,v.neto,v.saldo]),[],[2,3,4,5]);
    addSheet("Gastos anulados","GASTOS ANULADOS - HISTORIAL",["ID","Fecha del gasto","Fecha de anulación","Categoría","Moneda","Importe original","Motivo"],[14,18,20,30,12,20,52],gastosReporte.filter(g=>dentro(g.fecha,inicio,fin)&&g.anuladoEn).map(g=>[g.id,g.fecha,g.anuladoEn,g.categoriaNombreRegistrado,g.moneda,g.monto.toNumber(),g.motivoAnulacion??""]),[2,3],[6]);
    addSheet("Rentabilidad PEN","RENTABILIDAD ESTIMADA POR PRODUCTO",["Producto","Código","Unidades","Ingreso asignado PEN","Costo actual estimado PEN","Margen estimado PEN","Nota"],[36,18,14,22,26,22,56],rentables.map(data=>[data.nombre,data.codigo,data.cantidad,data.ingreso,data.sinCosto?null:data.costo,data.sinCosto?null:data.ingreso-data.costo,data.sinCosto?"Falta costo de referencia":"Usa Producto.precioCompra actual; no es costo histórico ni utilidad contable."]),[],[4,5,6]);
    for(const moneda of ["PEN","USD"] as const){
      const clientesRows=mejoresClientes[moneda].map(cliente=>[cliente.id,cliente.nombre,cliente.documento??"",cliente[moneda==="PEN"?"ventasPEN":"ventasUSD"],cliente[moneda]]);
      addSheet(`Clientes ${moneda}`,`CLIENTES DESTACADOS - ${moneda}`,["ID cliente","Nombre o razón social","Documento","N.º ventas","Importe"],[16,44,20,14,22],clientesRows,[],[5]);
    }
    const topProducts=mejoresProductos.map(producto=>[producto.id,producto.codigo,producto.nombre,producto.unidades,producto.ventas]);
    addSheet("Productos vendidos","PRODUCTOS MÁS VENDIDOS",["ID producto","Código","Producto","Unidades","Líneas de venta"],[16,18,44,18,22],topProducts);
    const xlsx=await workbook.xlsx.writeBuffer();
    return new Response(new Uint8Array(xlsx),{headers:{"Content-Type":"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet","Content-Disposition":`attachment; filename="BORSUAS-reporte-${mes}.xlsx"`,"Cache-Control":"private, no-store"}});
  }
  const pdf=await PDFDocument.create();
  const logotipo=await cargarLogotipoPdf(pdf);
  const regular=await pdf.embedFont(StandardFonts.Helvetica);
  const bold=await pdf.embedFont(StandardFonts.HelveticaBold);
  const W=595.28,H=841.89,M=40,BOTTOM=64;
  const navy=rgb(0.055,0.16,0.29),green=rgb(0.04,0.48,0.34),ink=rgb(0.12,0.17,0.23),muted=rgb(0.40,0.46,0.53),pale=rgb(0.95,0.97,0.99),white=rgb(1,1,1);
  let page:PDFPage=pdf.addPage([W,H]);
  const pages:PDFPage[]=[page];
  let pos=H-INICIO_CONTENIDO_PDF;
  const print=(value:string,x:number,y:number,font=regular,size=8,color=ink,maxWidth?:number)=>page.drawText(maxWidth?ajustarTexto(value,font,size,maxWidth):textoSeguro(value),{x,y,font,size,color});
  const printRight=(value:string,right:number,y:number,font=regular,size=8,color=ink)=>{const valueSafe=textoSeguro(value);print(valueSafe,right-font.widthOfTextAtSize(valueSafe,size),y,font,size,color);};
  const header=(target:PDFPage,continuation:boolean)=>{
    dibujarEncabezadoPdf({
      pagina: target, logotipo, ancho: W, alto: H, margen: M, regular, negrita: bold, empresa,
      titulo: continuation ? "REPORTES Y BI - CONTINUACION" : "REPORTES Y BI",
      periodo: `Periodo ${mes}`,
      detalle: continuation ? "Detalle del informe" : undefined,
    });
  };
  const newPage=()=>{page=pdf.addPage([W,H]);pages.push(page);header(page,pages.length>1);pos=H-INICIO_CONTENIDO_PDF;};
  header(page,false);
  const fechaGeneracion=new Intl.DateTimeFormat("es-PE",{dateStyle:"medium",timeStyle:"short",timeZone:"America/Lima"}).format(new Date());
  const periodo=new Intl.DateTimeFormat("es-PE",{month:"long",year:"numeric",timeZone:"America/Lima"}).format(inicio);
  print(`Informe gerencial - ${periodo}`,M,pos,bold,14,navy);pos-=16;
  print(`Generado: ${fechaGeneracion} (hora de Per\u00FA) | Filtro: mes ${mes}`,M,pos,regular,8,muted);pos-=23;

  const cardGap=8,cardWidth=(W-2*M-cardGap*3)/4,cardHeight=59;
  const cards:[string,string,string][]=[
    ["Ventas emitidas - PEN",dinero(ventasMes.PEN,"PEN"),`${vm.filter(v=>v.moneda==="PEN").length} ventas`],
    ["Ventas emitidas - USD",dinero(ventasMes.USD,"USD"),`${vm.filter(v=>v.moneda==="USD").length} ventas`],
    ["Cobros registrados - PEN",dinero(cobrosMes.PEN,"PEN"),`${pm.filter(p=>p.venta.moneda==="PEN").length} pagos`],
    ["Cobros registrados - USD",dinero(cobrosMes.USD,"USD"),`${pm.filter(p=>p.venta.moneda==="USD").length} pagos`],
    ["Gasto efectivo - PEN",dineroGasto("PEN",resumenMes.PEN.efectivo),`${resumenMes.PEN.cantidad} gastos activos`],
    ["Gasto efectivo - USD",dineroGasto("USD",resumenMes.USD.efectivo),`${resumenMes.USD.cantidad} gastos activos`],
    ["Cuentas por cobrar - PEN",dinero(Number(cuentasAbiertas._sum.saldoPendiente??0)),`${cuentasAbiertas._count.id} ventas con saldo`],
    ["Saldo ventas del mes - PEN",dinero(total(vm.filter(v=>v.moneda==="PEN").map(v=>Number(v.saldoPendiente))),"PEN"),"Saldo actual de ventas PEN del período"],
    ["Entregas confirmadas",String(despachos.filter(d=>d.estado==="ENTREGADO"&&d.entregadoEn&&d.entregadoEn>=inicio&&d.entregadoEn<fin).length),"Durante el mes"],
    ["Productos activos",String(productosActivos),"Cat\u00E1logo activo"],
  ];
  const filasTarjetas=Math.ceil(cards.length/4);
  for(const [i,card] of cards.entries()){
    const row=Math.floor(i/4),col=i%4,x=M+col*(cardWidth+cardGap),y=pos-row*(cardHeight+10)-cardHeight;
    page.drawRectangle({x,y,width:cardWidth,height:cardHeight,color:white,borderColor:rgb(0.84,0.88,0.92),borderWidth:0.8});
    page.drawRectangle({x,y:y+cardHeight-3,width:cardWidth,height:3,color:i%4===2||i%4===3?green:navy});
    print(card[0],x+8,y+cardHeight-17,bold,6.8,muted,cardWidth-16);
    print(card[1],x+8,y+cardHeight-34,bold,10,navy,cardWidth-16);
    print(card[2],x+8,y+7,regular,6.3,muted,cardWidth-16);
  }
  pos-=filasTarjetas*(cardHeight+10)+15;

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

  section("Comparaci\u00F3n mensual","Ventas emitidas y cobros efectivos separados por moneda.");
  table(["Indicador","Mes actual","Mes anterior","Variaci\u00F3n"],comparativo.map(item=>[item.nombre,dinero(item.actual,item.moneda),dinero(item.anterior,item.moneda),variacion(item.actual,item.anterior)]),[170,112,112,121]);

  section("Evoluci\u00F3n de ventas y cobros","Seis meses hasta el per\u00EDodo seleccionado. Ventas por fecha de emisi\u00F3n; cobros por fecha efectiva de pago.");
  const chartHeight=62,chartGap=18,chartWidth=(W-2*M-chartGap)/2;
  for(const [index,moneda] of (["PEN","USD"] as const).entries()){
    const x=M+index*(chartWidth+chartGap),base=pos-chartHeight-19;
    print(`Importes ${moneda}`,x,base+chartHeight+8,bold,7.5,navy,chartWidth);
    const max=Math.max(1,...evolucion.flatMap(item=>[item.ventas[moneda],item.cobros[moneda]]));
    page.drawLine({start:{x,y:base},end:{x:x+chartWidth,y:base},thickness:0.5,color:muted});
    const slot=chartWidth/6;
    evolucion.forEach((item,i)=>{
      const center=x+slot*i+slot/2,bw=Math.min(8,slot/3);
      page.drawRectangle({x:center-bw-1,y:base,width:bw,height:item.ventas[moneda]/max*(chartHeight-7),color:navy});
      page.drawRectangle({x:center+1,y:base,width:bw,height:item.cobros[moneda]/max*(chartHeight-7),color:green});
      print(item.label,center-slot/2,base-11,regular,5.8,muted,slot);
    });
  }
  const chartBase=pos-chartHeight-19;
  page.drawRectangle({x:M,y:chartBase-18,width:7,height:7,color:navy});print("Ventas emitidas",M+10,chartBase-18,regular,6.5,muted);
  page.drawRectangle({x:M+88,y:chartBase-18,width:7,height:7,color:green});print("Cobros efectivos",M+98,chartBase-18,regular,6.5,muted);
  pos=chartBase-31;

  section("Evoluci\u00F3n del gasto por moneda","Obligaciones originales y gasto efectivo de los seis meses consultados; monedas separadas.");
  table(["Mes / moneda","Original","Gasto efectivo","Neto pagado","Saldo pendiente"],evolucion.flatMap(item=>[...["PEN","USD"] as const].map(currency=>{
    const value=item.gastos[currency];
    return [`${item.label} / ${currency}`,dineroGasto(currency,value.original),dineroGasto(currency,value.efectivo),dineroGasto(currency,value.netoPagado),dineroGasto(currency,value.saldo)];
  })),[135,95,105,95,85]);

  section("Cobros por medio de pago","Montos agrupados por medio y moneda; corresponden a pagos registrados en el per\u00EDodo.");
  table(["Moneda","Medio","Monto recibido"],[...(["PEN","USD"] as const).flatMap(moneda=>{
    const metodoMap=new Map<string,number>();
    for(const payment of pm.filter(payment=>payment.venta.moneda===moneda))metodoMap.set(payment.metodoPago,(metodoMap.get(payment.metodoPago)??0)+Number(payment.monto));
    return [...metodoMap.entries()].sort((a,b)=>b[1]-a[1]).map(([method,amount])=>[moneda,method.replaceAll("_"," "),dinero(amount,moneda)]);
  })],[55,270,190]);
  section("Principales clientes","Clasificados por ventas emitidas; PEN y USD tienen rankings independientes.");
  table(["Moneda","ID","Cliente","Ventas","Importe"],[...(["PEN","USD"] as const).flatMap(moneda=>mejoresClientes[moneda].map(cliente=>[moneda,String(cliente.id),cliente.nombre,String(cliente[moneda==="PEN"?"ventasPEN":"ventasUSD"]),dinero(cliente[moneda],moneda)]))],[48,42,245,55,125]);
  section("Productos m\u00E1s vendidos","Ordenados por unidades en ventas del per\u00EDodo.");
  table(["ID","C\u00F3digo","Producto","Unidades","L\u00EDneas de venta"],mejoresProductos.map(producto=>[String(producto.id),producto.codigo??"",producto.nombre,String(producto.unidades),String(producto.ventas)]),[45,70,235,75,90]);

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
  table(["Producto","Unidades","Ingreso asignado PEN","Costo estimado PEN","Margen estimado PEN"],rentables.map(d=>[`${d.nombre} (${d.codigo??d.id})`,String(d.cantidad),dinero(d.ingreso,"PEN"),d.sinCosto?"No disponible":dinero(d.costo,"PEN"),d.sinCosto?"Sin c\u00E1lculo":dinero(d.ingreso-d.costo,"PEN")]),[170,55,100,100,111]);

  section("Detalle de gastos activos","El importe original es la obligaci\u00F3n registrada; el gasto efectivo descuenta devoluciones reales.");
  table(["ID / fecha","Categor\u00EDa","Moneda","Original","Efectivo","Neto pagado","Saldo"],gastosReporte.filter(g=>dentro(g.fecha,inicio,fin)&&!g.anuladoEn).map(g=>{const calc=calcularGastoReporte(g);return [`#${g.id} / ${g.fecha.toLocaleDateString("es-PE",{timeZone:"America/Lima"})}`,g.categoriaNombreRegistrado,g.moneda,g.monto.toFixed(2),calc.efectivo.toFixed(2),calc.netoPagado.toFixed(2),calc.saldo.toFixed(2)];}),[86,102,47,70,70,70,70]);
  section("Historial de gastos anulados","Se conservan para consulta hist\u00F3rica y no se incluyen en totales activos.");
  table(["ID / fecha","Categor\u00EDa","Moneda","Importe original","Anulado el","Motivo"],gastosReporte.filter(g=>dentro(g.fecha,inicio,fin)&&g.anuladoEn).map(g=>[`#${g.id} / ${g.fecha.toLocaleDateString("es-PE",{timeZone:"America/Lima"})}`,g.categoriaNombreRegistrado,g.moneda,g.monto.toFixed(2),g.anuladoEn?.toLocaleDateString("es-PE",{timeZone:"America/Lima"})??"",g.motivoAnulacion??"Sin motivo"]),[84,105,45,82,80,119]);

  section("Ventas emitidas del per\u00EDodo","Se excluyen ventas anuladas. Los saldos representan la situaci\u00F3n actual de cada venta.");
  table(["Venta / fecha","Cliente","Estado","Moneda","Total","Saldo actual"],vm.map(v=>[`VEN-${String(v.id).padStart(5,"0")} / ${fechaISOPeru(v.fecha)}`,v.cliente.razonSocial,v.estado.replaceAll("_"," "),v.moneda,dinero(Number(v.importeTotal),v.moneda),dinero(Number(v.saldoPendiente),v.moneda)]),[102,130,85,48,75,75]);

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
