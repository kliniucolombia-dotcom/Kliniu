import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { parseBogotaDate } from "@/lib/logistics";
import { isRecord } from "@/lib/operations-validation";
import { createHash } from "node:crypto";
import { TRANSCRIPT_MAX } from "@/lib/meetings-ai";
import type { Suggestion } from "@/lib/meetings-ai-verify";
import { parseDecisions } from "@/lib/meetings-votes";

/** Reuniones y actas (idea de meet'r adaptada a kliniu). Aprobada = inmutable. */

export const MEETING_STATUSES = ["DRAFT", "SCHEDULED", "FINISHED", "APPROVED"] as const;
export const MEETING_MODALITIES = ["PRESENCIAL", "VIRTUAL", "HIBRIDA"] as const;
export const PARTICIPANT_ROLES = ["PRESIDE", "SECRETARIA", "ASISTENTE", "INVITADO", "EXPOSITOR"] as const;
export const ATTENDANCE = ["PENDIENTE", "ASISTIO", "AUSENTE", "EXCUSADO"] as const;
export const AGENDA_STATUSES = ["PENDIENTE", "TRATADO", "APLAZADO"] as const;
/** Estados que se eligen a mano; APPROVED solo con la acción "approve". */
const EDITABLE_STATUSES = ["DRAFT", "SCHEDULED", "FINISHED"];

export const DEFAULT_TEMPLATES: { name: string; color: string; agenda: string[] }[] = [
  { name: "Reunión comercial", color: "#2350d8", agenda: ["Resultados del periodo", "Pedidos y cotizaciones abiertas", "Clientes clave", "Metas y acciones"] },
  { name: "Reunión operativa", color: "#0f8a5f", agenda: ["Indicadores de producción", "Novedades de inyección, ensamble y logística", "Incidentes y mantenimiento", "Plan de la semana"] },
  { name: "Comité de calidad", color: "#c0175f", agenda: ["Casos de calidad abiertos", "Indicador de no conformes", "Acciones correctivas", "Compromisos"] },
  { name: "Reunión administrativa", color: "#4b5563", agenda: ["Novedades administrativas", "Talento humano", "Compras y proveedores", "Pendientes"] },
  { name: "Junta directiva", color: "#6a2bd6", agenda: ["Verificación del quórum", "Aprobación del orden del día", "Lectura y aprobación del acta anterior", "Informe de gerencia", "Estados financieros", "Proposiciones y varios"] },
  { name: "Reunión general", color: "#0e7c86", agenda: ["Apertura", "Temas", "Varios"] },
];

export const MEETING_ERRORS: Record<string, string> = {
  INVALID_BODY: "Datos inválidos",
  MISSING_TITLE: "Escribe el nombre de la reunión",
  INVALID_DATE: "Fecha inválida",
  INVALID_TIME: "Hora inválida (usa HH:MM)",
  INVALID_PARTICIPANT: "Cada participante necesita un nombre",
  INVALID_STATUS: "Estado inválido",
  APPROVED: "El acta está aprobada y no se puede modificar",
  NOT_FINISHED: "Marca la reunión como finalizada antes de aprobar el acta",
  NOT_PRESIDENT: "Solo quien preside la reunión puede aprobar el acta",
  CHAIR_LOCKED: "Solo quien preside la reunión puede cambiar quién preside o lleva la secretaría",
  MISSING_TASK: "Escribe la tarea y elige un responsable",
  TASK_NOT_FOUND: "La tarea no pertenece a esta reunión",
  MISSING_TEMPLATE: "Escribe el nombre de la plantilla",
  STALE: "La reunión cambió mientras la revisabas. Recarga y vuelve a intentarlo",
  TRANSCRIPT_TOO_LONG: "La transcripción supera los 200.000 caracteres",
  SUGGESTION_NOT_FOUND: "La sugerencia ya no existe. Recarga la reunión",
  NOT_APPROVED: "Solo se firma el acta aprobada",
  NOT_SIGNER: "No te corresponde firmar con ese rol",
  ALREADY_SIGNED: "Esa firma ya está registrada",
  NO_CONSENT: "Acepta la declaración antes de firmar",
  INVALID_SIGNATURE: "Dibuja la firma antes de enviar",
  HASH_MISMATCH: "El acta que estás viendo no es la versión aprobada. Recarga y vuelve a firmar",
};

const db = () => {
  if (!prisma) throw new Error("DATABASE_NOT_CONFIGURED");
  return prisma;
};

const text = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const oneOf = <T extends readonly string[]>(list: T, v: unknown, fallback: T[number]): T[number] =>
  typeof v === "string" && (list as readonly string[]).includes(v) ? (v as T[number]) : fallback;
const time = (v: unknown) => {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) throw new Error("INVALID_TIME");
  return v;
};
const shortId = () => Math.random().toString(36).slice(2, 10);

