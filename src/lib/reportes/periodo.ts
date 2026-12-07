const ANIO_MINIMO = 2020;
const ANIO_MAXIMO = 2100;
const ANIO_MINIMO_CALENDARIO = 1000;
const ANIO_MAXIMO_CALENDARIO = 9999;

function esPeriodoCalendarioValido(mes: string): boolean {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(mes)) return false;
  const anio = Number(mes.slice(0, 4));
  return anio >= ANIO_MINIMO_CALENDARIO && anio <= ANIO_MAXIMO_CALENDARIO;
}

export function mesActualPeru(fecha = new Date()): string {
  const partes = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Lima",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(fecha);
  const anio = partes.find((parte) => parte.type === "year")?.value;
  const mes = partes.find((parte) => parte.type === "month")?.value;
  if (!anio || !mes) throw new Error("No se pudo determinar el mes en America/Lima.");
  return `${anio}-${mes}`;
}

export function esMesReporteValido(mes: string | null | undefined): mes is string {
  if (!mes || !/^\d{4}-(0[1-9]|1[0-2])$/.test(mes)) return false;
  const anio = Number(mes.slice(0, 4));
  return anio >= ANIO_MINIMO && anio <= ANIO_MAXIMO;
}

export function limitesMesPeru(mes: string): { inicio: Date; fin: Date } {
  if (!esPeriodoCalendarioValido(mes)) throw new Error("El período debe ser un mes calendario válido.");
  const [anio, numeroMes] = mes.split("-").map(Number);
  // America/Lima no observa horario de verano: medianoche local equivale a 05:00 UTC.
  return {
    inicio: new Date(Date.UTC(anio, numeroMes - 1, 1, 5)),
    fin: new Date(Date.UTC(anio, numeroMes, 1, 5)),
  };
}

export function desplazarMesReporte(mes: string, desplazamiento: number): string {
  if (!esPeriodoCalendarioValido(mes) || !Number.isInteger(desplazamiento)) {
    throw new Error("No se pudo calcular el período mensual solicitado.");
  }
  const [anio, numeroMes] = mes.split("-").map(Number);
  const fecha = new Date(Date.UTC(anio, numeroMes - 1 + desplazamiento, 1));
  const periodo = `${fecha.getUTCFullYear()}-${String(fecha.getUTCMonth() + 1).padStart(2, "0")}`;
  if (!esPeriodoCalendarioValido(periodo)) throw new Error("El período calculado está fuera del calendario permitido.");
  return periodo;
}
