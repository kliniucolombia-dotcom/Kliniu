/**
 * Invitaciones de calendario (.ics, RFC 5545) para reuniones. Puro: sin BD ni red, lo prueba el E2E.
 * Bogotá no tiene horario de verano: hora local = UTC-5 todo el año.
 */

export type IcsMethod = "PUBLISH" | "REQUEST" | "CANCEL";
export type IcsMeeting = {
  id: string;
  number: number;
  title: string;
  date: Date;
  startTime: string | null;
  endTime: string | null;
  modality: string;
  location: string | null;
  link: string | null;
  updatedAt: Date;
  agenda: unknown;
  participants: { name: string; email: string | null; role: string }[];
};

export const ORGANIZER_EMAIL = "notificaciones@kliniu.com";
const BOGOTA_OFFSET_H = 5;
const pad = (n: number) => String(n).padStart(2, "0");

/** Día civil en Bogotá (YYYY-MM-DD) del DateTime guardado. */
const civilDay = (d: Date) => new Date(d.getTime() - BOGOTA_OFFSET_H * 3600_000).toISOString().slice(0, 10);

const utcStamp = (d: Date) =>
  `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;

/** Inicio y fin en UTC. Sin hora de fin: dura 1 hora. Fin antes del inicio: también 1 hora. */
export function meetingWindow(m: Pick<IcsMeeting, "date" | "startTime" | "endTime">) {
  if (!m.startTime) return null;
  const [y, mo, d] = civilDay(m.date).split("-").map(Number);
  const at = (hm: string) => {
    const [h, mi] = hm.split(":").map(Number);
    return new Date(Date.UTC(y, mo - 1, d, h + BOGOTA_OFFSET_H, mi));
  };
  const start = at(m.startTime);
  const end = m.endTime ? at(m.endTime) : null;
  return { start, end: end && end > start ? end : new Date(start.getTime() + 3600_000) };
}

/** Escapa texto según RFC 5545 (\ ; , y saltos de línea). */
export const icsText = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

/** Parte líneas de más de 75 octetos (UTF-8) con CRLF + espacio, sin cortar caracteres multibyte. */
export function foldLine(line: string) {
  const out: string[] = [];
  let cur = "";
  let bytes = 0;
  for (const ch of line) {
    const b = Buffer.byteLength(ch);
    if (bytes + b > (out.length ? 74 : 75)) {
      out.push(cur);
      cur = "";
      bytes = 0;
    }
    cur += ch;
    bytes += b;
  }
  out.push(cur);
  return out.join("\r\n ");
}

const ROLE_ICS: Record<string, string> = { PRESIDE: "CHAIR", INVITADO: "OPT-PARTICIPANT" };

export function buildIcs(m: IcsMeeting, method: IcsMethod, opts: { panelUrl: string; now?: Date }) {
  const win = meetingWindow(m);
  if (!win) throw new Error("NO_START_TIME");
  const now = opts.now ?? new Date();
  const acta = `ACTA-${String(m.number).padStart(3, "0")}`;
  const agenda = Array.isArray(m.agenda)
    ? (m.agenda as { title?: unknown }[]).map((a, i) => (typeof a?.title === "string" && a.title.trim() ? `${i + 1}. ${a.title.trim()}` : "")).filter(Boolean)
    : [];
  const description = [
    `${acta} — ${m.title}`,
    agenda.length ? `\nOrden del día:\n${agenda.join("\n")}` : "",
    m.link ? `\nEnlace: ${m.link}` : "",
    `\nVer en el panel: ${opts.panelUrl}`,
  ].join("\n");
  const where = [m.location, m.modality !== "PRESENCIAL" ? m.link : null].filter(Boolean).join(" · ");

  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Kliniu//Reuniones//ES",
    "CALSCALE:GREGORIAN",
    `METHOD:${method}`,
    "BEGIN:VEVENT",
    `UID:reunion-${m.id}@kliniu.com`,
    // Mayor en cada cambio: el calendario reemplaza la cita en vez de duplicarla. La cancelación siempre gana.
    `SEQUENCE:${Math.floor((method === "CANCEL" ? now : m.updatedAt).getTime() / 1000)}`,
    `DTSTAMP:${utcStamp(now)}`,
    `DTSTART:${utcStamp(win.start)}`,
    `DTEND:${utcStamp(win.end)}`,
    `SUMMARY:${icsText(m.title)}`,
    `DESCRIPTION:${icsText(description)}`,
    ...(where ? [`LOCATION:${icsText(where)}`] : []),
    ...(m.link ? [`URL:${m.link.replace(/[\r\n]/g, "")}`] : []),
    `ORGANIZER;CN=Kliniu:mailto:${ORGANIZER_EMAIL}`,
    ...inviteRecipients(m.participants).map(
      (p) => `ATTENDEE;CN="${p.name.replace(/["\r\n]/g, "")}";ROLE=${ROLE_ICS[p.role] ?? "REQ-PARTICIPANT"};PARTSTAT=NEEDS-ACTION;RSVP=TRUE:mailto:${p.email}`,
    ),
    `STATUS:${method === "CANCEL" ? "CANCELLED" : "CONFIRMED"}`,
    "TRANSP:OPAQUE",
    ...(method === "CANCEL"
      ? []
      : ["BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${icsText(m.title)}`, "TRIGGER:-PT15M", "END:VALARM"]),
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return lines.map(foldLine).join("\r\n") + "\r\n";
}

/** Participantes con correo válido, sin repetir (un mismo correo puede estar dos veces). */
export function inviteRecipients(participants: IcsMeeting["participants"]) {
  const seen = new Set<string>();
  return participants.flatMap((p) => {
    const email = p.email?.trim().toLowerCase() ?? "";
    if (!/^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/.test(email) || seen.has(email)) return [];
    seen.add(email);
    return [{ name: p.name, email, role: p.role }];
  });
}