function transcriptOf(v: unknown) {
  if (typeof v !== "string" || !v.trim()) return null;
  if (v.length > TRANSCRIPT_MAX) throw new Error("TRANSCRIPT_TOO_LONG");
  return v.trim();
}

export function parseMeetingInput(raw: unknown) {
  if (!isRecord(raw)) throw new Error("INVALID_BODY");
  const title = text(raw.title, 160);
  if (!title) throw new Error("MISSING_TITLE");
  if (typeof raw.date !== "string") throw new Error("INVALID_DATE");
  const agenda = (Array.isArray(raw.agenda) ? raw.agenda : []).filter(isRecord).slice(0, 60).flatMap((a) => {
    const t = text(a.title, 300);
    if (!t) return [];
    const minutes = typeof a.minutes === "number" && Number.isInteger(a.minutes) && a.minutes > 0 && a.minutes < 1000 ? a.minutes : null;
    return [{
      id: text(a.id, 40) ?? shortId(), title: t, ownerName: text(a.ownerName, 120), minutes,
      notes: text(a.notes, 5000), status: oneOf(AGENDA_STATUSES, a.status, "PENDIENTE"),
    }];
  });
  const conclusions = (Array.isArray(raw.conclusions) ? raw.conclusions : []).filter(isRecord).slice(0, 100).flatMap((c) => {
    const t = text(c.text, 2000);
    return t ? [{ id: text(c.id, 40) ?? shortId(), text: t }] : [];
  });
  const participants = (Array.isArray(raw.participants) ? raw.participants : []).filter(isRecord).slice(0, 200).map((p, i) => {
    const name = text(p.name, 120);
    if (!name) throw new Error("INVALID_PARTICIPANT");
    return {
      userId: text(p.userId, 40), name, company: text(p.company, 120), email: text(p.email, 160),
      role: oneOf(PARTICIPANT_ROLES, p.role, "ASISTENTE"), attendance: oneOf(ATTENDANCE, p.attendance, "PENDIENTE"), position: i,
    };
  });
  return {
    meeting: {
      title,
      date: parseBogotaDate(raw.date),
      startTime: time(raw.startTime),
      endTime: time(raw.endTime),
      modality: oneOf(MEETING_MODALITIES, raw.modality, "PRESENCIAL"),
      location: text(raw.location, 200),
      link: text(raw.link, 500),
      agenda: agenda as Prisma.InputJsonValue,
      conclusions: conclusions as Prisma.InputJsonValue,
      decisions: parseDecisions(raw.decisions) as Prisma.InputJsonValue,
      otherMatters: text(raw.otherMatters, 5000),
      nextMeeting: text(raw.nextMeeting, 300),
      transcript: transcriptOf(raw.transcript),
      executiveSummary: text(raw.executiveSummary, 10_000),
    },
    participants,
  };
}

const detailInclude = {
  createdBy: { select: { id: true, fullName: true } },
  approvedBy: { select: { id: true, fullName: true } },
  participants: { orderBy: { position: "asc" } },
  tasks: {
    orderBy: { createdAt: "asc" },
    select: {
      id: true, title: true, status: true, priority: true, dueDate: true,
      assignees: { select: { user: { select: { id: true, fullName: true } } } },
    },
  },
  documents: {
    orderBy: { createdAt: "asc" },
    select: { id: true, name: true, mimeType: true, size: true, createdAt: true, uploadedBy: { select: { fullName: true } } },
  },
  signatures: {
    orderBy: { signedAt: "asc" },
    select: { id: true, role: true, signatureData: true, contentHash: true, signedAt: true, userId: true, user: { select: { fullName: true } } },
  },
} satisfies Prisma.MeetingInclude;

export type MeetingDetail = Prisma.MeetingGetPayload<{ include: typeof detailInclude }>;

/** Ve todas quien tiene permiso de vista del módulo; el resto solo las suyas como participante. */
export function listMeetings(userId: string, canViewAll: boolean) {
  return db().meeting.findMany({
    where: canViewAll ? {} : { participants: { some: { userId } } },
    orderBy: [{ date: "desc" }, { number: "desc" }],
    take: 500,
    select: {
      id: true, number: true, title: true, date: true, startTime: true, status: true, modality: true, templateName: true,
      _count: { select: { participants: true, tasks: true } },
    },
  });
}

export const getMeeting = (id: string) => db().meeting.findUnique({ where: { id }, include: detailInclude });

export const canSeeMeeting = (m: Pick<MeetingDetail, "participants">, userId: string, canViewAll: boolean) =>
  canViewAll || m.participants.some((p) => p.userId === userId);

export const isPresident = (m: Pick<MeetingDetail, "participants">, userId: string) =>
  m.participants.some((p) => p.userId === userId && p.role === "PRESIDE");

