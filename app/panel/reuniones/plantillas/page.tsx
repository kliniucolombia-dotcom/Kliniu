"use client";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { MdAdd, MdDelete, MdEdit, MdEventNote } from "react-icons/md";
import { useConfirm } from "@/app/components/confirm-dialog";
import { Empty, Footer, Modal, btnPrimary, inputCls, labelCls, patchReq, post, type Permission } from "../../_components/ops-ui";

type Template = { id: string; name: string; color: string; agenda: string[] };
const COLORS = ["#0e7c86", "#6a2bd6", "#e2551b", "#2350d8", "#c0175f", "#3532a8", "#c06a17", "#0f8a5f", "#4a8a1c", "#4b5563"];

export default function PlantillasPage() {
  const router = useRouter();
  const confirm = useConfirm();
  const [rows, setRows] = useState<Template[]>([]);
  const [perm, setPerm] = useState<Permission | null>(null);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<Template | "new" | null>(null);
  const [alert, setAlert] = useState<{ type: "ok" | "err"; msg: string } | null>(null);

  const load = useCallback(async () => {
    const r = await fetch("/api/panel/reuniones/plantillas");
    if (r.status === 401) { router.push("/login"); return; }
    if (r.ok) { const j = await r.json(); setRows(j.templates); setPerm(j.permission); }
    else setAlert({ type: "err", msg: "No tienes permiso para ver las plantillas." });
    setLoading(false);
  }, [router]);
  useEffect(() => { const t = window.setTimeout(() => void load(), 0); return () => window.clearTimeout(t); }, [load]);

  async function remove(t: Template) {
    if (!(await confirm({ title: "Eliminar plantilla", message: `¿Eliminar la plantilla «${t.name}»? Las reuniones creadas con ella no cambian.`, confirmLabel: "Eliminar", danger: true }))) return;
    const r = await fetch(`/api/panel/reuniones/plantillas/${t.id}`, { method: "DELETE" });
    if (r.ok) { setAlert({ type: "ok", msg: "Plantilla eliminada" }); void load(); } else setAlert({ type: "err", msg: "No fue posible eliminarla" });
  }

  return (
    <div className="p-6 lg:p-8">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-widest text-[#94A3B8]">Reuniones</p>
          <h1 className="mt-1 text-xl font-black text-[#1A1A1A] sm:text-2xl">Plantillas</h1>
          <p className="mt-1 text-sm text-[#64748B]">Cada plantilla arma el orden del día inicial de una reunión.</p>
        </div>
        {perm?.canEdit && <button className={btnPrimary} onClick={() => setEditing("new")}><MdAdd size={16} />Nueva plantilla</button>}
      </div>
      {alert && <p role="status" className={`mb-4 rounded-xl px-4 py-2 text-sm font-bold ${alert.type === "ok" ? "bg-[#DCFCE7] text-[#15803D]" : "bg-[#FEE2E2] text-[#B91C1C]"}`}>{alert.msg}</p>}
      {loading ? <p className="text-sm text-[#94A3B8]">Cargando…</p> : rows.length === 0 ? <Empty text="Sin plantillas." /> : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {rows.map((t) => (
            <div key={t.id} className="rounded-2xl border border-[#E2E8F0] bg-white p-4">
              <div className="flex items-center gap-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl text-white shadow-md" style={{ background: `linear-gradient(160deg, ${t.color}cc, ${t.color})` }}><MdEventNote size={20} /></span>
                <p className="min-w-0 flex-1 truncate font-black text-[#1A1A1A]">{t.name}</p>
                {perm?.canEdit && (
                  <>
                    <button className="rounded-lg p-1.5 text-[#94A3B8] hover:bg-[#F1F5F9] hover:text-[#0C535B]" onClick={() => setEditing(t)} aria-label={`Editar ${t.name}`}><MdEdit size={16} /></button>
                    <button className="rounded-lg p-1.5 text-[#94A3B8] hover:bg-[#FEE2E2] hover:text-[#B91C1C]" onClick={() => remove(t)} aria-label={`Eliminar ${t.name}`}><MdDelete size={16} /></button>
                  </>
                )}
              </div>
              <ol className="mt-3 list-decimal space-y-0.5 pl-5 text-xs text-[#64748B]">{t.agenda.map((a, i) => <li key={i}>{a}</li>)}</ol>
            </div>
          ))}
        </div>
      )}
      {editing && (
        <TemplateModal item={editing === "new" ? null : editing} onClose={() => setEditing(null)}
          onDone={(msg) => { setEditing(null); setAlert({ type: "ok", msg }); void load(); }}
          onError={(msg) => setAlert({ type: "err", msg })} />
      )}
    </div>
  );
}

function TemplateModal({ item, onClose, onDone, onError }: { item: Template | null; onClose: () => void; onDone: (m: string) => void; onError: (m: string) => void }) {
  const [name, setName] = useState(item?.name ?? "");
  const [color, setColor] = useState(item?.color ?? COLORS[0]);
  const [agenda, setAgenda] = useState((item?.agenda ?? []).join("\n"));
  const [saving, setSaving] = useState(false);
  async function submit() {
    setSaving(true);
    const body = { name, color, agenda: agenda.split("\n").map((l) => l.trim()).filter(Boolean) };
    const r = item ? await patchReq(`/api/panel/reuniones/plantillas/${item.id}`, body) : await post("/api/panel/reuniones/plantillas", body);
    setSaving(false);
    if (r.ok) onDone(item ? "Plantilla actualizada" : "Plantilla creada"); else onError(r.error ?? "Error");
  }
  return (
    <Modal title={item ? "Editar plantilla" : "Nueva plantilla"} onClose={onClose} footer={<Footer onClose={onClose} onSubmit={submit} submitting={saving} disabled={!name.trim()} />}>
      <div><label className={labelCls} htmlFor="t-name">Nombre</label><input id="t-name" className={inputCls} value={name} maxLength={120} onChange={(e) => setName(e.target.value)} /></div>
      <div>
        <span className={labelCls}>Color</span>
        <div className="flex flex-wrap gap-2">
          {COLORS.map((c) => (
            <button key={c} type="button" onClick={() => setColor(c)} aria-label={`Color ${c}`} aria-pressed={color === c}
              className={`h-8 w-8 rounded-lg ${color === c ? "ring-2 ring-[#1A1A1A] ring-offset-2" : ""}`} style={{ background: c }} />
          ))}
        </div>
      </div>
      <div><label className={labelCls} htmlFor="t-agenda">Orden del día (un punto por línea)</label><textarea id="t-agenda" rows={7} className={inputCls} value={agenda} onChange={(e) => setAgenda(e.target.value)} /></div>
    </Modal>
  );
}
