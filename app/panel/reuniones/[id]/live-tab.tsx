"use client";
import { useEffect, useRef, useState } from "react";
import { MdCheckCircle, MdFiberManualRecord, MdHowToVote, MdMic, MdMicOff, MdStop, MdTaskAlt, MdTimer, MdAddTask } from "react-icons/md";
import { useConfirm } from "@/app/components/confirm-dialog";
import { SimpleSelect } from "../../_components/simple-select";
import { btnGhost, btnPrimary, inputCls, labelCls } from "../../_components/ops-ui";
import { AGENDA_STATUS } from "../shared";
import type { Decision } from "@/lib/meetings-votes";

/**
 * Fase 3.4 — pantalla para usar MIENTRAS ocurre la reunión: cronómetro, punto actual con sus notas,
 * dictado (Web Speech del navegador), captura rápida y grabación (MediaRecorder → documento → 3.1).
 * Se mantiene montada aunque se cambie de pestaña para no cortar la grabación ni el dictado.
 */

type AgendaItem = { id: string; title: string; ownerName: string | null; minutes: number | null; notes: string | null; status: string };
type Staff = { id: string; fullName: string; email: string };
export type LiveDraft = { agenda: AgendaItem[]; decisions: Decision[]; conclusions: { id: string; text: string }[] };

// Web Speech no está en lib.dom de TS.
type SpeechAlt = { transcript: string };
type SpeechResult = { isFinal: boolean; 0: SpeechAlt };
type SpeechEvent = { resultIndex: number; results: ArrayLike<SpeechResult> };
type Recognition = {
  lang: string; continuous: boolean; interimResults: boolean;
  onresult: ((e: SpeechEvent) => void) | null; onend: (() => void) | null; onerror: ((e: { error: string }) => void) | null;
  start: () => void; stop: () => void;
};
const speechCtor = () =>
  typeof window === "undefined" ? undefined
  : ((window as unknown as Record<string, unknown>).SpeechRecognition ?? (window as unknown as Record<string, unknown>).webkitSpeechRecognition) as (new () => Recognition) | undefined;

const uid = () => Math.random().toString(36).slice(2, 10);
const clock = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  return `${h ? `${h}:` : ""}${String(Math.floor((s % 3600) / 60)).padStart(h ? 2 : 1, "0")}:${String(s % 60).padStart(2, "0")}`;
};
const sentence = (t: string) => {
  const s = t.trim();
  return s ? `${s.charAt(0).toUpperCase()}${s.slice(1)}${/[.!?]$/.test(s) ? "" : "."}` : "";
};
const MB = 1024 * 1024;

