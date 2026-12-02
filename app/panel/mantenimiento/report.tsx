"use client";
import { useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { fmtDateTime } from "../_components/ops-ui";

type ReportOrder = {
  id: string; number: string; reportedAt: string; completedAt: string | null; description: string; resolution: string | null;
  type: string; priority: string; status: string; downtime: string;
  equipment: { name: string; code: string }; reportedBy: { fullName: string }; assignedTo: { fullName: string } | null;
  signatureData: string | null; signedByName: string | null; executorSignatureData: string | null; executorName: string | null;
  attachments: { url: string; name: string; isImage: boolean }[];
};

const longDate = (d: string) => new Date(`${d}T12:00:00-05:00`).toLocaleDateString("es-CO", { timeZone: "America/Bogota", day: "2-digit", month: "long", year: "numeric" });

function Signature({ data, name }: { data: string | null; name: string | null }) {
  if (!data) return <>—</>;
  return (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={data} alt={`Firma de ${name ?? ""}`} className="h-8 w-auto" />
      <span className="text-[8px] text-[#64748B]">{name}</span>
    </>
  );
}

/** Reporte imprimible (PDF vía window.print) de las órdenes del período; solo se ve al imprimir. */
export function MantenimientoReport({ orders, kpis, from, to }: { orders: ReportOrder[]; kpis: [string, string][]; from: string; to: string }) {
  const mounted = useSyncExternalStore(() => () => {}, () => true, () => false);
  if (!mounted) return null;
  const withPhotos = orders.filter((o) => o.attachments.some((a) => a.isImage));
  return createPortal(
    <div id="mantenimiento-reporte" className="hidden bg-white text-[10px] leading-snug text-[#1A1A1A] print:block">
      <style>{`@media print {
        body > *:not(#mantenimiento-reporte) { display: none !important; }
        #mantenimiento-reporte { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        @page { size: landscape; margin: 10mm; }
      }`}</style>

      <header className="flex items-center justify-between border-b-4 border-[#27B1B8] pb-3">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo.png" alt="Kliniu" className="h-12 w-auto" />
        <div className="text-right">
          <h1 className="text-lg font-black text-[#0C535B]">Reporte de Mantenimiento</h1>
          <p className="font-semibold text-[#475569]">Del {longDate(from)} al {longDate(to)}</p>
        </div>
      </header>

      <div className="mt-3 grid grid-cols-5 gap-2">
        {kpis.map(([label, value]) => (
          <div key={label} className="rounded-lg border border-[#E2E8F0] bg-[#F0FAFA] px-3 py-2">
            <p className="text-base font-black text-[#0C535B]">{value}</p>
            <p className="text-[9px] font-bold uppercase tracking-wider text-[#64748B]">{label}</p>
          </div>
        ))}
      </div>

      <h2 className="mb-1.5 mt-5 border-l-4 border-[#27B1B8] pl-2 text-[13px] font-black text-[#0C535B]">Detalle de órdenes</h2>
      <table className="w-full border-collapse">
        <thead>
          <tr className="bg-[#0C535B] text-left text-[9px] uppercase tracking-wider text-white">
            {["Orden", "Equipo", "Tipo / prioridad", "Estado", "Reportada", "Completada", "T. muerto", "Descripción", "Resolución", "Ejecutó", "Recibió"].map((h) => <th key={h} className="px-1.5 py-1.5 font-bold">{h}</th>)}
          </tr>
        </thead>
        <tbody>
          {orders.map((o, i) => (
            <tr key={o.id} className={`break-inside-avoid border-b border-[#E2E8F0] align-top ${i % 2 ? "bg-[#F8FAFC]" : ""}`}>
              <td className="whitespace-nowrap px-1.5 py-1 font-bold">{o.number}</td>
              <td className="px-1.5 py-1">{o.equipment.name} ({o.equipment.code})</td>
              <td className="px-1.5 py-1">{o.type}<br />{o.priority}</td>
              <td className="px-1.5 py-1">{o.status}</td>
              <td className="px-1.5 py-1">{fmtDateTime(o.reportedAt)}<br /><span className="text-[#64748B]">{o.reportedBy.fullName}</span></td>
              <td className="px-1.5 py-1">{o.completedAt ? fmtDateTime(o.completedAt) : "—"}{o.assignedTo && <><br /><span className="text-[#64748B]">Asignada: {o.assignedTo.fullName}</span></>}</td>
              <td className="px-1.5 py-1">{o.downtime}</td>
              <td className="max-w-[160px] px-1.5 py-1">{o.description}</td>
              <td className="max-w-[140px] px-1.5 py-1">{o.resolution ?? "—"}</td>
              <td className="px-1.5 py-1"><Signature data={o.executorSignatureData} name={o.executorName} /></td>
              <td className="px-1.5 py-1"><Signature data={o.signatureData} name={o.signedByName} /></td>
            </tr>
          ))}
        </tbody>
      </table>

      {withPhotos.length > 0 && (
        <div className="break-before-page">
          <h2 className="mb-2 border-l-4 border-[#27B1B8] pl-2 text-[13px] font-black text-[#0C535B]">Registro fotográfico</h2>
          {withPhotos.map((o) => (
            <div key={o.id} className="mb-3 break-inside-avoid">
              <p className="mb-1 font-bold">{o.number} · {o.equipment.name}</p>
              <div className="grid grid-cols-4 gap-2">
                {o.attachments.filter((a) => a.isImage).map((a, i) => (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img key={`${a.url}-${i}`} src={a.url} alt={a.name} className="h-[55mm] w-full border border-[#E2E8F0] object-contain" />
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      <p className="mt-4 text-right text-[9px] text-[#94A3B8]">Kliniu Colombia · Generado el {new Date().toLocaleString("es-CO", { timeZone: "America/Bogota", dateStyle: "long", timeStyle: "short" })}</p>
    </div>,
    document.body,
  );
}

/** Abre el diálogo de impresión cuando las fotos ya cargaron; si no, salen en blanco. */
export async function printMantenimiento() {
  const imgs = Array.from(document.querySelectorAll<HTMLImageElement>("#mantenimiento-reporte img"));
  await Promise.all(imgs.map((i) => (i.complete ? null : new Promise((res) => { i.onload = i.onerror = res; }))));
  window.print();
}
