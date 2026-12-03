"use client";
import { MdAdd, MdClose, MdHowToVote } from "react-icons/md";
import { SimpleSelect } from "../../_components/simple-select";
import { Badge, btnPrimary, inputCls, labelCls } from "../../_components/ops-ui";
import {
  DIRECT_STATUS, MAJORITY, RESULT, VOTE, canVote, decisionResult, tally, voterKey,
  type Decision, type DirectStatus, type Majority, type Result, type Vote,
} from "@/lib/meetings-votes";

type Voter = { userId: string | null; name: string; role: string; attendance: string };
type AgendaRef = { id: string; title: string };

export const RESULT_CLS: Record<Result, string> = {
  APROBADA: "bg-[#DCFCE7] text-[#15803D]",
  RECHAZADA: "bg-[#FEE2E2] text-[#B91C1C]",
  EN_VOTACION: "bg-[#DBEAFE] text-[#1D4ED8]",
  SIN_QUORUM: "bg-[#FEF3C7] text-[#B45309]",
  SIN_VOTANTES: "bg-[#FEF3C7] text-[#B45309]",
  PENDIENTE: "bg-[#FEF3C7] text-[#B45309]",
  APLAZADA: "bg-[#F1F5F9] text-[#475569]",
};
const VOTE_ON: Record<Vote, string> = {
  FAVOR: "border-[#15803D] bg-[#15803D] text-white",
  CONTRA: "border-[#B91C1C] bg-[#B91C1C] text-white",
  ABSTENCION: "border-[#475569] bg-[#475569] text-white",
  CONFLICTO: "border-[#B45309] bg-[#B45309] text-white",
};
const opts = (rec: Record<string, string>) => Object.entries(rec).map(([value, label]) => ({ value, label }));
const uid = () => Math.random().toString(36).slice(2, 10);

export function ResultBadge({ d, participants }: { d: Decision; participants: Voter[] }) {
  const r = decisionResult(d, participants);
  return <Badge label={RESULT[r]} cls={RESULT_CLS[r]} />;
}

/** "3 a favor · 1 en contra · …" para la pestaña y el acta. */
export function tallyLine(d: Decision, participants: Voter[]) {
  const t = tally(d, participants);
  return [
    `${t.favor} a favor`, `${t.contra} en contra`, `${t.abstencion} abstención`,
    t.pending ? `${t.pending} sin votar` : "",
    t.conflicts ? `${t.conflicts} se apartan` : "",
    `quórum ${t.present}/${t.eligible} (mín. ${d.quorumPct} %)`,
  ].filter(Boolean).join(" · ");
}

