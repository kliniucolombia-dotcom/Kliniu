"use client";
import { useState } from "react";
import { MdAutoAwesome, MdCheck, MdClose, MdGraphicEq, MdMic, MdUploadFile, MdWarningAmber } from "react-icons/md";
import { SimpleSelect } from "../../_components/simple-select";
import { Badge, btnGhost, btnPrimary, inputCls, labelCls } from "../../_components/ops-ui";
import { PRIORITY } from "../shared";
import type { Suggestion } from "@/lib/meetings-ai-verify";
import { AUDIO_ACCEPT, type MeetingDoc } from "./docs-tab";

export type { Suggestion };
export type AiSuggestions = {
  generatedAt: string; model: string; summary: string; topics: string[]; risks: string[]; openQuestions: string[]; items: Suggestion[];
};
type Staff = { id: string; fullName: string; email: string };
type TaskForm = { title: string; assigneeId: string; dueDate: string; priority: string };

const MIN = 200;
const MAX = 200_000;
const KIND: Record<Suggestion["kind"], string> = { task: "Tareas", commitment: "Compromisos", decision: "Decisiones", conclusion: "Conclusiones" };
const CERT_CLS: Record<string, string> = {
  confirmado: "bg-[#DCFCE7] text-[#15803D]",
  propuesta: "bg-[#DBEAFE] text-[#1D4ED8]",
  "pendiente de validación": "bg-[#FEF3C7] text-[#B45309]",
};

/** .vtt/.srt → solo el texto hablado (sin numeración, tiempos ni cabecera). */
export function cleanCaptions(raw: string) {
  return raw
    .split(/\r?\n/)
    .filter((l) => !/^WEBVTT/.test(l) && !/-->/.test(l) && !/^\d+$/.test(l.trim()) && !/^(NOTE|STYLE)\b/.test(l))
    .map((l) => l.replace(/<[^>]+>/g, "").trim())
    .filter(Boolean)
    .join("\n");
}

/** Responsable sugerido → persona de kliniu cuyo nombre contiene todas las palabras dichas ("María" → "María Gómez"). */
function matchStaff(owner: string, staff: Staff[]) {
  const norm = (x: string) => x.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const words = norm(owner).split(/\s+/).filter((w) => w.length > 2);
  if (!words.length) return "";
  const hits = staff.filter((s) => words.every((w) => norm(s.fullName).includes(w)));
  return hits.length === 1 ? hits[0].id : "";
}

