export type MeetingStatus = "DRAFT" | "SCHEDULED" | "FINISHED" | "APPROVED";

export const STATUS: Record<MeetingStatus, { label: string; cls: string }> = {
  DRAFT: { label: "Borrador", cls: "bg-[#F1F5F9] text-[#64748B]" },
  SCHEDULED: { label: "Programada", cls: "bg-[#DBEAFE] text-[#1D4ED8]" },
  FINISHED: { label: "Finalizada", cls: "bg-[#FEF3C7] text-[#B45309]" },
  APPROVED: { label: "Aprobada", cls: "bg-[#DCFCE7] text-[#15803D]" },
};
export const MODALITY: Record<string, string> = { PRESENCIAL: "Presencial", VIRTUAL: "Virtual", HIBRIDA: "Híbrida" };
export const ROLE: Record<string, string> = { PRESIDE: "Preside", SECRETARIA: "Secretaría", ASISTENTE: "Asistente", INVITADO: "Invitado", EXPOSITOR: "Expositor" };
export const ATTENDANCE: Record<string, string> = { PENDIENTE: "Pendiente", ASISTIO: "Asistió", AUSENTE: "Ausente", EXCUSADO: "Excusado" };
export const AGENDA_STATUS: Record<string, string> = { PENDIENTE: "Pendiente", TRATADO: "Tratado", APLAZADO: "Aplazado" };
export const PRIORITY: Record<string, string> = { LOW: "Baja", MEDIUM: "Media", HIGH: "Alta", URGENT: "Urgente" };
export const TASK_STATUS: Record<string, string> = { PENDING: "Pendiente", IN_PROGRESS: "En proceso", COMPLETED: "Completada" };

export const actaNumber = (n: number) => `ACTA-${String(n).padStart(3, "0")}`;
/** Fecha civil de Bogotá (YYYY-MM-DD) desde el ISO guardado. */
export const civil = (iso: string) => new Date(new Date(iso).getTime() - 5 * 3600 * 1000).toISOString().slice(0, 10);
export const longDate = (iso: string) =>
  new Date(iso).toLocaleDateString("es-CO", { timeZone: "America/Bogota", weekday: "long", day: "numeric", month: "long", year: "numeric" });
export const fmtTime = (hm: string | null) => {
  if (!hm) return "";
  const [h, m] = hm.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h >= 12 ? "p. m." : "a. m."}`;
};
