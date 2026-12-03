"use client";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { MdAdd, MdEventNote } from "react-icons/md";

type Template = { id: string; name: string; color: string; agenda: string[] };

export default function NuevaReunionPage() {
  const router = useRouter();
  const [templates, setTemplates] = useState<Template[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const r = await fetch("/api/panel/reuniones/plantillas");
    if (r.status === 401) { router.push("/login"); return; }
    if (r.ok) setTemplates((await r.json()).templates);
    else setError("No tienes permiso para crear reuniones.");
    setLoading(false);
  }, [router]);
  useEffect(() => { const t = window.setTimeout(() => void load(), 0); return () => window.clearTimeout(t); }, [load]);

  async function create(templateId: string | null) {
    setBusy(templateId ?? "blank");
    setError(null);
    const r = await fetch("/api/panel/reuniones", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ templateId }) });
    const j = await r.json().catch(() => ({}));
    if (r.ok) router.push(`/panel/reuniones/${j.meeting.id}`);
    else { setError(j.error ?? "No fue posible crear la reunión"); setBusy(null); }
  }

  return (
    <div className="p-6 lg:p-8">
      <p className="text-xs font-bold uppercase tracking-widest text-[#94A3B8]">Reuniones</p>
      <h1 className="mt-1 text-xl font-black text-[#1A1A1A] sm:text-2xl">Nueva reunión</h1>
      <p className="mt-1 text-sm text-[#64748B]">Elige una plantilla: arma el orden del día y luego lo ajustas.</p>
      {error && <p className="mt-4 rounded-xl bg-[#FEE2E2] px-4 py-2 text-sm font-bold text-[#B91C1C]">{error}</p>}

      {loading ? <p className="mt-6 text-sm text-[#94A3B8]">Cargando…</p> : (
        <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {templates.map((t) => (
            <button key={t.id} type="button" disabled={!!busy} onClick={() => create(t.id)}
              className="group flex flex-col gap-3 rounded-2xl border border-[#E2E8F0] bg-white p-4 text-left transition hover:-translate-y-0.5 hover:shadow-lg disabled:opacity-60">
              <div className="flex items-center gap-3">
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl text-white shadow-md" style={{ background: `linear-gradient(160deg, ${t.color}cc, ${t.color})` }}>
                  <MdEventNote size={22} />
                </span>
                <p className="font-black text-[#1A1A1A]">{busy === t.id ? "Creando…" : t.name}</p>
              </div>
              <ol className="list-decimal space-y-0.5 pl-5 text-xs text-[#64748B]">
                {t.agenda.slice(0, 4).map((a, i) => <li key={i}>{a}</li>)}
                {t.agenda.length > 4 && <li className="list-none text-[#94A3B8]">y {t.agenda.length - 4} más</li>}
              </ol>
            </button>
          ))}
          <button type="button" disabled={!!busy} onClick={() => create(null)}
            className="flex min-h-[120px] items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-[#CBD5E1] p-4 text-sm font-bold text-[#64748B] hover:border-[#27B1B8] hover:text-[#27B1B8] disabled:opacity-60">
            <MdAdd size={18} />{busy === "blank" ? "Creando…" : "Reunión en blanco"}
          </button>
        </div>
      )}
    </div>
  );
}