export function IaTab({ transcript, onTranscript, summary, onSummary, ai, staff, ro, dirty, busy, onSummarize, onResolve, onCreateTask, recordings, audioStatus, onUploadRecording, onTranscribe }: {
  transcript: string; onTranscript: (v: string) => void;
  /** Grabaciones ya subidas (documentos de audio) y estado del proceso en curso ("Subiendo…", "Transcribiendo…"). */
  recordings: MeetingDoc[]; audioStatus: string | null;
  onUploadRecording: (f: File) => void; onTranscribe: (d: MeetingDoc) => void;
  summary: string; onSummary: (v: string) => void;
  ai: AiSuggestions | null; staff: Staff[]; ro: boolean; dirty: boolean; busy: boolean;
  onSummarize: () => void;
  onResolve: (s: Suggestion, state: "accepted" | "dismissed", text?: string) => void;
  onCreateTask: (s: Suggestion, t: TaskForm) => Promise<boolean>;
}) {
  const [taskFor, setTaskFor] = useState<{ id: string; form: TaskForm } | null>(null);
  const [fileErr, setFileErr] = useState<string | null>(null);

  async function readFile(f: File | undefined) {
    if (!f) return;
    setFileErr(null);
    if (!/\.(txt|vtt|srt)$/i.test(f.name)) { setFileErr("Usa un archivo .txt, .vtt o .srt"); return; }
    if (f.size > 2 * 1024 * 1024) { setFileErr("El archivo es muy grande (máx. 2 MB de texto)"); return; }
    const raw = await f.text();
    const text = /\.(vtt|srt)$/i.test(f.name) ? cleanCaptions(raw) : raw;
    if (text.length > MAX) { setFileErr("La transcripción supera los 200.000 caracteres"); return; }
    onTranscript(text);
  }

  const canRun = !ro && !dirty && !busy && transcript.trim().length >= MIN;
  const locked = ro || dirty || busy;
  const groups = (Object.keys(KIND) as Suggestion["kind"][]).map((k) => ({ k, items: ai?.items.filter((i) => i.kind === k) ?? [] })).filter((g) => g.items.length);

  const audioLocked = locked || !!audioStatus;

  return (
    <div className="space-y-6">
      {!ro && (
        <section className="rounded-2xl border border-[#CFE8EA] bg-[#F0FAFB] p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="inline-flex items-center gap-1.5 text-sm font-black text-[#0C535B]"><MdMic size={17} />Grabación de la reunión</p>
              <p className="mt-0.5 text-xs text-[#64748B]">mp3, m4a, ogg, wav o webm · hasta 50 MB (≈ 1 h en calidad de voz) · se guarda en Documentos</p>
            </div>
            <label className={`${btnPrimary} cursor-pointer ${audioLocked ? "pointer-events-none opacity-50" : ""}`}>
              <MdUploadFile size={16} />Subir y transcribir
              <input type="file" accept={AUDIO_ACCEPT} className="sr-only" aria-label="Subir grabación" disabled={audioLocked}
                onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) onUploadRecording(f); }} />
            </label>
          </div>
          {audioStatus && <p role="status" className="mt-3 text-sm font-bold text-[#0C535B]">{audioStatus}</p>}
          {dirty && <p className="mt-2 text-xs font-bold text-[#B45309]">Guarda los cambios antes de transcribir</p>}
          {recordings.length > 0 && (
            <ul className="mt-3 space-y-1.5">
              {recordings.map((d) => (
                <li key={d.id} className="flex items-center gap-2 rounded-xl bg-white px-3 py-2">
                  <MdGraphicEq size={18} className="shrink-0 text-[#27B1B8]" />
                  <span className="min-w-0 flex-1 truncate text-sm font-bold text-[#1A1A1A]">{d.name}</span>
                  <button className="text-xs font-bold text-[#0C535B] hover:underline disabled:opacity-50" disabled={audioLocked} onClick={() => onTranscribe(d)}>Transcribir</button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <section>
        <div className="mb-1 flex flex-wrap items-end justify-between gap-2">
          <label className={labelCls} htmlFor="m-transcript">Transcripción</label>
          {!ro && (
            <label className={`${btnGhost} cursor-pointer`}>
              <MdUploadFile size={16} />Subir .txt / .vtt / .srt
              <input type="file" accept=".txt,.vtt,.srt,text/plain,text/vtt" className="sr-only" onChange={(e) => { void readFile(e.target.files?.[0]); e.target.value = ""; }} />
            </label>
          )}
        </div>
        <textarea id="m-transcript" rows={10} className={`${inputCls} font-mono text-xs`} value={transcript} disabled={ro} maxLength={MAX}
          placeholder="Pega aquí la transcripción de Meet, Teams o Zoom…" onChange={(e) => onTranscript(e.target.value)} />
        <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-xs text-[#94A3B8]">
          <span>{transcript.length.toLocaleString("es-CO")} / 200.000 caracteres</span>
          {fileErr && <span className="font-bold text-[#B91C1C]">{fileErr}</span>}
        </div>
        {!ro && (
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <button className={btnPrimary} onClick={onSummarize} disabled={!canRun}><MdAutoAwesome size={16} />{busy ? "Procesando…" : ai ? "Volver a resumir con IA" : "Hacer resumen con IA"}</button>
            {dirty && <span className="text-xs font-bold text-[#B45309]">Guarda los cambios antes de usar la IA</span>}
            {!dirty && transcript.trim().length < MIN && <span className="text-xs text-[#94A3B8]">Mínimo 200 caracteres</span>}
          </div>
        )}
        <p className="mt-2 text-xs text-[#94A3B8]">La IA no decide: propone con su grado de certeza y una cita de la transcripción. Si la cita no aparece en el texto, la sugerencia queda como pendiente de validación.</p>
      </section>

      <section>
        <div className="mb-1 flex flex-wrap items-end justify-between gap-2">
          <label className={labelCls} htmlFor="m-summary">Resumen ejecutivo (sale en el acta)</label>
          {!ro && ai?.summary && ai.summary !== summary && (
            <button className="text-xs font-bold text-[#0C535B] hover:underline" onClick={() => onSummary(ai.summary)}>Usar el resumen de la IA</button>
          )}
        </div>
        <textarea id="m-summary" rows={5} className={inputCls} value={summary} disabled={ro} maxLength={10_000} onChange={(e) => onSummary(e.target.value)} />
      </section>

      {ai && (
        <section className="space-y-5">
          <p className="text-xs text-[#94A3B8]">Generado el {new Date(ai.generatedAt).toLocaleString("es-CO", { timeZone: "America/Bogota", dateStyle: "medium", timeStyle: "short" })} · {ai.model}</p>
          {groups.length === 0 && <p className="text-sm text-[#94A3B8]">La IA no encontró tareas, decisiones ni conclusiones explícitas.</p>}
          {groups.map(({ k, items }) => (
            <div key={k}>
              <h3 className="mb-2 text-sm font-black text-[#0C535B]">{KIND[k]}</h3>
              <div className="space-y-2">
                {items.map((it) => (
                  <div key={it.id} className={`rounded-xl border p-3 ${it.state === "pending" ? "border-[#E2E8F0]" : "border-[#F1F5F9] bg-[#F8FAFC] opacity-70"}`}>
                    <div className="flex flex-wrap items-start gap-2">
                      <p className="min-w-0 flex-1 text-sm font-bold text-[#1A1A1A]">{it.text}</p>
                      <Badge label={it.certainty} cls={CERT_CLS[it.certainty]} />
                      {it.state !== "pending" && <Badge label={it.state === "accepted" ? "Aceptada" : "Descartada"} cls={it.state === "accepted" ? "bg-[#DCFCE7] text-[#15803D]" : "bg-[#F1F5F9] text-[#64748B]"} />}
                    </div>
                    {(it.owner || it.due) && <p className="mt-1 text-xs text-[#64748B]">{it.owner && `Responsable: ${it.owner}`}{it.owner && it.due && " · "}{it.due && `Fecha: ${it.due}`}</p>}
                    {it.evidence && (
                      <blockquote className="mt-2 border-l-2 border-[#CFE8EA] pl-2 text-xs italic text-[#475569]">«{it.evidence}»</blockquote>
                    )}
                    {!it.verified && (
                      <p className="mt-1 inline-flex items-center gap-1 text-xs font-bold text-[#B45309]"><MdWarningAmber size={14} />La cita no aparece en la transcripción: verifícala antes de aceptar.</p>
                    )}
                    {it.state === "pending" && !ro && (
                      taskFor?.id === it.id ? (
                        <div className="mt-3 grid gap-2 rounded-xl bg-[#F0FAFB] p-3 sm:grid-cols-2 lg:grid-cols-[1fr_200px_150px_120px]">
                          <input aria-label="Título de la tarea" className={inputCls} value={taskFor.form.title} maxLength={300} onChange={(e) => setTaskFor({ ...taskFor, form: { ...taskFor.form, title: e.target.value } })} />
                          <SimpleSelect value={taskFor.form.assigneeId} placeholder="Responsable" searchable portal onChange={(v) => setTaskFor({ ...taskFor, form: { ...taskFor.form, assigneeId: v } })}
                            options={staff.map((s) => ({ value: s.id, label: s.fullName, search: `${s.fullName} ${s.email}` }))} />
                          <input aria-label="Fecha límite de la tarea" type="date" className={inputCls} value={taskFor.form.dueDate} onChange={(e) => setTaskFor({ ...taskFor, form: { ...taskFor.form, dueDate: e.target.value } })} />
                          <SimpleSelect value={taskFor.form.priority} options={Object.entries(PRIORITY).map(([value, label]) => ({ value, label }))} portal onChange={(v) => setTaskFor({ ...taskFor, form: { ...taskFor.form, priority: v } })} />
                          <div className="flex gap-2 sm:col-span-2 lg:col-span-4 lg:justify-end">
                            <button className={btnGhost} onClick={() => setTaskFor(null)}>Cancelar</button>
                            <button className={btnPrimary} disabled={locked || !taskFor.form.title.trim() || !taskFor.form.assigneeId}
                              onClick={async () => { if (await onCreateTask(it, taskFor.form)) setTaskFor(null); }}><MdCheck size={16} />Crear tarea</button>
                          </div>
                        </div>
                      ) : (
                        <div className="mt-3 flex flex-wrap gap-2">
                          {it.kind === "task" || it.kind === "commitment" ? (
                            <button className={btnPrimary} disabled={locked}
                              onClick={() => setTaskFor({ id: it.id, form: { title: it.text, assigneeId: matchStaff(it.owner, staff), dueDate: it.due, priority: "MEDIUM" } })}>
                              <MdCheck size={16} />Crear tarea
                            </button>
                          ) : (
                            <button className={btnPrimary} disabled={locked} onClick={() => onResolve(it, "accepted")}><MdCheck size={16} />Agregar a conclusiones</button>
                          )}
                          <button className={btnGhost} disabled={locked} onClick={() => onResolve(it, "dismissed")}><MdClose size={16} />Descartar</button>
                        </div>
                      )
                    )}
                  </div>
                ))}
              </div>
            </div>
          ))}
          {[["Temas tratados", ai.topics], ["Riesgos", ai.risks], ["Preguntas abiertas", ai.openQuestions]].map(([title, list]) =>
            (list as string[]).length ? (
              <div key={title as string}>
                <h3 className="mb-1 text-sm font-black text-[#0C535B]">{title as string}</h3>
                <ul className="list-disc space-y-0.5 pl-5 text-sm text-[#475569]">{(list as string[]).map((x, i) => <li key={i}>{x}</li>)}</ul>
              </div>
            ) : null,
          )}
        </section>
      )}
    </div>
  );
}
