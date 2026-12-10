import type { ReactNode } from "react";

function celdasTabla(linea: string) {
  return linea.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((celda) => celda.trim());
}

function esSeparadorTabla(linea: string) {
  return /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(linea);
}

function enLinea(texto: string): ReactNode[] {
  const partes = texto.split(/(\*\*[^*]+\*\*|__[^_]+__|\*[^*\n]+\*|_[^_\n]+_|`[^`]+`)/g).filter(Boolean);
  return partes.map((parte, indice) => {
    if ((parte.startsWith("**") && parte.endsWith("**")) || (parte.startsWith("__") && parte.endsWith("__"))) {
      return <strong key={indice} className="font-semibold text-slate-900">{parte.slice(2, -2)}</strong>;
    }
    if (parte.startsWith("*") || parte.startsWith("_")) return <em key={indice}>{parte.slice(1, -1)}</em>;
    if (parte.startsWith("`") && parte.endsWith("`")) return <code key={indice} className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[0.9em]">{parte.slice(1, -1)}</code>;
    return parte;
  });
}

function columnasTabla(fila: string[], ancho: number) {
  return Array.from({ length: ancho }, (_, indice) => fila[indice] ?? "");
}

export function MarkdownRespuesta({ contenido }: { contenido: string }) {
  const lineas = contenido.replace(/\r/g, "").split("\n");
  const bloques: ReactNode[] = [];
  let indice = 0;
  let clave = 0;

  while (indice < lineas.length) {
    const linea = lineas[indice].trim();
    if (!linea) { indice++; continue; }

    if (linea.startsWith("```") ) {
      const codigo: string[] = [];
      indice++;
      while (indice < lineas.length && !lineas[indice].trim().startsWith("```")) codigo.push(lineas[indice++]);
      if (indice < lineas.length) indice++;
      bloques.push(<pre key={clave++} className="my-3 overflow-x-auto rounded-xl bg-slate-950 p-3 text-xs text-slate-100"><code>{codigo.join("\n")}</code></pre>);
      continue;
    }

    if (linea.startsWith("|") && indice + 1 < lineas.length && esSeparadorTabla(lineas[indice + 1])) {
      const encabezados = celdasTabla(linea);
      indice += 2;
      const filas: string[][] = [];
      while (indice < lineas.length && lineas[indice].trim().startsWith("|")) filas.push(celdasTabla(lineas[indice++]));
      bloques.push(
        <div key={clave++} className="my-3 overflow-x-auto rounded-xl border border-slate-200">
          <table className="min-w-full border-collapse text-left text-sm">
            <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600"><tr>{encabezados.map((celda, col) => <th key={col} className="border-b px-3 py-2">{enLinea(celda)}</th>)}</tr></thead>
            <tbody>{filas.map((fila, row) => <tr key={row} className="odd:bg-white even:bg-slate-50/60">{columnasTabla(fila, encabezados.length).map((celda, col) => <td key={col} className="border-b border-slate-100 px-3 py-2 align-top">{enLinea(celda)}</td>)}</tr>)}</tbody>
          </table>
        </div>
      );
      continue;
    }

    const encabezado = /^(#{1,4})\s+(.+)$/.exec(linea);
    if (encabezado) {
      const nivel = encabezado[1].length;
      const clase = nivel === 1 || nivel === 2 ? "mt-4 text-base font-bold text-[#123E70]" : "mt-3 text-sm font-bold text-[#123E70]";
      bloques.push(<h3 key={clave++} className={clase}>{enLinea(encabezado[2])}</h3>);
      indice++;
      continue;
    }

    if (/^[-*+]\s+/.test(linea)) {
      const items: string[] = [];
      while (indice < lineas.length && /^\s*[-*+]\s+/.test(lineas[indice])) items.push(lineas[indice++].replace(/^\s*[-*+]\s+/, ""));
      bloques.push(<ul key={clave++} className="my-2 list-disc space-y-1 pl-5">{items.map((item, itemIndex) => <li key={itemIndex}>{enLinea(item)}</li>)}</ul>);
      continue;
    }

    if (/^\d+[.)]\s+/.test(linea)) {
      const items: string[] = [];
      while (indice < lineas.length && /^\s*\d+[.)]\s+/.test(lineas[indice])) items.push(lineas[indice++].replace(/^\s*\d+[.)]\s+/, ""));
      bloques.push(<ol key={clave++} className="my-2 list-decimal space-y-1 pl-5">{items.map((item, itemIndex) => <li key={itemIndex}>{enLinea(item)}</li>)}</ol>);
      continue;
    }

    if (linea.startsWith("> ")) {
      bloques.push(<blockquote key={clave++} className="my-2 border-l-2 border-emerald-500 pl-3 text-slate-600">{enLinea(linea.slice(2))}</blockquote>);
      indice++;
      continue;
    }

    const parrafo = [linea];
    indice++;
    while (indice < lineas.length && lineas[indice].trim() && !/^(#{1,4}\s|[-*+]\s|\d+[.)]\s|> |```|\|)/.test(lineas[indice].trim())) parrafo.push(lineas[indice++].trim());
    bloques.push(<p key={clave++} className="my-2 leading-6">{parrafo.map((parte, i) => <span key={i}>{i > 0 && " "}{enLinea(parte)}</span>)}</p>);
  }

  return <div className="break-words text-sm text-slate-700">{bloques}</div>;
}
