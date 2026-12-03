"use client";
import { use, useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  MdAdd, MdArrowBack, MdArrowDownward, MdArrowUpward, MdChecklist, MdClose, MdContentPaste, MdDelete, MdDescription,
  MdEventNote, MdEvent, MdForwardToInbox, MdGroups, MdInfoOutline, MdLock, MdPrint, MdSave, MdTaskAlt, MdVerified, MdAutoAwesome, MdAttachFile, MdDraw, MdHowToVote, MdMic,
} from "react-icons/md";
import { useConfirm } from "@/app/components/confirm-dialog";
import { SimpleSelect } from "../../_components/simple-select";
import { Badge, Modal, Tabs, btnGhost, btnPrimary, fmtDate, fmtDateTime, inputCls, labelCls } from "../../_components/ops-ui";
import { SignaturePad } from "../../mantenimiento/signature-pad";
import { IaTab, type AiSuggestions, type Suggestion } from "./ia-tab";
import { DocsTab, isAudioFile, uploadMeetingFile, type MeetingDoc } from "./docs-tab";
import { DecisionsTab, ResultBadge, tallyLine } from "./decisions-tab";
import { LiveTab, type LiveDraft } from "./live-tab";
import { OPEN_RESULTS, RESULT, decisionResult, type Decision } from "@/lib/meetings-votes";
import {
  AGENDA_STATUS, ATTENDANCE, MODALITY, PRIORITY, ROLE, STATUS, TASK_STATUS, actaNumber, civil, fmtTime, longDate, type MeetingStatus,
} from "../shared";

type AgendaItem = { id: string; title: string; ownerName: string | null; minutes: number | null; notes: string | null; status: string };
type Conclusion = { id: string; text: string };
type Participant = { userId: string | null; name: string; company: string | null; email: string | null; role: string; attendance: string };
type Task = { id: string; title: string; status: string; priority: string; dueDate: string | null; assignees: { user: { id: string; fullName: string } }[] };
type Signature = { id: string; role: string; signatureData: string; contentHash: string; signedAt: string; userId: string; user: { fullName: string } };
type Signer = { role: string; userId: string; name: string };
type Meeting = {
  id: string; number: number; title: string; templateName: string | null; date: string; startTime: string | null; endTime: string | null;
  modality: string; location: string | null; link: string | null; status: MeetingStatus; agenda: AgendaItem[]; conclusions: Conclusion[]; decisions: Decision[];
  otherMatters: string | null; nextMeeting: string | null; updatedAt: string; approvedAt: string | null;
  createdBy: { fullName: string }; approvedBy: { fullName: string } | null; participants: Participant[]; tasks: Task[];
  transcript: string | null; executiveSummary: string | null; aiSuggestions: AiSuggestions | null; snapshotHash: string | null;
  documents: MeetingDoc[]; signatures: Signature[];
};
type Staff = { id: string; fullName: string; email: string };
type Draft = Pick<Meeting, "title" | "startTime" | "endTime" | "modality" | "location" | "link" | "agenda" | "conclusions" | "decisions" | "otherMatters" | "nextMeeting" | "participants" | "transcript" | "executiveSummary"> & { date: string };
type Tab = "envivo" | "datos" | "agenda" | "participantes" | "tareas" | "decisiones" | "conclusiones" | "ia" | "docs" | "acta";

const uid = () => Math.random().toString(36).slice(2, 10);
const toDraft = (m: Meeting): Draft => ({
  title: m.title, date: civil(m.date), startTime: m.startTime, endTime: m.endTime, modality: m.modality, location: m.location, link: m.link,
  agenda: m.agenda, conclusions: m.conclusions, decisions: m.decisions ?? [], otherMatters: m.otherMatters, nextMeeting: m.nextMeeting,
  transcript: m.transcript, executiveSummary: m.executiveSummary,
  participants: m.participants.map(({ userId, name, company, email, role, attendance }) => ({ userId, name, company, email, role, attendance })),
});
const opts = (rec: Record<string, string>) => Object.entries(rec).map(([value, label]) => ({ value, label }));

