"use client";
import Link from "next/link";
import { MdChevronLeft, MdChevronRight } from "react-icons/md";
import { STATUS, civil, fmtTime, type MeetingStatus } from "./shared";

type Item = { id: string; title: string; date: string; startTime: string | null; status: MeetingStatus };

const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const DOW = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
/** Puntos del calendario por estado (mismos tonos que las insignias). */
const DOT: Record<MeetingStatus, string> = { DRAFT: "bg-[#94A3B8]", SCHEDULED: "bg-[#1D4ED8]", FINISHED: "bg-[#B45309]", APPROVED: "bg-[#15803D]" };

export const todayBogota = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Bogota" });
export function shiftMonth(month: string, delta: number) {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}
/** Celdas lunes→domingo del mes; quita la sexta semana si queda toda fuera del mes. */
function monthGrid(month: string) {
  const [y, m] = month.split("-").map(Number);
  const offset = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
  const start = Date.UTC(y, m - 1, 1 - offset);
  const cells = Array.from({ length: 42 }, (_, i) => {
    const iso = new Date(start + i * 86400000).toISOString().slice(0, 10);
    return { iso, day: Number(iso.slice(8)), inMonth: iso.slice(0, 7) === month };
  });
  return cells.slice(-7).every((c) => !c.inMonth) ? cells.slice(0, 35) : cells;
}

export function MeetingsCalendar({ items, month, onMonth }: { items: Item[]; month: string; onMonth: (m: string) => void }) {
  const today = todayBogota();
  const byDay = new Map<string, Item[]>();
  for (const it of items) byDay.set(civil(it.date), [...(byDay.get(civil(it.date)) ?? []), it]);
  for (const list of byDay.values()) list.sort((a, b) => (a.startTime ?? "99").localeCompare(b.startTime ?? "99"));
  const [y, m] = month.split("-").map(Number);
  const inMonth = items.filter((it) => civil(it.date).startsWith(month)).length;

  return (
    <div className="rounded-2xl border border-[#E2E8F0] bg-white p-3 sm:p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <button className="grid h-9 w-9 place-items-center rounded-full border border-[#E2E8F0] text-[#0C535B] hover:bg-[#F0FAFB]" onClick={() => onMonth(shiftMonth(month, -1))} aria-label="Mes anterior"><MdChevronLeft size={20} /></button>
        <div className="text-center">
          <h2 className="text-base font-black capitalize text-[#1A1A1A]" aria-live="polite">{MONTHS[m - 1]} {y}</h2>
          <p className="text-xs text-[#94A3B8]">{inMonth ? `${inMonth} reunión${inMonth === 1 ? "" : "es"}` : "Sin reuniones"}</p>
        </div>
        <button className="grid h-9 w-9 place-items-center rounded-full border border-[#E2E8F0] text-[#0C535B] hover:bg-[#F0FAFB]" onClick={() => onMonth(shiftMonth(month, 1))} aria-label="Mes siguiente"><MdChevronRight size={20} /></button>
      </div>
      {month !== today.slice(0, 7) && (
        <div className="mb-2 text-center"><button className="text-xs font-bold text-[#0C535B] hover:underline" onClick={() => onMonth(today.slice(0, 7))}>Ir a hoy</button></div>
      )}
      <div className="grid grid-cols-7 gap-px overflow-hidden rounded-xl border border-[#E2E8F0] bg-[#E2E8F0]">
        {DOW.map((d) => <div key={d} className="bg-[#F8FAFC] py-1.5 text-center text-[10px] font-bold uppercase tracking-wide text-[#94A3B8]">{d}</div>)}
        {monthGrid(month).map((c) => {
          const list = byDay.get(c.iso) ?? [];
          return (
            <div key={c.iso} className={`min-h-[76px] min-w-0 p-1 sm:min-h-[104px] sm:p-1.5 ${c.inMonth ? "bg-white" : "bg-[#F8FAFC]"}`}>
              <span className={`inline-grid h-6 w-6 place-items-center rounded-full text-xs font-bold ${c.iso === today ? "bg-[#27B1B8] text-white" : c.inMonth ? "text-[#1A1A1A]" : "text-[#CBD5E1]"}`}>{c.day}</span>
              <ul className="mt-0.5 space-y-0.5">
                {list.slice(0, 3).map((it) => (
                  <li key={it.id}>
                    <Link href={`/panel/reuniones/${it.id}`} title={`${it.title}${it.startTime ? ` · ${fmtTime(it.startTime)}` : ""} · ${STATUS[it.status].label}`}
                      className="flex items-center gap-1 rounded-md px-1 py-0.5 text-[11px] leading-tight text-[#1A1A1A] hover:bg-[#F0FAFB]">
                      <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${DOT[it.status]}`} aria-hidden />
                      <span className="min-w-0 truncate"><span className="hidden font-bold text-[#0C535B] sm:inline">{it.startTime && `${fmtTime(it.startTime).replace(/ (a|p)\. m\./, "$1")} `}</span>{it.title}</span>
                    </Link>
                  </li>
                ))}
                {list.length > 3 && <li className="px-1 text-[10px] font-bold text-[#94A3B8]">+{list.length - 3} más</li>}
              </ul>
            </div>
          );
        })}
      </div>
      <div className="mt-3 flex flex-wrap gap-3 text-[11px] text-[#64748B]">
        {(Object.keys(STATUS) as MeetingStatus[]).map((s) => (
          <span key={s} className="inline-flex items-center gap-1"><span className={`h-2 w-2 rounded-full ${DOT[s]}`} aria-hidden />{STATUS[s].label}</span>
        ))}
      </div>
    </div>
  );
}