type Chair = { userId?: string | null; name: string; role: string };
const chairKey = (list: Chair[]) => list.filter((p) => p.role === "PRESIDE" || p.role === "SECRETARIA").map((p) => JSON.stringify([p.role, p.userId || null, p.userId ? "" : p.name])).sort().join();

/** Preside y secretaría deciden quién aprueba y firma: solo los cambia quien preside (o quien creó la reunión si no preside ningún usuario). SUPERADMIN aparte. */
export const canSaveChair = (m: { createdById: string; participants: Chair[] }, next: Chair[], userId: string) =>
  chairKey(m.participants) === chairKey(next) ||
  m.participants.some((p) => p.role === "PRESIDE" && p.userId === userId) ||
  (m.createdById === userId && !m.participants.some((p) => p.role === "PRESIDE" && p.userId));

export async function createMeeting(templateId: string | null, user: { id: string; fullName: string; email: string }) {
  const template = templateId ? await db().meetingTemplate.findUnique({ where: { id: templateId } }) : null;
  const items = Array.isArray(template?.agenda) ? (template.agenda as unknown[]).filter((t): t is string => typeof t === "string") : [];
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Bogota" });
  return db().meeting.create({
    data: {
      title: template?.name ?? "Nueva reunión",
      templateName: template?.name ?? null,
      date: parseBogotaDate(today),
      agenda: items.map((t) => ({ id: shortId(), title: t, ownerName: null, minutes: null, notes: null, status: "PENDIENTE" })),
      createdById: user.id,
      participants: { create: [{ userId: user.id, name: user.fullName, email: user.email, role: "PRESIDE", position: 0 }] },
    },
    select: { id: true },
  });
}

/** Reemplaza datos y participantes. El where con status excluye la aprobada aunque se apruebe entre lectura y escritura (P2025). */
/** `seen` = updatedAt de la versión sobre la que se validaron permisos: si cambió entretanto, no se escribe. */
export function updateMeeting(id: string, input: ReturnType<typeof parseMeetingInput>, seen: Date) {
  return db().$transaction(async (tx) => {
    const { count } = await tx.meeting.updateMany({ where: { id, status: { not: "APPROVED" }, updatedAt: seen }, data: input.meeting });
    if (!count) throw new Error("STALE");
    await tx.meetingParticipant.deleteMany({ where: { meetingId: id } });
    if (input.participants.length) await tx.meetingParticipant.createMany({ data: input.participants.map((p) => ({ ...p, meetingId: id })) });
  });
}

export function setMeetingStatus(id: string, status: unknown) {
  if (typeof status !== "string" || !EDITABLE_STATUSES.includes(status)) throw new Error("INVALID_STATUS");
  return db().meeting.update({ where: { id, status: { not: "APPROVED" } }, data: { status } });
}

/** Lo que se congela y se firma. Orden de claves fijo para que el hash sea reproducible. */
export function buildSnapshot(m: MeetingDetail) {
  return {
    number: m.number, title: m.title, date: m.date.toISOString(), startTime: m.startTime, endTime: m.endTime,
    modality: m.modality, location: m.location, link: m.link,
    agenda: m.agenda, conclusions: m.conclusions, decisions: m.decisions, otherMatters: m.otherMatters, nextMeeting: m.nextMeeting,
    executiveSummary: m.executiveSummary,
    participants: m.participants.map((p) => ({ userId: p.userId, name: p.name, company: p.company, role: p.role, attendance: p.attendance })),
    tasks: m.tasks.map((t) => ({
      title: t.title, priority: t.priority, dueDate: t.dueDate?.toISOString() ?? null, assignees: t.assignees.map((a) => a.user.fullName),
    })),
    documents: m.documents.map((d) => ({ name: d.name, size: d.size })),
  };
}
export const hashSnapshot = (snap: unknown) => createHash("sha256").update(JSON.stringify(snap)).digest("hex");

/** Aprueba solo la versión leída (updatedAt): si alguien guardó en medio, STALE. */
export async function approveMeeting(m: MeetingDetail, userId: string) {
  const snapshot = buildSnapshot(m);
  try {
    await db().meeting.update({
      where: { id: m.id, status: "FINISHED", updatedAt: m.updatedAt },
      data: { status: "APPROVED", approvedById: userId, approvedAt: new Date(), snapshot, snapshotHash: hashSnapshot(snapshot) },
    });
  } catch (e) {
    if ((e as { code?: string })?.code === "P2025") throw new Error("STALE");
    throw e;
  }
}

/* ---------- sugerencias de la IA ---------- */

export const suggestionsOf = (m: { aiSuggestions: unknown }) =>
  (isRecord(m.aiSuggestions) && Array.isArray(m.aiSuggestions.items) ? (m.aiSuggestions.items as Suggestion[]) : []);