export function LiveTab({ meetingId, draft, patch, staff, busy, saving, onAddTask, onRecorded, onError }: {
  meetingId: string;
  draft: LiveDraft;
  patch: (fn: (d: LiveDraft) => LiveDraft) => void;
  staff: Staff[];
  busy: boolean;
  saving: string;
  onAddTask: (t: { title: string; assigneeId: string; dueDate: string; priority: string }) => Promise<boolean>;
  onRecorded: (f: File) => void;
  onError: (msg: string) => void;
}) {
  const confirm = useConfirm();
  const [current, setCurrent] = useState<string | null>(draft.agenda[0]?.id ?? null);
  const [now, setNow] = useState(() => Date.now());
  const key = `meeting-live-start:${meetingId}`;
  // Se monta solo en el cliente (la reunión se carga con fetch), así que leer localStorage aquí es seguro.
  const [startedAt, setStartedAt] = useState<number | null>(() => {
    try { return Number(localStorage.getItem(key)) || null; } catch { return null; }
  });
  const [capture, setCapture] = useState("");
  const [assignee, setAssignee] = useState("");
  const [interim, setInterim] = useState("");
  const [listening, setListening] = useState(false);
  const [rec, setRec] = useState<{ since: number; bytes: number } | null>(null);
  const recog = useRef<Recognition | null>(null);
  const wantListen = useRef(false);
  const recorder = useRef<MediaRecorder | null>(null);
  const consented = useRef(false);
  const currentRef = useRef(current);

  useEffect(() => {
    if (!startedAt && !rec) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [startedAt, rec]);
  // Si se borra el punto actual, se pasa al primero.
  const item = draft.agenda.find((a) => a.id === current) ?? draft.agenda[0] ?? null;
  // El dictado escribe en el punto seleccionado en el momento en que llega cada frase.
  useEffect(() => { currentRef.current = item?.id ?? null; }, [item?.id]);

  // Avisa antes de cerrar la página con la grabación en curso.
  useEffect(() => {
    if (!rec) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [rec]);
  // Al desmontar (salir de la reunión) se apaga todo.
  useEffect(() => () => {
    wantListen.current = false;
    recog.current?.stop();
    if (recorder.current?.state === "recording") recorder.current.stop();
  }, []);

  function start() {
    const t = Date.now();
    setStartedAt(t);
    try { localStorage.setItem(key, String(t)); } catch { /* opcional */ }
  }

  async function askConsent() {
    if (consented.current) return true;
    const ok = await confirm({
      title: "Avisa a los participantes",
      message: "Vas a usar el micrófono. Antes de dictar o grabar, avisa a todos que la reunión se está registrando y confirma que están de acuerdo.",
      confirmLabel: "Ya avisé, continuar",
    });
    consented.current = ok;
    return ok;
  }

  const appendNotes = (id: string, text: string) =>
    patch((d) => ({ ...d, agenda: d.agenda.map((a) => (a.id === id ? { ...a, notes: [a.notes?.trim(), text].filter(Boolean).join(" ").slice(0, 5000) } : a)) }));

  async function toggleDictation() {
    if (listening) { wantListen.current = false; recog.current?.stop(); return; }
    const Ctor = speechCtor();
    if (!Ctor) { onError("Este navegador no permite dictado. Usa Chrome, Edge o Safari."); return; }
    if (!item) { onError("Agrega un punto al orden del día para dictar sus notas"); return; }
    if (!(await askConsent())) return;
    const r = new Ctor();
    r.lang = "es-CO";
    r.continuous = true;
    r.interimResults = true;
    r.onresult = (e) => {
      let partial = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i];
        const txt = res[0].transcript;
        // Cada frase va a las notas del punto que esté seleccionado EN ESE MOMENTO.
        if (res.isFinal) { const id = currentRef.current ?? item.id; const s = sentence(txt); if (s) appendNotes(id, s); } else partial += txt;
      }
      setInterim(partial);
    };
    r.onerror = (e) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") { wantListen.current = false; onError("Permite el micrófono en el navegador para dictar"); }
    };
    // Chrome corta tras un silencio: se reanuda solo mientras el dictado siga encendido.
    r.onend = () => {
      setInterim("");
      if (wantListen.current) { try { r.start(); return; } catch { /* sigue abajo */ } }
      setListening(false);
    };
    recog.current = r;
    wantListen.current = true;
    r.start();
    setListening(true);
  }

  async function toggleRecording() {
    if (recorder.current?.state === "recording") { recorder.current.stop(); return; }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") { onError("Este navegador no permite grabar audio"); return; }
    if (!(await askConsent())) return;
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch {
      onError("Permite el micrófono en el navegador para grabar");
      return;
    }
    const type = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"].find((t) => MediaRecorder.isTypeSupported(t));
    // 32 kbps: una hora ≈ 14 MB (el límite es 50 MB ≈ 3,5 h).
    const mr = new MediaRecorder(stream, { ...(type ? { mimeType: type } : {}), audioBitsPerSecond: 32_000 });
    const chunks: Blob[] = [];
    let bytes = 0;
    mr.ondataavailable = (e) => {
      if (!e.data.size) return;
      chunks.push(e.data);
      bytes += e.data.size;
      setRec((r) => (r ? { ...r, bytes } : r));
      if (bytes > 48 * MB && mr.state === "recording") mr.stop(); // corta antes del límite de subida
    };
    mr.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      setRec(null);
      recorder.current = null;
      const base = (mr.mimeType || "audio/webm").split(";")[0];
      const stamp = new Date().toLocaleString("sv-SE", { timeZone: "America/Bogota" }).slice(0, 16).replace(/[-: ]/g, "");
      if (bytes) onRecorded(new File(chunks, `grabacion-${stamp}.${base.endsWith("mp4") ? "m4a" : "webm"}`, { type: base === "audio/mp4" ? "audio/mp4" : base }));
    };
    mr.start(10_000);
    recorder.current = mr;
    setRec({ since: Date.now(), bytes: 0 });
    if (!startedAt) start();
  }

  function addDecision() {
    const topic = capture.trim();
    if (!topic) return;
    patch((d) => ({ ...d, decisions: [...d.decisions, { id: uid(), topic, proposal: "", agendaId: item?.id ?? null, voting: false, majority: "SIMPLE", quorumPct: 50, status: "PENDIENTE", votes: {} }] }));
    setCapture("");
  }
  function addConclusion() {
    const text = capture.trim();
    if (!text) return;
    patch((d) => ({ ...d, conclusions: [...d.conclusions, { id: uid(), text }] }));
    setCapture("");
  }
  async function addTask() {
    if (!capture.trim() || !assignee) return;
    if (await onAddTask({ title: capture.trim(), assigneeId: assignee, dueDate: "", priority: "MEDIUM" })) { setCapture(""); setAssignee(""); }
  }

  const done = draft.agenda.filter((a) => a.status === "TRATADO").length;

  return (
    <div className="space-y-4">
      {/* Barra: cronómetro, dictado, grabación, guardado */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl bg-[#0C535B] p-3 text-white">
        <span className="inline-flex items-center gap-1.5 text-lg font-black tabular-nums" aria-label="Tiempo de reunión"><MdTimer size={20} />{startedAt ? clock(now - startedAt) : "0:00"}</span>
        {!startedAt && <button className="rounded-xl bg-white px-3 py-1.5 text-sm font-bold text-[#0C535B]" onClick={start}>Iniciar reunión</button>}
        <span className="text-xs text-white/70">{done}/{draft.agenda.length} puntos tratados</span>
        <span className="ml-auto text-xs text-white/70" aria-live="polite">{saving}</span>
        <button type="button" aria-pressed={listening} onClick={() => void toggleDictation()}
          className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-sm font-bold ${listening ? "bg-[#27B1B8] text-[#002A2E]" : "bg-white/10 hover:bg-white/20"}`}>
          {listening ? <MdMicOff size={16} /> : <MdMic size={16} />}{listening ? "Detener dictado" : "Dictar"}
        </button>
        <button type="button" aria-pressed={!!rec} onClick={() => void toggleRecording()} disabled={busy && !rec}
          className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-sm font-bold disabled:opacity-50 ${rec ? "bg-[#DC2626] text-white" : "bg-white/10 hover:bg-white/20"}`}>
          {rec ? <MdStop size={16} /> : <MdFiberManualRecord size={16} className="text-[#F87171]" />}
          {rec ? `Detener grabación · ${clock(now - rec.since)} · ${(rec.bytes / MB).toFixed(1)} MB` : "Grabar"}
        </button>
      </div>

      <div className="grid gap-4 lg:grid-cols-[280px_minmax(0,1fr)]">
        {/* Orden del día */}
        <nav aria-label="Orden del día" className="space-y-1">
          {draft.agenda.length === 0 && <p className="text-sm text-[#94A3B8]">Sin puntos. Agrégalos en «Orden del día».</p>}
          {draft.agenda.map((a, i) => (
            <button key={a.id} type="button" onClick={() => setCurrent(a.id)} aria-current={item?.id === a.id ? "step" : undefined}
              className={`flex w-full items-start gap-2 rounded-xl border p-2.5 text-left text-sm ${item?.id === a.id ? "border-[#27B1B8] bg-[#F0FAFB]" : "border-[#E2E8F0] hover:bg-[#F8FAFC]"}`}>
              <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-full text-xs font-black ${a.status === "TRATADO" ? "bg-[#15803D] text-white" : "bg-[#0C535B] text-white"}`}>
                {a.status === "TRATADO" ? <MdCheckCircle size={14} /> : i + 1}
              </span>
              <span className="min-w-0">
                <span className="block font-bold text-[#1A1A1A]">{a.title || "Sin título"}</span>
                <span className="text-xs text-[#64748B]">{AGENDA_STATUS[a.status]}{a.minutes ? ` · ${a.minutes} min` : ""}{a.ownerName ? ` · ${a.ownerName}` : ""}</span>
              </span>
            </button>
          ))}
        </nav>

        {/* Punto actual */}
        <div className="min-w-0 space-y-3">
          {item ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-black text-[#1A1A1A]">{draft.agenda.indexOf(item) + 1}. {item.title || "Sin título"}</h2>
                <button className={btnGhost} onClick={() => patch((d) => ({ ...d, agenda: d.agenda.map((a) => (a.id === item.id ? { ...a, status: a.status === "TRATADO" ? "PENDIENTE" : "TRATADO" } : a)) }))}>
                  <MdCheckCircle size={16} />{item.status === "TRATADO" ? "Marcar pendiente" : "Marcar tratado"}
                </button>
              </div>
              <label className="sr-only" htmlFor="live-notes">Notas del punto</label>
              <textarea id="live-notes" rows={10} className={inputCls} maxLength={5000} value={item.notes ?? ""} placeholder="Lo que se dice en este punto. Escribe o usa «Dictar»."
                onChange={(e) => { const v = e.target.value; patch((d) => ({ ...d, agenda: d.agenda.map((a) => (a.id === item.id ? { ...a, notes: v || null } : a)) })); }} />
              {listening && <p className="text-xs text-[#0C535B]" aria-live="polite"><MdMic size={13} className="mr-1 inline" />Escuchando… {interim}</p>}
            </>
          ) : <p className="text-sm text-[#94A3B8]">Elige un punto del orden del día.</p>}

          {/* Captura rápida */}
          <div className="rounded-xl border border-[#CFE8EA] bg-[#F0FAFB] p-3">
            <label className={labelCls} htmlFor="live-capture">Captura rápida</label>
            <input id="live-capture" className={inputCls} value={capture} maxLength={300} placeholder="Ej: Camila envía la propuesta el viernes"
              onChange={(e) => setCapture(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }} />
            <div className="mt-2 grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto_auto_auto]">
              <SimpleSelect value={assignee} placeholder="Responsable (para tarea)" searchable portal onChange={setAssignee}
                options={staff.map((s) => ({ value: s.id, label: s.fullName, search: `${s.fullName} ${s.email}` }))} />
              <button className={btnPrimary} onClick={() => void addTask()} disabled={busy || !capture.trim() || !assignee}><MdAddTask size={16} />Tarea</button>
              <button className={btnGhost} onClick={addDecision} disabled={!capture.trim()}><MdHowToVote size={16} />Decisión</button>
              <button className={btnGhost} onClick={addConclusion} disabled={!capture.trim()}><MdTaskAlt size={16} />Conclusión</button>
            </div>
            <p className="mt-2 text-xs text-[#64748B]">La tarea se crea en Tareas con su responsable; la decisión queda en el punto actual (la votas en «Decisiones»).</p>
          </div>
        </div>
      </div>
    </div>
  );
}