export function DecisionsTab({ list, onChange, participants, agenda, ro }: {
  list: Decision[]; onChange: (v: Decision[]) => void; participants: Voter[]; agenda: AgendaRef[]; ro: boolean;
}) {
  const upd = (i: number, patch: Partial<Decision>) => onChange(list.map((d, j) => (j === i ? { ...d, ...patch } : d)));
  const voters = participants.filter(canVote);
  const blank = (): Decision => ({ id: uid(), topic: "", proposal: "", agendaId: null, voting: false, majority: "SIMPLE", quorumPct: 50, status: "PENDIENTE", votes: {} });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-[#64748B]">
          Cada decisión se cierra directo o por votación. Votan todos los participantes menos los invitados; el quórum se calcula con la asistencia.
        </p>
        {!ro && <button className={btnPrimary} onClick={() => onChange([...list, blank()])}><MdAdd size={16} />Decisión</button>}
      </div>
      {list.length === 0 && <p className="py-6 text-center text-sm text-[#94A3B8]">Sin decisiones.</p>}

      {list.map((d, i) => {
        const t = tally(d, participants);
        const setVote = (k: string, v: Vote) => {
          const votes = { ...d.votes };
          if (votes[k] === v) delete votes[k];
          else votes[k] = v;
          upd(i, { votes });
        };
        return (
          <div key={d.id} className="rounded-xl border border-[#E2E8F0] p-3 sm:p-4">
            <div className="flex items-start gap-2">
              <span className="mt-2 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-[#0C535B] text-xs font-black text-white">{i + 1}</span>
              <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-[1fr_220px]">
                <input aria-label={`Tema de la decisión ${i + 1}`} className={`${inputCls} font-bold`} value={d.topic} disabled={ro} maxLength={300} placeholder="Tema (ej. Compra de molde nuevo)" onChange={(e) => upd(i, { topic: e.target.value })} />
                <SimpleSelect value={d.agendaId ?? ""} placeholder="Punto del orden del día" disabled={ro} portal
                  options={[{ value: "", label: "Sin punto" }, ...agenda.map((a, j) => ({ value: a.id, label: `${j + 1}. ${a.title || "Sin título"}` }))]}
                  onChange={(v) => upd(i, { agendaId: v || null })} />
                <textarea aria-label={`Propuesta de la decisión ${i + 1}`} rows={2} className={`${inputCls} sm:col-span-2`} value={d.proposal} disabled={ro} maxLength={3000} placeholder="Propuesta que se decide" onChange={(e) => upd(i, { proposal: e.target.value })} />
              </div>
              {!ro && <button className="mt-1 rounded-lg p-1.5 text-[#94A3B8] hover:bg-[#FEE2E2] hover:text-[#B91C1C]" onClick={() => onChange(list.filter((_, j) => j !== i))} aria-label={`Quitar decisión ${i + 1}`}><MdClose size={16} /></button>}
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-3 sm:pl-8">
              <button type="button" disabled={ro} aria-pressed={d.voting} onClick={() => upd(i, { voting: !d.voting })}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-bold transition disabled:opacity-60 ${d.voting ? "border-[#0C535B] bg-[#0C535B] text-white" : "border-[#E2E8F0] text-[#475569] hover:bg-[#F1F5F9]"}`}>
                <MdHowToVote size={15} />{d.voting ? "Por votación" : "Someter a votación"}
              </button>
              {!d.voting && (
                <div className="w-44"><SimpleSelect value={d.status} options={opts(DIRECT_STATUS)} disabled={ro} portal onChange={(v) => upd(i, { status: v as DirectStatus })} /></div>
              )}
              <ResultBadge d={d} participants={participants} />
            </div>

            {d.voting && (
              <div className="mt-3 space-y-3 rounded-xl bg-[#F8FAFC] p-3 sm:ml-8">
                <div className="grid gap-2 sm:grid-cols-[1fr_140px]">
                  <div>
                    <span className={labelCls}>Mayoría requerida</span>
                    <SimpleSelect value={d.majority} options={opts(MAJORITY)} disabled={ro} portal onChange={(v) => upd(i, { majority: v as Majority })} />
                  </div>
                  <div>
                    <label className={labelCls} htmlFor={`q-${d.id}`}>Quórum mínimo (%)</label>
                    <input id={`q-${d.id}`} type="number" min={0} max={100} className={inputCls} value={d.quorumPct} disabled={ro}
                      onChange={(e) => upd(i, { quorumPct: Math.min(100, Math.max(0, Math.round(Number(e.target.value) || 0))) })} />
                  </div>
                </div>

                {voters.length === 0 ? (
                  <p className="text-sm text-[#B45309]">No hay votantes: agrega participantes (los invitados no votan).</p>
                ) : (
                  <ul className="divide-y divide-[#E2E8F0] rounded-lg border border-[#E2E8F0] bg-white">
                    {voters.map((p) => {
                      const k = voterKey(p);
                      return (
                        <li key={k} className="flex flex-wrap items-center gap-2 px-3 py-2">
                          <span className="min-w-0 flex-1 text-sm">
                            <span className="font-bold text-[#1A1A1A]">{p.name}</span>
                            {p.attendance !== "ASISTIO" && <span className="text-xs text-[#B45309]"> · sin asistencia marcada</span>}
                          </span>
                          <div className="grid w-full grid-cols-2 gap-1 sm:flex sm:w-auto" role="group" aria-label={`Voto de ${p.name}`}>
                            {(Object.keys(VOTE) as Vote[]).map((v) => (
                              <button key={v} type="button" disabled={ro} aria-pressed={d.votes[k] === v} onClick={() => setVote(k, v)}
                                className={`rounded-lg border px-2.5 py-1.5 text-xs font-bold transition disabled:opacity-60 ${d.votes[k] === v ? VOTE_ON[v] : "border-[#E2E8F0] bg-white text-[#475569] hover:bg-[#F1F5F9]"}`}>
                                {VOTE[v]}
                              </button>
                            ))}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
                <p className="text-xs text-[#64748B]" aria-live="polite">
                  {tallyLine(d, participants)}
                  {!t.quorumOk && t.eligible > 0 && " · marca la asistencia en Participantes o registra los votos"}
                </p>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