/** Marca una sugerencia; aceptar una decisión/conclusión la agrega a Conclusiones. Las tareas se aceptan creando la tarea. */
export async function resolveSuggestion(m: MeetingDetail, suggestionId: string, state: "accepted" | "dismissed", text?: string) {
  const items = suggestionsOf(m);
  const item = items.find((i) => i.id === suggestionId && i.state === "pending");
  if (!item) throw new Error("SUGGESTION_NOT_FOUND");
  const next = items.map((i) => (i.id === suggestionId ? { ...i, state } : i));
  const data: Prisma.MeetingUpdateInput = { aiSuggestions: { ...(m.aiSuggestions as object), items: next } as Prisma.InputJsonValue };
  if (state === "accepted" && (item.kind === "decision" || item.kind === "conclusion")) {
    const conclusions = Array.isArray(m.conclusions) ? (m.conclusions as unknown[]) : [];
    data.conclusions = [...conclusions, { id: shortId(), text: (text?.trim() || item.text).slice(0, 2000) }] as Prisma.InputJsonValue;
  }
  await db().meeting.update({ where: { id: m.id, status: { not: "APPROVED" } }, data });
}

/* ---------- firmas ---------- */

export const SIGNER_ROLES = ["PRESIDE", "SECRETARIA"] as const;

/** Firmantes requeridos: preside y secretaría de la versión aprobada, si son personas de kliniu. */
export function requiredSigners(m: { snapshot: unknown }) {
  const parts = isRecord(m.snapshot) && Array.isArray(m.snapshot.participants) ? (m.snapshot.participants as { userId: string | null; name: string; role: string }[]) : [];
  return SIGNER_ROLES.flatMap((role) => {
    const p = parts.find((x) => x.role === role && x.userId);
    return p ? [{ role, userId: p.userId as string, name: p.name }] : [];
  });
}

export async function signMeeting(m: MeetingDetail, user: { id: string }, raw: unknown, evidence: { ip: string | null; userAgent: string | null }) {
  if (m.status !== "APPROVED" || !m.snapshotHash) throw new Error("NOT_APPROVED");
  if (!isRecord(raw)) throw new Error("INVALID_BODY");
  const signer = requiredSigners(m).find((s) => s.role === raw.role && s.userId === user.id);
  if (!signer) throw new Error("NOT_SIGNER");
  if (raw.consent !== true) throw new Error("NO_CONSENT");
  if (raw.hash !== m.snapshotHash) throw new Error("HASH_MISMATCH");
  const sig = raw.signatureData;
  // PNG del SignaturePad; ~300 KB es de sobra para un trazo.
  if (typeof sig !== "string" || !sig.startsWith("data:image/png;base64,") || sig.length > 300_000) throw new Error("INVALID_SIGNATURE");
  try {
    await db().meetingSignature.create({
      data: {
        meetingId: m.id, userId: user.id, role: signer.role, signatureData: sig, contentHash: m.snapshotHash,
        ip: evidence.ip?.slice(0, 80) ?? null, userAgent: evidence.userAgent?.slice(0, 400) ?? null,
      },
    });
  } catch (e) {
    if ((e as { code?: string })?.code === "P2002") throw new Error("ALREADY_SIGNED");
    throw e;
  }
}

export const deleteMeeting = (id: string) => db().meeting.delete({ where: { id, status: { not: "APPROVED" } } });

/** Personas de kliniu que se pueden convocar o asignar (todo el personal activo, sin regla de área). */
export const listStaff = () =>
  db().user.findMany({
    where: { status: "ACTIVE", role: { not: "CUSTOMER" } },
    select: { id: true, fullName: true, email: true },
    orderBy: { fullName: "asc" },
    take: 1000,
  });

/* ---------- plantillas ---------- */

export async function listTemplates() {
  const rows = await db().meetingTemplate.findMany({ orderBy: [{ position: "asc" }, { createdAt: "asc" }] });
  if (rows.length) return rows;
  // Primera vez: siembra las plantillas base.
  await db().meetingTemplate.createMany({ data: DEFAULT_TEMPLATES.map((t, i) => ({ ...t, position: i })) });
  return db().meetingTemplate.findMany({ orderBy: [{ position: "asc" }, { createdAt: "asc" }] });
}

export function parseTemplateInput(raw: unknown) {
  if (!isRecord(raw)) throw new Error("INVALID_BODY");
  const name = text(raw.name, 120);
  if (!name) throw new Error("MISSING_TEMPLATE");
  const color = typeof raw.color === "string" && /^#[0-9a-fA-F]{6}$/.test(raw.color) ? raw.color : "#27B1B8";
  const agenda = (Array.isArray(raw.agenda) ? raw.agenda : []).flatMap((a) => {
    const t = text(a, 300);
    return t ? [t] : [];
  }).slice(0, 60);
  return { name, color, agenda };
}
