import type { ReactNode } from "react";
import { obtenerConfiguracionEmpresa } from "@/lib/configuracion/empresa";

type AsignacionLoteDocumento = { cantidad: number; lote: { numeroLote: string } };
type DespachoDocumento = {
  id: number;
  ventaId: number;
  hojaRutaId: number | null;
  receptor: string | null;
  entregadoEn: Date | null;
  observacion: string | null;
  hojaRuta: {
    conductor: { nombre: string };
    vehiculo: { placa: string; modelo: string };
  } | null;
  venta: {
    cliente: { razonSocial: string; direccion: string | null };
    detalles: {
      id: number;
      cantidad: number;
      producto: { nombre: string };
      asignacionesLote: AsignacionLoteDocumento[];
    }[];
  };
  evidencia: { id: number } | null;
};

function fechaPeru(fecha: Date | null) {
  if (!fecha) return "No registrada";
  return new Intl.DateTimeFormat("es-PE", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "America/Lima",
  }).format(fecha);
}

export async function ComprobanteEntregaDocumento({
  despacho,
  acciones,
}: {
  despacho: DespachoDocumento;
  acciones?: ReactNode;
}) {
  const empresa = await obtenerConfiguracionEmpresa();
  const datosEmpresa = [
    empresa?.razonSocial,
    empresa?.nombreComercial && empresa.nombreComercial !== empresa.razonSocial
      ? empresa.nombreComercial
      : null,
    empresa?.ruc ? `RUC: ${empresa.ruc}` : null,
    empresa?.direccionFiscal,
    [empresa?.telefono, empresa?.correo].filter(Boolean).join(" · ") || null,
  ].filter((dato): dato is string => Boolean(dato));

  return (
    <>
      <style>{`
        @page {
          size: A4;
          margin: 14mm 14mm 20mm;
          @bottom-left { content: "Documento operativo · BORSUAS ERP"; color: #64748b; font-size: 8pt; }
          @bottom-right { content: "Página " counter(page) " de " counter(pages); color: #64748b; font-size: 8pt; }
        }
        @media print {
          html, body { background: #fff !important; }
          * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
          .comprobante-entrega { max-width: none !important; min-height: 0 !important; padding: 0 !important; box-shadow: none !important; }
          .evitar-corte { break-inside: avoid; page-break-inside: avoid; }
          thead { display: table-header-group; }
          tr { break-inside: avoid; page-break-inside: avoid; }
        }
      `}</style>
      <main className="comprobante-entrega mx-auto min-h-screen max-w-4xl space-y-6 bg-white p-6 text-slate-900 shadow-sm sm:p-8 print:max-w-none print:p-0 print:shadow-none">
        <header className="overflow-hidden rounded-xl border border-slate-200 print:rounded-none">
          <div className="flex flex-wrap items-center justify-between gap-5 bg-[#123E70] p-5 text-white sm:p-6">
            <div className="flex min-w-0 items-center gap-4">
              {empresa?.logoLocal && (
                <img
                  src={empresa.logoLocal}
                  alt={empresa.nombreComercial || empresa.razonSocial || "Logotipo empresarial"}
                  className="max-h-16 max-w-32 rounded bg-white object-contain p-1.5"
                />
              )}
              <div className="min-w-0">
                {(empresa?.nombreComercial || empresa?.razonSocial) && (
                  <p className="truncate text-lg font-bold">
                    {empresa.nombreComercial || empresa.razonSocial}
                  </p>
                )}
                <div className="mt-1 space-y-0.5 text-xs text-blue-100">
                  {datosEmpresa.map((dato, index) => (
                    <p key={`${index}-${dato}`} className="break-words">{dato}</p>
                  ))}
                </div>
              </div>
            </div>
            <div className="sm:text-right">
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-emerald-300">
                Documento operativo
              </p>
              <h1 className="mt-1 text-xl font-bold sm:text-2xl">Comprobante de entrega</h1>
              <p className="mt-1 text-sm text-blue-100">DES-{String(despacho.id).padStart(5, "0")}</p>
            </div>
          </div>
          <div className="h-1 bg-emerald-600" />
          <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-50 px-5 py-3 text-xs text-slate-600 sm:px-6">
            <span>Registro de mercadería entregada al cliente</span>
            <span>No es un comprobante tributario</span>
          </div>
        </header>

        <section className="evitar-corte rounded-xl border border-slate-200 p-5">
          <h2 className="mb-4 text-sm font-bold uppercase tracking-wide text-[#123E70]">
            Datos de entrega
          </h2>
          <div className="grid gap-x-8 gap-y-4 text-sm sm:grid-cols-2">
            <p><span className="text-xs text-slate-500">Venta</span><br /><strong>VEN-{String(despacho.ventaId).padStart(5, "0")}</strong></p>
            <p><span className="text-xs text-slate-500">Hoja de ruta</span><br /><strong>{despacho.hojaRutaId ? `#${despacho.hojaRutaId}` : "Sin ruta asignada"}</strong></p>
            <p><span className="text-xs text-slate-500">Cliente</span><br /><strong>{despacho.venta.cliente.razonSocial}</strong></p>
            <p><span className="text-xs text-slate-500">Destino</span><br /><strong>{despacho.venta.cliente.direccion || "No especificado"}</strong></p>
            <p><span className="text-xs text-slate-500">Conductor</span><br /><strong>{despacho.hojaRuta?.conductor.nombre ?? "No asignado"}</strong></p>
            <p><span className="text-xs text-slate-500">Vehículo</span><br /><strong>{despacho.hojaRuta ? `${despacho.hojaRuta.vehiculo.placa} · ${despacho.hojaRuta.vehiculo.modelo}` : "No asignado"}</strong></p>
            <p><span className="text-xs text-slate-500">Receptor</span><br /><strong>{despacho.receptor || "No registrado"}</strong></p>
            <p><span className="text-xs text-slate-500">Fecha y hora de entrega</span><br /><strong>{fechaPeru(despacho.entregadoEn)}</strong></p>
          </div>
        </section>

        <section>
          <div className="mb-3 flex items-end justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold uppercase tracking-wide text-[#123E70]">Productos entregados</h2>
              <p className="mt-1 text-xs text-slate-500">Cantidades y lotes registrados en el despacho.</p>
            </div>
            <span className="text-xs font-semibold text-slate-500">{despacho.venta.detalles.length} línea(s)</span>
          </div>
          <div className="overflow-hidden rounded-xl border border-slate-200">
            <table className="w-full border-collapse text-left text-sm">
              <thead className="bg-[#123E70] text-xs font-semibold uppercase tracking-wide text-white">
                <tr>
                  <th className="px-3 py-3">Producto</th>
                  <th className="w-24 px-3 py-3 text-right">Cantidad</th>
                  <th className="px-3 py-3">Lotes</th>
                </tr>
              </thead>
              <tbody>
                {despacho.venta.detalles.map((detalle) => (
                  <tr className="border-t border-slate-200 odd:bg-white even:bg-slate-50" key={detalle.id}>
                    <td className="break-words px-3 py-3 font-medium">{detalle.producto.nombre}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{detalle.cantidad}</td>
                    <td className="break-words px-3 py-3 text-xs text-slate-600">
                      {detalle.asignacionesLote.length
                        ? detalle.asignacionesLote.map((asignacion) => `${asignacion.lote.numeroLote} (${asignacion.cantidad})`).join(", ")
                        : "Sin lote registrado"}
                    </td>
                  </tr>
                ))}
                {despacho.venta.detalles.length === 0 && (
                  <tr><td className="px-3 py-5 text-center text-slate-500" colSpan={3}>No hay productos registrados.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        {despacho.observacion && (
          <section className="evitar-corte rounded-xl border border-slate-200 p-5">
            <h2 className="text-sm font-bold uppercase tracking-wide text-[#123E70]">Observaciones</h2>
            <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-700">{despacho.observacion}</p>
          </section>
        )}

        {despacho.evidencia && (
          <section className="evitar-corte">
            <h2 className="mb-3 text-sm font-bold uppercase tracking-wide text-[#123E70]">Fotografía de entrega</h2>
            <img
              className="max-h-[105mm] max-w-full rounded-xl border border-slate-200 object-contain"
              alt="Evidencia fotográfica de entrega"
              src={`/dashboard/logistica/despachos/${despacho.id}/foto`}
            />
          </section>
        )}

        {empresa?.pieDocumento && (
          <p className="border-t border-slate-200 pt-3 text-xs text-slate-500">{empresa.pieDocumento}</p>
        )}

        {acciones && <div className="print:hidden">{acciones}</div>}
      </main>
    </>
  );
}