export default function ReunionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const confirm = useConfirm();
  const [meeting, setMeeting] = useState<Meeting | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saved, setSaved] = useState("");
  const [canEdit, setCanEdit] = useState(false);
  const [canDelete, setCanDelete] = useState(false);
  const [canApprove, setCanApprove] = useState(false);
  const [staff, setStaff] = useState<Staff[]>([]);
  const [signers, setSigners] = useState<Signer[]>([]);
  const [me, setMe] = useState("");
  const [signing, setSigning] = useState<Signer | null>(null);
  const [tab, setTab] = useState<Tab | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [busy, setBusy] = useState(false);
  const [audioStatus, setAudioStatus] = useState<string | null>(null);
  const [invitedAt, setInvitedAt] = useState<string | null>(null);
  const [alert, setAlert] = useState<{ type: "ok" | "err"; msg: string } | null>(null);
  const [liveSaving, setLiveSaving] = useState("");

  const apply = useCallback((m: Meeting) => {
    setMeeting(m);
    const d = toDraft(m);
    setDraft(d);
    setSaved(JSON.stringify(d));
  }, []);

  const load = useCallback(async () => {
    const r = await fetch(`/api/panel/reuniones/${id}`);
    if (r.status === 401) { router.push("/login"); return; }
    if (!r.ok) { setNotFound(true); return; }
    const j = await r.json();
    apply(j.meeting);
    setCanEdit(j.canEdit);
    setCanDelete(j.permission.canDelete && j.meeting.status !== "APPROVED");
    setCanApprove(j.canApprove);
    setStaff(j.staff);
    setSigners(j.signers);
    setMe(j.currentUserId);
    setInvitedAt(j.invitedAt);
    setTab((t) => t ?? (j.canEdit ? "datos" : "acta"));
  }, [id, router, apply]);
  useEffect(() => { const t = window.setTimeout(() => void load(), 0); return () => window.clearTimeout(t); }, [load]);
  useEffect(() => {
    if (!alert) return;
    const t = setTimeout(() => setAlert(null), 4000);
    return () => clearTimeout(t);
  }, [alert]);

  const dirty = !!draft && JSON.stringify(draft) !== saved;
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => (d ? { ...d, [k]: v } : d));

  async function send(method: "PATCH" | "POST" | "DELETE", url: string, body?: unknown) {
    setBusy(true);
    const r = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { setAlert({ type: "err", msg: j.error ?? "Error" }); return null; }
    return j;
  }

  /** Transcribe una grabación ya subida. Si la reunión ya tiene transcripción, pregunta antes de reemplazarla. */
  async function transcribe(doc: { id: string; name: string }) {
    if (draft?.transcript?.trim() && !(await confirm({ title: "Reemplazar transcripción", message: `La reunión ya tiene transcripción. ¿Reemplazarla por la de «${doc.name}»?`, confirmLabel: "Reemplazar", danger: true }))) return;
    setAudioStatus(`Transcribiendo «${doc.name}»… una hora de audio tarda entre 1 y 3 minutos, no cierres esta página.`);
    const j = await send("POST", `/api/panel/reuniones/${id}/transcribir`, { docId: doc.id, replace: true });
    setAudioStatus(null);
    if (j) { apply(j.meeting); setAlert({ type: "ok", msg: j.truncated ? "Transcripción lista (recortada a 200.000 caracteres)" : "Transcripción lista: ya puedes hacer el resumen con IA" }); }
  }

  async function uploadRecording(f: File) {
    if (!isAudioFile(f.type)) { setAlert({ type: "err", msg: "Ese archivo no es una grabación de audio" }); return; }
    setAudioStatus(`Subiendo «${f.name}»…`);
    try {
      const { meeting: m, docId } = await uploadMeetingFile(id, f);
      apply(m as Meeting);
      await transcribe({ id: docId, name: f.name });
    } catch (e) {
      setAlert({ type: "err", msg: e instanceof Error ? e.message : "Error al subir" });
    } finally {
      setAudioStatus(null);
    }
  }

  async function invite() {
    if (!meeting) return;
    const withEmail = meeting.participants.filter((p) => p.email?.trim());
    const verb = invitedAt ? "Reenviar la invitación actualizada" : "Enviar la invitación";
    if (!(await confirm({
      title: invitedAt ? "Reenviar invitación" : "Enviar invitación",
      message: `${verb} con el archivo de calendario a ${withEmail.length} participante${withEmail.length === 1 ? "" : "s"}: ${withEmail.map((p) => p.name).join(", ")}.`,
      confirmLabel: "Enviar",
    }))) return;
    const j = await send("POST", `/api/panel/reuniones/${id}/invitar`);
    if (!j) return;
    setInvitedAt(j.invitedAt);
    const extra = [j.failed.length ? `falló: ${j.failed.join(", ")}` : "", j.skipped.length ? `sin correo: ${j.skipped.join(", ")}` : ""].filter(Boolean).join(" · ");
    setAlert({ type: j.failed.length ? "err" : "ok", msg: `${j.kind === "update" ? "Actualización enviada" : "Invitación enviada"} a ${j.sent.length}${extra ? ` (${extra})` : ""}` });
  }

  async function save() {
    if (!draft) return false;
    const j = await send("PATCH", `/api/panel/reuniones/${id}`, draft);
    if (!j) return false;
    apply(j.meeting);
    setAlert({ type: "ok", msg: "Reunión guardada" });
    return true;
  }

  /** Guardado automático del modo en vivo: no reemplaza el borrador (lo escrito/dictado durante el envío se conserva). */
  async function autosave() {
    if (!draft) return true;
    const sent = draft;
    setLiveSaving("Guardando…");
    const r = await fetch(`/api/panel/reuniones/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(sent) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { setLiveSaving("No se pudo guardar"); setAlert({ type: "err", msg: j.error ?? "No se pudo guardar" }); return false; }
    setMeeting(j.meeting);
    setSaved(JSON.stringify(sent));
    setLiveSaving(`Guardado ${new Date().toLocaleTimeString("es-CO", { timeZone: "America/Bogota", hour: "numeric", minute: "2-digit" })}`);
    return true;
  }
  useEffect(() => {
    if (tab !== "envivo" || !dirty || !canEdit) return;
    const t = setTimeout(() => void autosave(), 3000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- se reprograma con cada cambio del borrador
  }, [draft, tab, dirty, canEdit]);

  /** Grabación hecha en el navegador: se guarda lo pendiente, se sube y se ofrece transcribir (3.1). */
  async function recorded(f: File) {
    if (dirty && !(await autosave())) return;
    setAudioStatus(`Subiendo «${f.name}»…`);
    try {
      const { meeting: m, docId } = await uploadMeetingFile(id, f);
      setMeeting(m as Meeting);
      setAudioStatus(null);
      setAlert({ type: "ok", msg: `Grabación guardada en Documentos (${(f.size / 1024 / 1024).toFixed(1)} MB)` });
      if (await confirm({ title: "Transcribir la grabación", message: "¿La pasamos a texto ahora? Después puedes hacer el resumen con IA en «Transcripción y resumen».", confirmLabel: "Transcribir", cancelLabel: "Más tarde" })) {
        setTab("ia");
        await transcribe({ id: docId, name: f.name });
      }
    } catch (e) {
      setAlert({ type: "err", msg: `${e instanceof Error ? e.message : "Error al subir"}. Descarga de respaldo iniciada.` });
      // Que no se pierda la grabación si la subida falla.
      const a = document.createElement("a");
      a.href = URL.createObjectURL(f);
      a.download = f.name;
      a.click();
    } finally {
      setAudioStatus(null);
    }
  }

  async function changeStatus(value: string) {
    if (dirty && !(await save())) return;
    const j = await send("PATCH", `/api/panel/reuniones/${id}`, { action: "status", value });
    if (j) { apply(j.meeting); setAlert({ type: "ok", msg: `Estado: ${STATUS[value as MeetingStatus].label}` }); }
  }

  async function approve() {
    if (dirty) { setAlert({ type: "err", msg: "Guarda los cambios antes de aprobar el acta" }); return; }
    const open = meeting!.decisions.filter((d) => OPEN_RESULTS.includes(decisionResult(d, meeting!.participants)));
    const warn = open.length ? ` Ojo: ${open.length === 1 ? "la decisión" : `${open.length} decisiones`} ${open.map((d) => `«${d.topic}» (${RESULT[decisionResult(d, meeting!.participants)].toLowerCase()})`).join(", ")} ${open.length === 1 ? "sigue abierta" : "siguen abiertas"} y así ${open.length === 1 ? "quedará" : "quedarán"} en el acta.` : "";
    if (!(await confirm({ title: "Aprobar acta", message: `Una vez aprobada, el acta queda cerrada y nadie podrá modificarla.${warn} ¿Aprobar?`, confirmLabel: "Aprobar", danger: open.length > 0 }))) return;
    const j = await send("PATCH", `/api/panel/reuniones/${id}`, { action: "approve" });
    if (j) { setAlert({ type: "ok", msg: "Acta aprobada" }); void load(); }
  }

  async function remove() {
    if (!meeting || !(await confirm({ title: "Eliminar reunión", message: `¿Eliminar ${actaNumber(meeting.number)} «${meeting.title}»? Las tareas creadas se conservan en Tareas.`, confirmLabel: "Eliminar", danger: true }))) return;
    // Si ya se invitó, se ofrece quitar la cita de los calendarios de los participantes.
    const notify = !!invitedAt && !!meeting.startTime && (await confirm({
      title: "Avisar la cancelación",
      message: "Los participantes recibieron la invitación. ¿Les enviamos la cancelación para que se quite de su calendario?",
      confirmLabel: "Sí, avisar", cancelLabel: "No, solo eliminar",
    }));
    const j = await send("DELETE", `/api/panel/reuniones/${id}${notify ? "?notify=1" : ""}`);
    if (j) router.push("/panel/reuniones");
  }

  if (notFound) {
    return (
      <div className="p-6 lg:p-8">
        <p className="text-sm text-[#64748B]">La reunión no existe o no participas en ella.</p>
        <Link href="/panel/reuniones" className={`${btnGhost} mt-4`}><MdArrowBack size={16} />Volver a reuniones</Link>
      </div>
    );
  }
  if (!meeting || !draft || !tab) return <div className="p-6 lg:p-8"><p className="text-sm text-[#94A3B8]">Cargando…</p></div>;

  const approved = meeting.status === "APPROVED";
  const ro = !canEdit;
  const live = canEdit && !approved;
  const tabs: { key: Tab; label: string; icon: React.ReactNode }[] = [
    ...(live ? [{ key: "envivo" as Tab, label: "En vivo", icon: <MdMic size={15} /> }] : []),
    { key: "datos", label: "Datos", icon: <MdInfoOutline size={15} /> },
    { key: "agenda", label: "Orden del día", icon: <MdEventNote size={15} /> },
    { key: "participantes", label: "Participantes", icon: <MdGroups size={15} /> },
    { key: "tareas", label: "Tareas", icon: <MdChecklist size={15} /> },
    { key: "decisiones", label: `Decisiones${meeting.decisions.length ? ` (${meeting.decisions.length})` : ""}`, icon: <MdHowToVote size={15} /> },
    { key: "conclusiones", label: "Conclusiones", icon: <MdTaskAlt size={15} /> },
    { key: "ia", label: "Transcripción y resumen", icon: <MdAutoAwesome size={15} /> },
    { key: "docs", label: `Documentos${meeting.documents.length ? ` (${meeting.documents.length})` : ""}`, icon: <MdAttachFile size={15} /> },
    { key: "acta", label: "Acta", icon: <MdDescription size={15} /> },
  ];

  return (
    <div className="p-6 pb-32 lg:p-8 lg:pb-32">
      <div className="print:hidden">
        <Link href="/panel/reuniones" className="inline-flex items-center gap-1 text-xs font-bold text-[#64748B] hover:text-[#0C535B]"><MdArrowBack size={14} />Reuniones</Link>
        <div className="mb-5 mt-2 flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-black text-[#0C535B]">{actaNumber(meeting.number)}</span>
              <Badge label={STATUS[meeting.status].label} cls={STATUS[meeting.status].cls} />
              {approved && <span className="inline-flex items-center gap-1 text-xs font-bold text-[#15803D]"><MdLock size={13} />Solo lectura</span>}
            </div>
            <h1 className="mt-1 truncate text-xl font-black text-[#1A1A1A] sm:text-2xl">{meeting.title}</h1>
            <p className="mt-1 text-sm text-[#64748B]">{longDate(meeting.date)}{meeting.startTime && ` · ${fmtTime(meeting.startTime)}`}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canEdit && (
              <SimpleSelect value={meeting.status} onChange={(v) => void changeStatus(v)} disabled={busy} className="w-40"
                options={(["DRAFT", "SCHEDULED", "FINISHED"] as const).map((s) => ({ value: s, label: STATUS[s].label }))} />
            )}
            {canApprove && meeting.status === "FINISHED" && (
              <button className={btnPrimary} onClick={approve} disabled={busy}><MdVerified size={16} />Aprobar acta</button>
            )}
            {meeting.startTime && (
              <a className={btnGhost} href={`/api/panel/reuniones/${id}/ics`} download title="Descarga un .ics para Google Calendar, Outlook o iPhone"><MdEvent size={16} />Agregar a mi calendario</a>
            )}
            {canEdit && (
              <button className={btnGhost} onClick={invite} disabled={busy || dirty || !meeting.startTime}
                title={!meeting.startTime ? "Ponle hora de inicio para invitar" : dirty ? "Guarda los cambios antes de invitar" : invitedAt ? `Última invitación: ${new Date(invitedAt).toLocaleString("es-CO", { timeZone: "America/Bogota", dateStyle: "medium", timeStyle: "short" })}` : undefined}>
                <MdForwardToInbox size={16} />{invitedAt ? "Reenviar invitación" : "Enviar invitación"}
              </button>
            )}
            {canDelete && <button className={btnGhost} onClick={remove} disabled={busy} aria-label="Eliminar reunión"><MdDelete size={16} /></button>}
          </div>
        </div>

        {alert && <p role="status" className={`mb-4 rounded-xl px-4 py-2 text-sm font-bold ${alert.type === "ok" ? "bg-[#DCFCE7] text-[#15803D]" : "bg-[#FEE2E2] text-[#B91C1C]"}`}>{alert.msg}</p>}
        {canApprove && meeting.status !== "FINISHED" && !approved && (
          <p className="mb-4 text-xs text-[#64748B]">Para aprobar el acta, primero marca la reunión como <b>Finalizada</b>.</p>
        )}

        {canEdit && dirty && tab !== "envivo" && (
          <div className="pointer-events-none sticky top-3 z-30 mb-4 flex justify-center">
            <div className="pointer-events-auto flex flex-wrap items-center gap-3 rounded-2xl bg-[#0C535B] px-4 py-2.5 text-sm text-white shadow-2xl">
              <span>Tienes cambios sin guardar</span>
              <button className="rounded-xl px-3 py-1.5 font-bold text-white/80 hover:text-white" onClick={() => setDraft(JSON.parse(saved))}>Descartar</button>
              <button className="inline-flex items-center gap-1.5 rounded-xl bg-white px-3 py-1.5 font-bold text-[#0C535B] disabled:opacity-60" onClick={() => void save()} disabled={busy}>
                <MdSave size={16} />{busy ? "Guardando…" : "Guardar"}
              </button>
            </div>
          </div>
        )}

        <Tabs tabs={tabs} value={tab} onChange={setTab} />

        <div className="rounded-2xl border border-[#E2E8F0] bg-white p-4 sm:p-6">
          {/* Montado siempre (oculto fuera de su pestaña) para no cortar la grabación ni el dictado. */}
          {live && (
            <div className={tab === "envivo" ? "" : "hidden"}>
              <LiveTab meetingId={id} draft={draft} staff={staff} busy={busy} saving={audioStatus ?? liveSaving}
                patch={(fn) => setDraft((d) => (d ? { ...d, ...fn(d as LiveDraft) } : d))}
                onAddTask={async (t) => { const j = await send("POST", `/api/panel/reuniones/${id}/tareas`, t); if (j) { setMeeting(j.meeting); setAlert({ type: "ok", msg: "Tarea creada (también aparece en Tareas)" }); } return !!j; }}
                onRecorded={(f) => void recorded(f)}
                onError={(msg) => setAlert({ type: "err", msg })} />
            </div>
          )}
          {tab === "datos" && <DatosTab draft={draft} set={set} ro={ro} />}
          {tab === "agenda" && <AgendaTab items={draft.agenda} onChange={(v) => set("agenda", v)} ro={ro} />}
          {tab === "participantes" && <ParticipantsTab list={draft.participants} onChange={(v) => set("participants", v)} staff={staff} ro={ro} />}
          {tab === "tareas" && (
            <TasksTab meeting={meeting} staff={staff} ro={ro} busy={busy}
              onAdd={async (t) => { const j = await send("POST", `/api/panel/reuniones/${id}/tareas`, t); if (j) { setMeeting(j.meeting); setAlert({ type: "ok", msg: "Tarea creada (también aparece en Tareas)" }); } return !!j; }}
              onRemove={async (task) => {
                if (!(await confirm({ title: "Quitar tarea", message: `¿Eliminar la tarea «${task.title}»? También se borra de Tareas.`, confirmLabel: "Eliminar", danger: true }))) return;
                const j = await send("DELETE", `/api/panel/reuniones/${id}/tareas?taskId=${task.id}`);
                if (j) setMeeting(j.meeting);
              }} />
          )}
          {tab === "decisiones" && <DecisionsTab list={draft.decisions} onChange={(v) => set("decisions", v)} participants={draft.participants} agenda={draft.agenda} ro={ro} />}
          {tab === "conclusiones" && <ConclusionsTab draft={draft} set={set} ro={ro} />}
          {tab === "ia" && (
            <IaTab
              transcript={draft.transcript ?? ""} onTranscript={(v) => set("transcript", v || null)}
              summary={draft.executiveSummary ?? ""} onSummary={(v) => set("executiveSummary", v || null)}
              ai={meeting.aiSuggestions} staff={staff} ro={ro} dirty={dirty} busy={busy}
              recordings={meeting.documents.filter((d) => isAudioFile(d.mimeType))} audioStatus={audioStatus}
              onUploadRecording={(f) => void uploadRecording(f)} onTranscribe={(d) => void transcribe(d)}
              onSummarize={async () => {
                const j = await send("POST", `/api/panel/reuniones/${id}/ia`);
                if (j) { apply(j.meeting); setAlert({ type: "ok", msg: "Resumen listo: revisa las sugerencias" }); }
              }}
              onResolve={async (sg: Suggestion, state: "accepted" | "dismissed", text?: string) => {
                const j = await send("PATCH", `/api/panel/reuniones/${id}`, { action: "suggestion", suggestionId: sg.id, state, text });
                if (j) { apply(j.meeting); setAlert({ type: "ok", msg: state === "accepted" ? "Agregada a Conclusiones" : "Sugerencia descartada" }); }
              }}
              onCreateTask={async (sg: Suggestion, t: { title: string; assigneeId: string; dueDate: string; priority: string }) => {
                const j = await send("POST", `/api/panel/reuniones/${id}/tareas`, { ...t, suggestionId: sg.id });
                if (j) { apply(j.meeting); setAlert({ type: "ok", msg: "Tarea creada (también aparece en Tareas)" }); }
                return !!j;
              }}
            />
          )}
          {tab === "docs" && (
            <DocsTab meetingId={id} docs={meeting.documents} ro={ro || approved} busy={busy}
              onChange={(m) => apply(m as Meeting)}
              onError={(msg) => setAlert({ type: "err", msg })}
              onDelete={async (doc) => {
                if (!(await confirm({ title: "Eliminar documento", message: `¿Eliminar «${doc.name}»?`, confirmLabel: "Eliminar", danger: true }))) return;
                const j = await send("DELETE", `/api/panel/reuniones/${id}/documentos/${doc.id}`);
                if (j) apply(j.meeting);
              }} />
          )}
          {tab === "acta" && (
            <>
              <div className="mb-4 flex justify-end">
                <button className={btnGhost} onClick={() => window.print()} disabled={dirty} title={dirty ? "Guarda los cambios para imprimir" : undefined}>
                  <MdPrint size={16} />Imprimir / PDF
                </button>
              </div>
              <Acta meeting={meeting} signers={signers} meetingId={id} />
              {approved && signers.filter((sg) => sg.userId === me && !meeting.signatures.some((x) => x.role === sg.role)).map((sg) => (
                <div key={sg.role} className="mx-auto mt-4 flex max-w-[800px] justify-end">
                  <button className={btnPrimary} onClick={() => setSigning(sg)}><MdDraw size={16} />Firmar como {ROLE[sg.role]}</button>
                </div>
              ))}
            </>
          )}
        </div>
      </div>

      {signing && meeting.snapshotHash && (
        <SignModal signer={signing} hash={meeting.snapshotHash} busy={busy} onClose={() => setSigning(null)}
          onSign={async (signatureData) => {
            const j = await send("POST", `/api/panel/reuniones/${id}/firmas`, { role: signing.role, signatureData, consent: true, hash: meeting.snapshotHash });
            if (j) { setSigning(null); apply(j.meeting); setAlert({ type: "ok", msg: "Firma registrada" }); }
          }} />
      )}

      <PrintActa meeting={meeting} signers={signers} meetingId={id} />
    </div>
  );
}

/* ---------- pestañas ---------- */

type SetFn = <K extends keyof Draft>(k: K, v: Draft[K]) => void;

function DatosTab({ draft, set, ro }: { draft: Draft; set: SetFn; ro: boolean }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div className="sm:col-span-2">
        <label className={labelCls} htmlFor="m-title">Nombre de la reunión</label>
        <input id="m-title" className={inputCls} value={draft.title} disabled={ro} maxLength={160} onChange={(e) => set("title", e.target.value)} />
      </div>
      <div>
        <label className={labelCls} htmlFor="m-date">Fecha</label>
        <input id="m-date" type="date" className={inputCls} value={draft.date} disabled={ro} onChange={(e) => set("date", e.target.value)} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className={labelCls} htmlFor="m-start">Hora inicio</label>
          <input id="m-start" type="time" className={inputCls} value={draft.startTime ?? ""} disabled={ro} onChange={(e) => set("startTime", e.target.value || null)} />
        </div>
        <div>
          <label className={labelCls} htmlFor="m-end">Hora fin</label>
          <input id="m-end" type="time" className={inputCls} value={draft.endTime ?? ""} disabled={ro} onChange={(e) => set("endTime", e.target.value || null)} />
        </div>
      </div>
      <div>
        <span className={labelCls}>Modalidad</span>
        <SimpleSelect value={draft.modality} options={opts(MODALITY)} onChange={(v) => set("modality", v)} disabled={ro} />
      </div>
      {draft.modality !== "VIRTUAL" && (
        <div>
          <label className={labelCls} htmlFor="m-loc">Lugar / dirección</label>
          <input id="m-loc" className={inputCls} value={draft.location ?? ""} disabled={ro} maxLength={200} placeholder="Sala de juntas, planta…" onChange={(e) => set("location", e.target.value || null)} />
        </div>
      )}
      {draft.modality !== "PRESENCIAL" && (
        <div>
          <label className={labelCls} htmlFor="m-link">Enlace de la reunión</label>
          <input id="m-link" type="url" className={inputCls} value={draft.link ?? ""} disabled={ro} maxLength={500} placeholder="https://meet.google.com/…" onChange={(e) => set("link", e.target.value || null)} />
        </div>
      )}
    </div>
  );
}

function AgendaTab({ items, onChange, ro }: { items: AgendaItem[]; onChange: (v: AgendaItem[]) => void; ro: boolean }) {
  const [paste, setPaste] = useState("");
  const [pasting, setPasting] = useState(false);
  const upd = (i: number, patch: Partial<AgendaItem>) => onChange(items.map((it, j) => (j === i ? { ...it, ...patch } : it)));
  const move = (i: number, d: -1 | 1) => {
    const next = [...items];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    onChange(next);
  };
  const blank = (title: string): AgendaItem => ({ id: uid(), title, ownerName: null, minutes: null, notes: null, status: "PENDIENTE" });
  function addPasted() {
    // Quita viñetas y numeración ("1.", "2)", "-", "•") de cada línea.
    const lines = paste.split("\n").map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)-])\s*/, "").trim()).filter(Boolean);
    onChange([...items, ...lines.map(blank)]);
    setPaste("");
    setPasting(false);
  }
  const total = items.reduce((s, it) => s + (it.minutes ?? 0), 0);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-[#64748B]">{items.length} puntos{total > 0 && ` · ${total} min estimados`}</p>
        {!ro && (
          <div className="flex gap-2">
            <button className={btnGhost} onClick={() => setPasting((p) => !p)}><MdContentPaste size={16} />Pegar lista</button>
            <button className={btnPrimary} onClick={() => onChange([...items, blank("")])}><MdAdd size={16} />Punto</button>
          </div>
        )}
      </div>
      {pasting && (
        <div className="rounded-xl border border-[#CFE8EA] bg-[#F0FAFB] p-3">
          <label className={labelCls} htmlFor="a-paste">Un punto por línea</label>
          <textarea id="a-paste" rows={5} className={inputCls} value={paste} onChange={(e) => setPaste(e.target.value)} placeholder={"1. Indicadores de la semana\n2. Pedidos atrasados\n3. Varios"} />
          <div className="mt-2 flex justify-end gap-2">
            <button className={btnGhost} onClick={() => setPasting(false)}>Cancelar</button>
            <button className={btnPrimary} onClick={addPasted} disabled={!paste.trim()}>Agregar puntos</button>
          </div>
        </div>
      )}
      {items.length === 0 && <p className="py-6 text-center text-sm text-[#94A3B8]">Sin puntos en el orden del día.</p>}
      {items.map((it, i) => (
        <div key={it.id} className="rounded-xl border border-[#E2E8F0] p-3">
          <div className="flex items-start gap-2">
            <span className="mt-2 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-[#0C535B] text-xs font-black text-white">{i + 1}</span>
            <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-[1fr_180px_90px_140px]">
              <input aria-label={`Punto ${i + 1}`} className={`${inputCls} font-bold`} value={it.title} disabled={ro} maxLength={300} placeholder="Tema" onChange={(e) => upd(i, { title: e.target.value })} />
              <input aria-label="Responsable del punto" className={inputCls} value={it.ownerName ?? ""} disabled={ro} maxLength={120} placeholder="Responsable" onChange={(e) => upd(i, { ownerName: e.target.value || null })} />
              <input aria-label="Minutos" type="number" min={1} max={999} className={inputCls} value={it.minutes ?? ""} disabled={ro} placeholder="Min" onChange={(e) => upd(i, { minutes: e.target.value ? Math.max(1, Math.min(999, Math.round(Number(e.target.value)))) : null })} />
              <SimpleSelect value={it.status} options={opts(AGENDA_STATUS)} onChange={(v) => upd(i, { status: v })} disabled={ro} />
              <textarea aria-label="Notas del punto" rows={2} className={`${inputCls} sm:col-span-4`} value={it.notes ?? ""} disabled={ro} maxLength={5000} placeholder="Notas / desarrollo del punto" onChange={(e) => upd(i, { notes: e.target.value || null })} />
            </div>
            {!ro && (
              <div className="flex shrink-0 flex-col gap-1">
                <button className="rounded-lg p-1 text-[#94A3B8] hover:bg-[#F1F5F9] disabled:opacity-30" onClick={() => move(i, -1)} disabled={i === 0} aria-label="Subir"><MdArrowUpward size={16} /></button>
                <button className="rounded-lg p-1 text-[#94A3B8] hover:bg-[#F1F5F9] disabled:opacity-30" onClick={() => move(i, 1)} disabled={i === items.length - 1} aria-label="Bajar"><MdArrowDownward size={16} /></button>
                <button className="rounded-lg p-1 text-[#94A3B8] hover:bg-[#FEE2E2] hover:text-[#B91C1C]" onClick={() => onChange(items.filter((_, j) => j !== i))} aria-label="Quitar punto"><MdClose size={16} /></button>
              </div>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

function ParticipantsTab({ list, onChange, staff, ro }: { list: Participant[]; onChange: (v: Participant[]) => void; staff: Staff[]; ro: boolean }) {
  const [ext, setExt] = useState({ name: "", company: "", email: "" });
  const upd = (i: number, patch: Partial<Participant>) => onChange(list.map((p, j) => (j === i ? { ...p, ...patch } : p)));
  const inList = useMemo(() => new Set(list.map((p) => p.userId).filter(Boolean)), [list]);
  const available = staff.filter((s) => !inList.has(s.id));
  const present = list.filter((p) => p.attendance === "ASISTIO").length;

  function addUser(userId: string) {
    const s = staff.find((x) => x.id === userId);
    if (s) onChange([...list, { userId: s.id, name: s.fullName, company: null, email: s.email, role: "ASISTENTE", attendance: "PENDIENTE" }]);
  }
  function addExternal() {
    if (!ext.name.trim()) return;
    onChange([...list, { userId: null, name: ext.name.trim(), company: ext.company.trim() || null, email: ext.email.trim() || null, role: "INVITADO", attendance: "PENDIENTE" }]);
    setExt({ name: "", company: "", email: "" });
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-[#64748B]">{list.length} participantes · {present} asistieron</p>
      {!ro && (
        <div className="grid gap-3 lg:grid-cols-2">
          <div className="rounded-xl border border-[#E2E8F0] p-3">
            <span className={labelCls}>Agregar persona de kliniu</span>
            <SimpleSelect value="" placeholder="Buscar por nombre…" searchable portal onChange={addUser}
              options={available.map((s) => ({ value: s.id, label: s.fullName, search: `${s.fullName} ${s.email}` }))} />
          </div>
          <div className="rounded-xl border border-[#E2E8F0] p-3">
            <span className={labelCls}>Agregar externo (cliente, proveedor…)</span>
            <div className="grid gap-2 sm:grid-cols-3">
              <input aria-label="Nombre del externo" className={inputCls} placeholder="Nombre" value={ext.name} maxLength={120} onChange={(e) => setExt({ ...ext, name: e.target.value })} />
              <input aria-label="Empresa del externo" className={inputCls} placeholder="Empresa" value={ext.company} maxLength={120} onChange={(e) => setExt({ ...ext, company: e.target.value })} />
              <div className="flex gap-2">
                <input aria-label="Correo del externo" type="email" className={inputCls} placeholder="Correo" value={ext.email} maxLength={160} onChange={(e) => setExt({ ...ext, email: e.target.value })} />
                <button className={btnPrimary} onClick={addExternal} disabled={!ext.name.trim()} aria-label="Agregar externo"><MdAdd size={16} /></button>
              </div>
            </div>
          </div>
        </div>
      )}
      {list.length === 0 && <p className="py-6 text-center text-sm text-[#94A3B8]">Sin participantes.</p>}
      <div className="space-y-2">
        {list.map((p, i) => (
          <div key={`${p.userId ?? "ext"}-${i}`} className="grid items-center gap-2 rounded-xl border border-[#E2E8F0] p-3 sm:grid-cols-[1fr_160px_160px_auto]">
            <div className="min-w-0">
              <p className="truncate text-sm font-bold text-[#1A1A1A]">{p.name}</p>
              <p className="truncate text-xs text-[#94A3B8]">{p.userId ? "kliniu" : "Externo"}{p.company && ` · ${p.company}`}{p.email && ` · ${p.email}`}</p>
            </div>
            <SimpleSelect value={p.role} options={opts(ROLE)} onChange={(v) => upd(i, { role: v })} disabled={ro} portal />
            <SimpleSelect value={p.attendance} options={opts(ATTENDANCE)} onChange={(v) => upd(i, { attendance: v })} disabled={ro} portal />
            {!ro ? (
              <button className="justify-self-end rounded-lg p-1.5 text-[#94A3B8] hover:bg-[#FEE2E2] hover:text-[#B91C1C]" onClick={() => onChange(list.filter((_, j) => j !== i))} aria-label={`Quitar a ${p.name}`}><MdClose size={16} /></button>
            ) : <span />}
          </div>
        ))}
      </div>
      {!ro && !list.some((p) => p.role === "PRESIDE" && p.userId) && (
        <p className="text-xs font-bold text-[#B45309]">Nadie de kliniu preside la reunión: solo un SUPERADMIN podrá aprobar el acta.</p>
      )}
    </div>
  );
}

function TasksTab({ meeting, staff, ro, busy, onAdd, onRemove }: {
  meeting: Meeting; staff: Staff[]; ro: boolean; busy: boolean;
  onAdd: (t: { title: string; assigneeId: string; dueDate: string; priority: string }) => Promise<boolean>;
  onRemove: (t: Task) => void;
}) {
  const [form, setForm] = useState({ title: "", assigneeId: "", dueDate: "", priority: "MEDIUM" });
  async function submit() {
    if (await onAdd(form)) setForm({ title: "", assigneeId: "", dueDate: "", priority: "MEDIUM" });
  }
  return (
    <div className="space-y-4">
      <p className="text-sm text-[#64748B]">Cada tarea se crea en el módulo <b>Tareas</b> asignada al responsable; su estado se actualiza solo.</p>
      {!ro && (
        <div className="grid gap-2 rounded-xl border border-[#CFE8EA] bg-[#F0FAFB] p-3 sm:grid-cols-2 lg:grid-cols-[1fr_200px_150px_130px_auto]">
          <input aria-label="Tarea o compromiso" className={inputCls} placeholder="Tarea o compromiso" value={form.title} maxLength={300} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          <SimpleSelect value={form.assigneeId} placeholder="Responsable" searchable portal onChange={(v) => setForm({ ...form, assigneeId: v })}
            options={staff.map((s) => ({ value: s.id, label: s.fullName, search: `${s.fullName} ${s.email}` }))} />
          <input aria-label="Fecha límite" type="date" className={inputCls} value={form.dueDate} onChange={(e) => setForm({ ...form, dueDate: e.target.value })} />
          <SimpleSelect value={form.priority} options={opts(PRIORITY)} onChange={(v) => setForm({ ...form, priority: v })} portal />
          <button className={btnPrimary} onClick={submit} disabled={busy || !form.title.trim() || !form.assigneeId}><MdAdd size={16} />Crear</button>
        </div>
      )}
      {meeting.tasks.length === 0 ? <p className="py-6 text-center text-sm text-[#94A3B8]">Sin tareas.</p> : (
        <div className="space-y-2">
          {meeting.tasks.map((t) => (
            <div key={t.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border border-[#E2E8F0] p-3">
              <p className="min-w-0 flex-1 text-sm font-bold text-[#1A1A1A]">{t.title}</p>
              <span className="text-xs text-[#64748B]">{t.assignees.map((a) => a.user.fullName).join(", ") || "Sin responsable"}</span>
              <span className="text-xs text-[#64748B]">{t.dueDate ? fmtDate(t.dueDate) : "Sin fecha"}</span>
              <Badge label={PRIORITY[t.priority] ?? t.priority} cls="bg-[#F1F5F9] text-[#475569]" />
              <Badge label={TASK_STATUS[t.status] ?? t.status} cls={t.status === "COMPLETED" ? "bg-[#DCFCE7] text-[#15803D]" : t.status === "IN_PROGRESS" ? "bg-[#DBEAFE] text-[#1D4ED8]" : "bg-[#FEF3C7] text-[#B45309]"} />
              {!ro && <button className="rounded-lg p-1.5 text-[#94A3B8] hover:bg-[#FEE2E2] hover:text-[#B91C1C]" onClick={() => onRemove(t)} aria-label={`Eliminar tarea ${t.title}`}><MdDelete size={16} /></button>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function ConclusionsTab({ draft, set, ro }: { draft: Draft; set: SetFn; ro: boolean }) {
  const list = draft.conclusions;
  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className={labelCls}>Conclusiones y decisiones</span>
          {!ro && <button className={btnGhost} onClick={() => set("conclusions", [...list, { id: uid(), text: "" }])}><MdAdd size={16} />Conclusión</button>}
        </div>
        {list.length === 0 && <p className="text-sm text-[#94A3B8]">Sin conclusiones.</p>}
        {list.map((c, i) => (
          <div key={c.id} className="flex items-start gap-2">
            <span className="mt-2 text-xs font-black text-[#0C535B]">{i + 1}.</span>
            <textarea aria-label={`Conclusión ${i + 1}`} rows={2} className={inputCls} value={c.text} disabled={ro} maxLength={2000}
              onChange={(e) => set("conclusions", list.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))} />
            {!ro && <button className="mt-1 rounded-lg p-1.5 text-[#94A3B8] hover:bg-[#FEE2E2] hover:text-[#B91C1C]" onClick={() => set("conclusions", list.filter((_, j) => j !== i))} aria-label="Quitar conclusión"><MdClose size={16} /></button>}
          </div>
        ))}
      </div>
      <div>
        <label className={labelCls} htmlFor="m-other">Otros asuntos</label>
        <textarea id="m-other" rows={3} className={inputCls} value={draft.otherMatters ?? ""} disabled={ro} maxLength={5000} placeholder="Proposiciones y varios" onChange={(e) => set("otherMatters", e.target.value || null)} />
      </div>
      <div>
        <label className={labelCls} htmlFor="m-next">Próxima reunión</label>
        <input id="m-next" className={inputCls} value={draft.nextMeeting ?? ""} disabled={ro} maxLength={300} placeholder="Ej: martes 2 de diciembre, 8:00 a. m., sala de juntas" onChange={(e) => set("nextMeeting", e.target.value || null)} />
      </div>
    </div>
  );
}

/* ---------- acta ---------- */

const MAJORITY_SHORT: Record<Decision["majority"], string> = { SIMPLE: "mayoría simple", ABSOLUTA: "mayoría absoluta", DOS_TERCIOS: "dos tercios", UNANIMIDAD: "unanimidad" };

function Acta({ meeting: m, signers, meetingId }: { meeting: Meeting; signers: Signer[]; meetingId: string }) {
  const h = "mb-2 mt-6 border-b border-[#CBD5E1] pb-1 text-[13px] font-black uppercase tracking-wide text-[#0C535B]";
  const cell = "border border-[#CBD5E1] px-2 py-1 text-left align-top";
  const conclusions = m.conclusions.filter((c) => c.text.trim());
  const decisions = m.decisions ?? [];
  return (
    <article className="mx-auto max-w-[800px] text-[13px] leading-relaxed text-[#1A1A1A]">
      <header className="flex items-center justify-between gap-4 border-b-2 border-[#0C535B] pb-3">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo.png" alt="Kliniu" className="h-9 w-auto" />
        <div className="text-right">
          <p className="text-[11px] font-bold uppercase tracking-widest text-[#64748B]">Acta de reunión</p>
          <p className="text-lg font-black">{actaNumber(m.number)}</p>
        </div>
      </header>
      <h2 className="mt-4 text-xl font-black">{m.title}</h2>
      <dl className="mt-2 grid gap-x-6 gap-y-1 sm:grid-cols-2">
        <div><dt className="inline font-bold">Fecha: </dt><dd className="inline">{longDate(m.date)}</dd></div>
        <div><dt className="inline font-bold">Hora: </dt><dd className="inline">{m.startTime ? `${fmtTime(m.startTime)}${m.endTime ? ` – ${fmtTime(m.endTime)}` : ""}` : "—"}</dd></div>
        <div><dt className="inline font-bold">Modalidad: </dt><dd className="inline">{MODALITY[m.modality] ?? m.modality}</dd></div>
        {m.location && <div><dt className="inline font-bold">Lugar: </dt><dd className="inline">{m.location}</dd></div>}
        {m.link && <div className="sm:col-span-2"><dt className="inline font-bold">Enlace: </dt><dd className="inline break-all">{m.link}</dd></div>}
      </dl>

      {m.executiveSummary && (<><h3 className={h}>Resumen ejecutivo</h3><p className="whitespace-pre-line">{m.executiveSummary}</p></>)}

      <h3 className={h}>Participantes</h3>
      {m.participants.length === 0 ? <p className="text-[#64748B]">Sin participantes registrados.</p> : (
        <table className="w-full border-collapse">
          <thead className="bg-[#F1F5F9]"><tr><th className={cell}>Nombre</th><th className={cell}>Rol</th><th className={cell}>Asistencia</th></tr></thead>
          <tbody>
            {m.participants.map((p, i) => (
              <tr key={i}><td className={cell}>{p.name}{p.company && <span className="text-[#64748B]"> · {p.company}</span>}</td><td className={cell}>{ROLE[p.role]}</td><td className={cell}>{ATTENDANCE[p.attendance]}</td></tr>
            ))}
          </tbody>
        </table>
      )}

      <h3 className={h}>Orden del día</h3>
      {m.agenda.length === 0 ? <p className="text-[#64748B]">Sin orden del día.</p> : (
        <ol className="list-decimal space-y-2 pl-5">
          {m.agenda.map((a) => (
            <li key={a.id}>
              <p className="font-bold">{a.title} <span className="font-normal text-[#64748B]">— {AGENDA_STATUS[a.status]}{a.ownerName && ` · ${a.ownerName}`}{a.minutes && ` · ${a.minutes} min`}</span></p>
              {a.notes && <p className="whitespace-pre-line">{a.notes}</p>}
            </li>
          ))}
        </ol>
      )}

      <h3 className={h}>Tareas y compromisos</h3>
      {m.tasks.length === 0 ? <p className="text-[#64748B]">Sin tareas.</p> : (
        <table className="w-full border-collapse">
          <thead className="bg-[#F1F5F9]"><tr><th className={cell}>Tarea</th><th className={cell}>Responsable</th><th className={cell}>Fecha</th><th className={cell}>Prioridad</th><th className={cell}>Estado</th></tr></thead>
          <tbody>
            {m.tasks.map((t) => (
              <tr key={t.id}><td className={cell}>{t.title}</td><td className={cell}>{t.assignees.map((a) => a.user.fullName).join(", ")}</td><td className={cell}>{t.dueDate ? fmtDate(t.dueDate) : "—"}</td><td className={cell}>{PRIORITY[t.priority]}</td><td className={cell}>{TASK_STATUS[t.status]}</td></tr>
            ))}
          </tbody>
        </table>
      )}

      {decisions.length > 0 && (
        <>
          <h3 className={h}>Decisiones</h3>
          <ol className="list-decimal space-y-2 pl-5">
            {decisions.map((d) => {
              const point = m.agenda.findIndex((a) => a.id === d.agendaId);
              return (
                <li key={d.id}>
                  <p className="font-bold">{d.topic} <ResultBadge d={d} participants={m.participants} /></p>
                  {d.proposal && <p className="whitespace-pre-line">{d.proposal}</p>}
                  <p className="text-[12px] text-[#64748B]">
                    {point >= 0 && `Punto ${point + 1} del orden del día · `}
                    {d.voting ? `Votación (${MAJORITY_SHORT[d.majority]}): ${tallyLine(d, m.participants)}` : "Decisión directa"}
                  </p>
                </li>
              );
            })}
          </ol>
        </>
      )}

      <h3 className={h}>Conclusiones</h3>
      {conclusions.length === 0 ? <p className="text-[#64748B]">Sin conclusiones.</p> : (
        <ol className="list-decimal space-y-1 pl-5">{conclusions.map((c) => <li key={c.id} className="whitespace-pre-line">{c.text}</li>)}</ol>
      )}

      <h3 className={h}>Otros asuntos</h3>
      <p className="whitespace-pre-line">{m.otherMatters || "No se presentaron otros asuntos."}</p>

      {m.nextMeeting && (<><h3 className={h}>Próxima reunión</h3><p>{m.nextMeeting}</p></>)}

      {m.documents.length > 0 && (
        <>
          <h3 className={h}>Anexos</h3>
          <ol className="list-decimal space-y-0.5 pl-5">
            {m.documents.map((d) => (
              <li key={d.id}><a href={`/api/panel/reuniones/${meetingId}/documentos/${d.id}`} target="_blank" rel="noopener" className="text-[#0C535B] underline print:text-black print:no-underline">{d.name}</a></li>
            ))}
          </ol>
        </>
      )}

      {m.status === "APPROVED" && (
        <>
          <h3 className={h}>Firmas</h3>
          {signers.length === 0 ? <p className="text-[#64748B]">Ni quien preside ni secretaría son usuarios de kliniu: el acta no requiere firmas en el sistema.</p> : (
            <div className="grid gap-4 sm:grid-cols-2">
              {signers.map((sg) => {
                const sig = m.signatures.find((x) => x.role === sg.role);
                return (
                  <div key={sg.role} className="rounded-lg border border-[#CBD5E1] p-3">
                    {sig ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={sig.signatureData} alt={`Firma de ${sig.user.fullName}`} className="h-16 w-auto" />
                    ) : <p className="flex h-16 items-center text-[#B45309]">Pendiente de firma</p>}
                    <p className="mt-1 border-t border-[#CBD5E1] pt-1 font-bold">{sg.name}</p>
                    <p className="text-[11px] text-[#64748B]">{ROLE[sg.role]}{sig && ` · firmó el ${fmtDateTime(sig.signedAt)}`}</p>
                  </div>
                );
              })}
            </div>
          )}
          {m.snapshotHash && <p className="mt-2 break-all text-[10px] text-[#64748B]">Huella SHA-256 de la versión aprobada: {m.snapshotHash}</p>}
        </>
      )}

      <footer className="mt-8 grid gap-4 border-t border-[#CBD5E1] pt-3 text-[12px] sm:grid-cols-2">
        <p><span className="font-bold">Elaborada por:</span> {m.createdBy.fullName}</p>
        <p className="sm:text-right">
          {m.approvedBy && m.approvedAt
            ? <><span className="font-bold">Aprobada por:</span> {m.approvedBy.fullName} · {fmtDate(m.approvedAt)}</>
            : <span className="font-bold text-[#B45309]">Pendiente de aprobación</span>}
        </p>
      </footer>
    </article>
  );
}

/** Portal a <body> para imprimir solo el acta, sin el shell del panel (dock, header). */
function PrintActa({ meeting, signers, meetingId }: { meeting: Meeting; signers: Signer[]; meetingId: string }) {
  const mounted = useSyncExternalStore(() => () => {}, () => true, () => false);
  if (!mounted) return null;
  return createPortal(
    <div id="acta-print" className="hidden bg-white print:block">
      <style>{`@media print {
        body > *:not(#acta-print) { display: none !important; }
        body { background: #fff !important; }
        @page { size: letter; margin: 14mm; }
        #acta-print { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      }`}</style>
      <Acta meeting={meeting} signers={signers} meetingId={meetingId} />
    </div>,
    document.body,
  );
}

function SignModal({ signer, hash, busy, onClose, onSign }: { signer: Signer; hash: string; busy: boolean; onClose: () => void; onSign: (data: string) => void }) {
  const [data, setData] = useState<string | null>(null);
  const [consent, setConsent] = useState(false);
  return (
    <Modal title={`Firmar como ${ROLE[signer.role]}`} onClose={onClose}
      footer={<>
        <button onClick={onClose} className="flex-1 rounded-xl border border-[#E2E8F0] py-2.5 text-sm font-bold text-[#64748B] hover:bg-[#F8FAFC]">Cancelar</button>
        <button onClick={() => data && onSign(data)} disabled={!data || !consent || busy} className="flex-1 rounded-xl bg-[#27B1B8] py-2.5 text-sm font-bold text-white hover:opacity-80 disabled:opacity-50">{busy ? "Firmando…" : "Firmar acta"}</button>
      </>}>
      <p className="text-sm text-[#64748B]">Dibuja tu firma. Queda registrada con tu cuenta, la fecha, la IP y la huella de la versión aprobada.</p>
      <SignaturePad onChange={setData} />
      <label className="flex items-start gap-2 text-sm text-[#1A1A1A]">
        <input type="checkbox" className="mt-1" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
        <span>Leí el acta y la firmo como {ROLE[signer.role].toLowerCase()} de la reunión.</span>
      </label>
      <p className="break-all text-[10px] text-[#94A3B8]">Versión: {hash}</p>
    </Modal>
  );
}
