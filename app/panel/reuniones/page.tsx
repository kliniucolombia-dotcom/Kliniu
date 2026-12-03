"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { MdAdd, MdCalendarMonth, MdGroups, MdSearch, MdViewList } from "react-icons/md";
import { SimpleSelect } from "../_components/simple-select";
import { Badge, Empty, btnPrimary, fmtDate, inputCls, labelCls, type Permission } from "../_components/ops-ui";
import { STATUS, MODALITY, actaNumber, civil, fmtTime, type MeetingStatus } from "./shared";
import { MeetingsCalendar, todayBogota } from "./calendar";

type Row = {
  id: string; number: number; title: string; date: string; startTime: string | null; status: MeetingStatus; modality: string;
  templateName: string | null; _count: { participants: number; tasks: number };
};

export default function ReunionesPage() {
  const router = useRouter();
  const [rows, setRows] = useState<Row[]>([]);
  const [perm, setPerm] = useState<Permission | null>(null);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [view, setView] = useState<"lista" | "calendario">("lista");
  const [month, setMonth] = useState(() => todayBogota().slice(0, 7));

  const load = useCallback(async () => {
    const r = await fetch("/api/panel/reuniones");
    if (r.status === 401) { router.push("/login"); return; }
    if (r.ok) { const j = await r.json(); setRows(j.meetings); setPerm(j.permission); }
    setLoading(false);
  }, [router]);
  useEffect(() => { const t = window.setTimeout(() => void load(), 0); return () => window.clearTimeout(t); }, [load]);

  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return rows.filter((r) => {
      const d = civil(r.date);
      // En calendario el mes manda: los filtros Desde/Hasta solo aplican a la lista.
      const inRange = view === "calendario" || ((!from || d >= from) && (!to || d <= to));
      return (!status || r.status === status) && inRange
        && (!needle || r.title.toLowerCase().includes(needle) || actaNumber(r.number).toLowerCase().includes(needle));
    });
  }, [rows, q, status, from, to, view]);

  const th = "px-3 py-2 text-[10px] font-bold uppercase tracking-wide text-[#94A3B8]";
  const td = "px-3 py-2.5 text-sm text-[#1A1A1A]";

  return (
    <div className="p-6 lg:p-8">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-widest text-[#94A3B8]">Reuniones</p>
          <h1 className="mt-1 text-xl font-black text-[#1A1A1A] sm:text-2xl">Reuniones y actas</h1>
          <p className="mt-1 text-sm text-[#64748B]">
            {perm?.canView ? "Todas las reuniones de kliniu." : "Las reuniones en las que participas."}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label="Vista" className="inline-flex rounded-xl border border-[#E2E8F0] bg-white p-0.5">
            {([["lista", "Lista", <MdViewList key="l" size={16} />], ["calendario", "Calendario", <MdCalendarMonth key="c" size={16} />]] as const).map(([v, label, icon]) => (
              <button key={v} aria-pressed={view === v} onClick={() => setView(v)}
                className={`inline-flex items-center gap-1.5 rounded-[10px] px-3 py-1.5 text-sm font-bold ${view === v ? "bg-[#0C535B] text-white" : "text-[#64748B] hover:bg-[#F0FAFB]"}`}>
                {icon}{label}
              </button>
            ))}
          </div>
          {perm?.canCreate && <Link href="/panel/reuniones/nueva" className={btnPrimary}><MdAdd size={16} />Nueva reunión</Link>}
        </div>
      </div>

      <div className="mb-4 grid items-end gap-2 sm:grid-cols-2">
        <div className="relative">
          <MdSearch size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#94A3B8]" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por nombre o número" aria-label="Buscar" className={`${inputCls} pl-8`} />
        </div>
        <SimpleSelect value={status} onChange={setStatus} placeholder="Todos los estados"
          options={[{ value: "", label: "Todos los estados" }, ...Object.entries(STATUS).map(([v, s]) => ({ value: v, label: s.label }))]} />
        {view === "lista" && <div className="grid grid-cols-2 gap-2 sm:col-span-2">
          <div><label className={labelCls} htmlFor="f-from">Desde</label><input id="f-from" type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} className={inputCls} /></div>
          <div><label className={labelCls} htmlFor="f-to">Hasta</label><input id="f-to" type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} className={inputCls} /></div>
        </div>}
      </div>

      {loading ? <p className="text-sm text-[#94A3B8]">Cargando…</p> : view === "calendario" ? (
        <MeetingsCalendar items={list} month={month} onMonth={setMonth} />
      ) : list.length === 0 ? (
        <Empty text={rows.length ? "Ninguna reunión coincide con los filtros." : "Todavía no hay reuniones."} />
      ) : (
        <div className="min-w-0 overflow-x-auto rounded-2xl border border-[#E2E8F0] bg-white">
          <table className="w-full min-w-[760px]">
            <thead className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-left">
              <tr><th className={th}>Acta</th><th className={th}>Reunión</th><th className={th}>Fecha</th><th className={th}>Modalidad</th><th className={th}>Participantes</th><th className={th}>Tareas</th><th className={th}>Estado</th></tr>
            </thead>
            <tbody>
              {list.map((r) => (
                <tr key={r.id} onClick={() => router.push(`/panel/reuniones/${r.id}`)} className="cursor-pointer border-b border-[#F1F5F9] hover:bg-[#F8FAFC]">
                  <td className={`${td} whitespace-nowrap font-bold text-[#0C535B]`}>{actaNumber(r.number)}</td>
                  <td className={td}>
                    <Link href={`/panel/reuniones/${r.id}`} className="font-bold hover:underline" onClick={(e) => e.stopPropagation()}>{r.title}</Link>
                    {r.templateName && r.templateName !== r.title && <p className="text-xs text-[#94A3B8]">{r.templateName}</p>}
                  </td>
                  <td className={`${td} whitespace-nowrap`}>{fmtDate(r.date)}{r.startTime && <span className="text-[#94A3B8]"> · {fmtTime(r.startTime)}</span>}</td>
                  <td className={td}>{MODALITY[r.modality] ?? r.modality}</td>
                  <td className={td}><span className="inline-flex items-center gap-1"><MdGroups size={14} className="text-[#94A3B8]" />{r._count.participants}</span></td>
                  <td className={td}>{r._count.tasks}</td>
                  <td className={td}><Badge label={STATUS[r.status].label} cls={STATUS[r.status].cls} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
