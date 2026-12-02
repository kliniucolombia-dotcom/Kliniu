"use client";
import { Fragment, useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { MdAdd, MdClose, MdDelete, MdDraw, MdEdit, MdErrorOutline, MdInbox, MdLocalShipping, MdPrint } from "react-icons/md";
import { useConfirm } from "@/app/components/confirm-dialog";
import {
  Badge, Empty, Footer, Kpi, Modal, btnGhost, btnPrimary, inputCls, labelCls,
  patchReq, post, todayBogota, type Permission,
} from "../_components/ops-ui";
import { SignaturePad } from "../mantenimiento/signature-pad";

type Line = { errors: number | null; cause: string; notes: string };
type Rec = {
  id: string; day: string; pendingPrevious: number; received: number | null; dispatched: number | null; lines: Line[];
  createdByName: string; updatedAt: string; signatureData: string | null; signedByName: string | null; signedAt: string | null;
};

const shortDay = (d: string) => d.split("-").reverse().join("/");
// Pendiente que pasa al día siguiente: anterior + recibidos − despachados.
const carry = (r: Rec) => Math.max(0, r.pendingPrevious + (r.received ?? 0) - (r.dispatched ?? 0));

export default function DespachosPage() {
  const router = useRouter();
  const confirm = useConfirm();
  const [rows, setRows] = useState<Rec[]>([]);
  const [perm, setPerm] = useState<Permission>({ canView: true, canCreate: false, canEdit: false, canDelete: false });
  const [canSign, setCanSign] = useState(false);
  const [from, setFrom] = useState(todayBogota(-30));
  const [to, setTo] = useState(todayBogota());
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState<{ kind: "form"; item?: Rec } | { kind: "sign"; item: Rec } | null>(null);
  const [alert, setAlert] = useState<{ type: "ok" | "err"; msg: string } | null>(null);

  const load = useCallback(async () => {
    const r = await fetch("/api/panel/despachos");
    if (r.status === 401 || r.status === 403) { router.push("/login"); return; }
    if (r.ok) { const j = await r.json(); setRows(j.records); setPerm(j.permission); setCanSign(j.canSign); }
    else setAlert({ type: "err", msg: "No fue posible cargar los registros" });
    setLoading(false);
  }, [router]);
  useEffect(() => { const t = window.setTimeout(() => void load(), 0); return () => window.clearTimeout(t); }, [load]);

  const done = (msg: string) => { setModal(null); setAlert({ type: "ok", msg }); void load(); };
  const fail = (msg: string) => setAlert({ type: "err", msg });

  const inRange = rows.filter((r) => r.day >= from && r.day <= to);
  const sum = (f: (r: Rec) => number) => inRange.reduce((n, r) => n + f(r), 0);

  async function remove(r: Rec) {
    if (!(await confirm({ title: "Eliminar registro", message: `¿Eliminar el registro del ${shortDay(r.day)}?`, confirmLabel: "Eliminar", danger: true }))) return;
    const res = await fetch(`/api/panel/despachos/${r.id}`, { method: "DELETE" });
    if (res.ok) done("Registro eliminado"); else fail((await res.json()).error ?? "Error");
  }

  const cell = "border border-[#E2E8F0] px-2 py-1.5 text-xs text-[#1A1A1A] print:border-black";
  const th = `${cell} bg-[#F8FAFC] text-[10px] font-bold uppercase text-[#64748B]`;

  return (
    <div className="p-6 lg:p-8">
      <style>{`@media print { @page { size: landscape; margin: 8mm } body * { visibility: hidden } #kpi-sheet, #kpi-sheet * { visibility: visible } #kpi-sheet { position: absolute; inset: 0 0 auto 0; overflow: visible } #kpi-sheet table { min-width: 0 } }`}</style>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4 print:hidden">
        <div>
          <p className="text-xs font-bold uppercase tracking-widest text-[#94A3B8]">Operaciones</p>
          <h1 className="mt-1 text-xl font-black text-[#1A1A1A] sm:text-2xl">Despachos</h1>
          <p className="mt-1 text-sm text-[#64748B]">KPI de bodega y despachos (KL-P-F19). La firma de revisor la ponen el jefe de bodega o el jefe de operaciones.</p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <div><label className={labelCls}>Desde</label><input type="date" aria-label="Desde" value={from} max={to} onChange={(e) => setFrom(e.target.value)} className={inputCls} /></div>
          <div><label className={labelCls}>Hasta</label><input type="date" aria-label="Hasta" value={to} min={from} onChange={(e) => setTo(e.target.value)} className={inputCls} /></div>
          <button className={btnGhost} onClick={() => window.print()} disabled={!inRange.length}><MdPrint size={16} />Imprimir / PDF</button>
          {perm.canCreate && <button className={btnPrimary} onClick={() => setModal({ kind: "form" })}><MdAdd size={16} />Nuevo día</button>}
        </div>
      </div>

      {alert && <p role="status" className={`mb-4 rounded-xl px-4 py-2 text-sm font-bold print:hidden ${alert.type === "ok" ? "bg-[#DCFCE7] text-[#15803D]" : "bg-[#FEE2E2] text-[#B91C1C]"}`}>{alert.msg}</p>}

      <div className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-3 print:hidden">
        <Kpi icon={<MdInbox size={16} />} label="Pedidos recibidos" value={inRange.length ? String(sum((r) => r.received ?? 0)) : "sin datos"} color="#27B1B8" />
        <Kpi icon={<MdLocalShipping size={16} />} label="Pedidos despachados" value={inRange.length ? String(sum((r) => r.dispatched ?? 0)) : "sin datos"} color="#16A34A" />
        <Kpi icon={<MdErrorOutline size={16} />} label="Errores de despacho" value={inRange.length ? String(sum((r) => r.lines.reduce((n, l) => n + (l.errors ?? 0), 0))) : "sin datos"} color="#DC2626" />
      </div>

      {loading ? <p className="text-sm text-[#94A3B8]">Cargando…</p> : !inRange.length ? <Empty text="Sin registros en el período." /> : (
        <div id="kpi-sheet" className="min-w-0 overflow-x-auto bg-white">
          <p className="mb-2 hidden text-center text-sm font-black print:block">KLINIU · KPI BODEGA Y DESPACHOS · KL-P-F19 · Versión 1 · 28/08/26</p>
          <table className="w-full min-w-[1000px] border-collapse">
            <thead>
              <tr>
                {["Fecha", "N° pedidos pendientes día anterior", "N° pedidos recibidos día", "N° despachados día", "Error de despacho", "Causa de no despacho", "Observaciones", "Firma revisor"].map((h) => <th key={h} className={th}>{h}</th>)}
                <th className={`${th} print:hidden`} aria-label="Acciones" />
              </tr>
            </thead>
            <tbody>
              {inRange.map((r) => {
                const lines = r.lines.length ? r.lines : [{ errors: null, cause: "", notes: "" }];
                const span = lines.length;
                return (
                  <Fragment key={r.id}>
                    {lines.map((l, i) => (
                      <tr key={i} className={i === 0 ? "border-t-2 border-t-[#94A3B8]" : ""}>
                        {i === 0 && <>
                          <td rowSpan={span} className={`${cell} whitespace-nowrap font-bold`}>{shortDay(r.day)}</td>
                          <td rowSpan={span} className={`${cell} text-center`}>{r.pendingPrevious}</td>
                          <td rowSpan={span} className={`${cell} text-center`}>{r.received ?? "—"}</td>
                          <td rowSpan={span} className={`${cell} text-center`}>{r.dispatched ?? "—"}</td>
                        </>}
                        <td className={`${cell} text-center`}>{l.errors ?? "—"}</td>
                        <td className={cell}>{l.cause || "—"}</td>
                        <td className={cell}>{l.notes || "N/A"}</td>
                        {i === 0 && <>
                          <td rowSpan={span} className={`${cell} text-center`}>
                            {r.signatureData ? (
                              <>
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img src={r.signatureData} alt={`Firma de ${r.signedByName}`} className="mx-auto h-10" />
                                <p className="text-[10px] text-[#94A3B8]">{r.signedByName}</p>
                              </>
                            ) : canSign ? (
                              <button className={`${btnPrimary} px-2.5 py-1 text-xs print:hidden`} onClick={() => setModal({ kind: "sign", item: r })}><MdDraw size={14} />Firmar</button>
                            ) : <span className="print:hidden"><Badge label="Pendiente" cls="bg-[#FEF3C7] text-[#B45309]" /></span>}
                          </td>
                          <td rowSpan={span} className={`${cell} print:hidden`}>
                            <div className="flex gap-0.5">
                              {perm.canEdit && (!r.signedAt || canSign) && <button aria-label={`Editar ${shortDay(r.day)}`} title="Editar" className="rounded p-1 text-[#64748B] hover:bg-[#F1F5F9]" onClick={() => setModal({ kind: "form", item: r })}><MdEdit size={15} /></button>}
                              {perm.canDelete && !r.signedAt && <button aria-label={`Eliminar ${shortDay(r.day)}`} title="Eliminar" className="rounded p-1 text-[#DC2626] hover:bg-[#FEE2E2]" onClick={() => void remove(r)}><MdDelete size={15} /></button>}
                            </div>
                          </td>
                        </>}
                      </tr>
                    ))}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {modal?.kind === "form" && <FormModal item={modal.item} rows={rows} onClose={() => setModal(null)} onDone={done} />}
      {modal?.kind === "sign" && <SignModal item={modal.item} onClose={() => setModal(null)} onDone={done} />}
    </div>
  );
}

function FormModal({ item, rows, onClose, onDone }: { item?: Rec; rows: Rec[]; onClose: () => void; onDone: (m: string) => void }) {
  // rows viene de más reciente a más antiguo.
  const previous = (day: string) => rows.find((r) => r.day < day);
  const suggested = (day: string) => { const p = previous(day); return p ? String(carry(p)) : ""; };
  const str = (n: number | null | undefined) => (n === null || n === undefined ? "" : String(n));
  const [f, setF] = useState(() => {
    const day = item?.day ?? todayBogota();
    return { day, pendingPrevious: item ? String(item.pendingPrevious) : suggested(day), received: str(item?.received), dispatched: str(item?.dispatched) };
  });
  const [lines, setLines] = useState(() => (item?.lines.length ? item.lines : [{ errors: null, cause: "", notes: "" }]).map((l) => ({ errors: str(l.errors), cause: l.cause, notes: l.notes })));
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const setLine = (i: number, patch: Partial<(typeof lines)[number]>) => setLines(lines.map((l, k) => (k === i ? { ...l, ...patch } : l)));

  const submit = async () => {
    setSubmitting(true);
    const body = { ...f, lines };
    const res = item ? await patchReq(`/api/panel/despachos/${item.id}`, body) : await post("/api/panel/despachos", body);
    setSubmitting(false);
    if (res.ok) onDone(item ? "Registro actualizado" : "Día registrado"); else setError(res.error!);
  };

  return (
    <Modal wide title={item ? `Despachos del ${shortDay(item.day)}` : "Nuevo día de despachos"} onClose={onClose} footer={<Footer onClose={onClose} onSubmit={submit} submitting={submitting} disabled={!f.day || f.pendingPrevious === ""} />}>
      {item?.signedAt && <p role="alert" className="rounded-xl bg-[#FEF3C7] px-3 py-2 text-xs font-bold text-[#B45309]">Ya está firmado. Al guardar se quita la firma.</p>}
      {error && <p role="alert" className="rounded-xl bg-[#FEE2E2] px-3 py-2 text-xs font-bold text-[#B91C1C]">{error}</p>}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div><label className={labelCls}>Fecha *</label><input type="date" aria-label="Fecha" value={f.day} onChange={(e) => setF({ ...f, day: e.target.value, pendingPrevious: item ? f.pendingPrevious : suggested(e.target.value) })} className={inputCls} /></div>
        <div><label className={labelCls}>Pendientes día anterior *</label><input type="number" min={0} aria-label="Pendientes día anterior" value={f.pendingPrevious} onChange={(e) => setF({ ...f, pendingPrevious: e.target.value })} className={inputCls} /></div>
        <div><label className={labelCls}>Recibidos del día</label><input type="number" min={0} aria-label="Recibidos del día" value={f.received} onChange={(e) => setF({ ...f, received: e.target.value })} className={inputCls} /></div>
        <div><label className={labelCls}>Despachados del día</label><input type="number" min={0} aria-label="Despachados del día" value={f.dispatched} onChange={(e) => setF({ ...f, dispatched: e.target.value })} className={inputCls} /></div>
      </div>
      <div className="space-y-2">
        {lines.map((l, i) => (
          <div key={i} className="grid grid-cols-[1fr_auto] gap-2 rounded-xl border border-[#E2E8F0] p-2 sm:grid-cols-[90px_1fr_1fr_auto]">
            <div><label className={labelCls}>Error de despacho</label><input type="number" min={0} aria-label={`Error de despacho ${i + 1}`} value={l.errors} onChange={(e) => setLine(i, { errors: e.target.value })} className={inputCls} /></div>
            <div className="col-start-1 sm:col-start-auto"><label className={labelCls}>Causa de no despacho</label><input aria-label={`Causa de no despacho ${i + 1}`} value={l.cause} onChange={(e) => setLine(i, { cause: e.target.value })} className={inputCls} /></div>
            <div className="col-start-1 sm:col-start-auto"><label className={labelCls}>Observaciones</label><input aria-label={`Observaciones ${i + 1}`} value={l.notes} onChange={(e) => setLine(i, { notes: e.target.value })} className={inputCls} /></div>
            <button type="button" aria-label={`Quitar fila ${i + 1}`} disabled={lines.length === 1} className="col-start-2 row-start-1 self-end rounded p-2 text-[#DC2626] hover:bg-[#FEE2E2] disabled:opacity-30 sm:col-start-auto sm:row-start-auto" onClick={() => setLines(lines.filter((_, k) => k !== i))}><MdClose size={16} /></button>
          </div>
        ))}
        <button type="button" className={btnGhost} onClick={() => setLines([...lines, { errors: "", cause: "", notes: "" }])}><MdAdd size={16} />Agregar fila</button>
      </div>
    </Modal>
  );
}

function SignModal({ item, onClose, onDone }: { item: Rec; onClose: () => void; onDone: (m: string) => void }) {
  const [signature, setSignature] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const submit = async () => {
    setSubmitting(true);
    const res = await patchReq(`/api/panel/despachos/${item.id}`, { action: "sign", signatureData: signature, updatedAt: item.updatedAt });
    setSubmitting(false);
    if (res.ok) onDone("Registro firmado"); else setError(res.error!);
  };
  return (
    <Modal title={`Firma del revisor — ${shortDay(item.day)}`} onClose={onClose} footer={<Footer onClose={onClose} onSubmit={submit} submitting={submitting} disabled={!signature} />}>
      {error && <p role="alert" className="rounded-xl bg-[#FEE2E2] px-3 py-2 text-xs font-bold text-[#B91C1C]">{error}</p>}
      <p className="text-sm text-[#1A1A1A]">Registrado por {item.createdByName}: {item.received ?? "—"} recibidos, {item.dispatched ?? "—"} despachados.</p>
      <SignaturePad onChange={setSignature} />
    </Modal>
  );
}
