import { Resend } from "resend";
import { Body, Button, Column, Container, Head, Heading, Html, Img, Link, Preview, Row, Section, Text, render } from "@react-email/components";
import { SITE_URL } from "@/lib/site";
import { prisma } from "@/lib/prisma";
import { buildIcs, inviteRecipients, meetingWindow, type IcsMeeting } from "@/lib/meetings-calendar";

const resend = process.env.RESEND_API_KEY ? new Resend(process.env.RESEND_API_KEY) : null;
const BASE_URL = SITE_URL.startsWith("http") ? SITE_URL : `https://${SITE_URL}`;
const c = { teal: "#27B1B8", dark: "#0C535B", deep: "#002A2E", ink: "#1A1A1A", muted: "#64748B", soft: "#94A3B8", line: "#E2E8F0", bg: "#F4F6F8", tint: "#F0FAFB", red: "#B91C1C", redBg: "#FEF2F2" };
const MODALITY: Record<string, string> = { PRESENCIAL: "Presencial", VIRTUAL: "Virtual", HIBRIDA: "Híbrida" };
const ROLE: Record<string, string> = { PRESIDE: "Preside", SECRETARIA: "Secretaría", ASISTENTE: "Asistente", INVITADO: "Invitado", EXPOSITOR: "Expositor" };
const MONTHS = ["ENE", "FEB", "MAR", "ABR", "MAY", "JUN", "JUL", "AGO", "SEP", "OCT", "NOV", "DIC"];
const label = { margin: 0, color: c.muted, fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.6 } as const;

const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
/** El padding va en el <td>: varios clientes (Outlook, webmails) ignoran el padding/borde puesto en <table>. */
const Pad = ({ style, children }: { style: React.CSSProperties; children: React.ReactNode }) => (
  <Section><Row><Column style={{ fontFamily: FONT, ...style }}>{children}</Column></Row></Section>
);

export type InviteKind = "invite" | "update" | "cancel";

/** Último envío registrado en la Bitácora (no hay columna en Meeting: así no se toca el schema). */
export const lastInvite = (meetingId: string) =>
  prisma!.auditLog.findFirst({ where: { entity: "meeting", entityId: meetingId, action: "meeting.invite" }, orderBy: { createdAt: "desc" }, select: { createdAt: true } });

function parts(m: IcsMeeting) {
  const win = meetingWindow(m)!;
  const tz = { timeZone: "America/Bogota" } as const;
  const hour = (d: Date) => d.toLocaleTimeString("es-CO", { ...tz, hour: "numeric", minute: "2-digit" });
  const weekday = win.start.toLocaleDateString("es-CO", { ...tz, weekday: "long" });
  const longDay = win.start.toLocaleDateString("es-CO", { ...tz, weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const [, mo, d] = new Date(win.start.getTime() - 5 * 3600_000).toISOString().slice(0, 10).split("-").map(Number);
  return { day: d, month: MONTHS[mo - 1], weekday, longDay: longDay.charAt(0).toUpperCase() + longDay.slice(1), range: `${hour(win.start)} – ${hour(win.end)}` };
}

const COPY: Record<InviteKind, { pill: string; head: string; note: string }> = {
  invite: { pill: "Invitación", head: "Te invitaron a una reunión", note: "Abre el archivo adjunto para agregarla a tu calendario (Google, Outlook o iPhone)." },
  update: { pill: "Actualizada", head: "La reunión cambió", note: "Abre el archivo adjunto: la cita de tu calendario se actualiza con los datos nuevos." },
  cancel: { pill: "Cancelada", head: "La reunión se canceló", note: "Abre el archivo adjunto para quitarla de tu calendario." },
};

export function MeetingInviteEmail({ meeting: m, kind, name, url }: { meeting: IcsMeeting; kind: InviteKind; name: string; url: string }) {
  const t = COPY[kind];
  const p = parts(m);
  const cancel = kind === "cancel";
  const acta = `ACTA-${String(m.number).padStart(3, "0")}`;
  const agenda = Array.isArray(m.agenda)
    ? (m.agenda as { title?: unknown }[]).map((a) => (typeof a?.title === "string" ? a.title.trim() : "")).filter(Boolean)
    : [];
  const virtual = m.modality !== "PRESENCIAL" && !!m.link;
  const place = [m.location, m.modality === "PRESENCIAL" ? null : MODALITY[m.modality]].filter(Boolean).join(" · ") || MODALITY[m.modality];

  return (
    <Html lang="es">
      <Head />
      <Preview>{`${t.pill}: ${m.title} — ${p.longDay}, ${p.range}`}</Preview>
      <Body style={{ margin: 0, backgroundColor: c.bg, fontFamily: FONT }}>
        <Container style={{ maxWidth: 560, margin: "32px auto", backgroundColor: "#fff", borderRadius: 16, overflow: "hidden", border: `1px solid ${c.line}` }}>
          <Pad style={{ backgroundColor: cancel ? c.red : c.dark, padding: "28px 24px", textAlign: "center" }}>
            <Img src={`${BASE_URL}/logo-white.png`} height="26" alt="Kliniu" style={{ margin: "0 auto 18px" }} />
            <Text style={{ display: "inline-block", margin: 0, padding: "4px 12px", borderRadius: 999, backgroundColor: cancel ? "#7F1D1D" : c.teal, color: cancel ? "#fff" : c.deep, fontSize: 11, fontWeight: 700, letterSpacing: 1, textTransform: "uppercase" }}>
              {t.pill}
            </Text>
            <Heading as="h1" style={{ margin: "14px 0 4px", color: "#fff", fontSize: 22, fontWeight: 800, fontFamily: FONT }}>{t.head}</Heading>
            <Text style={{ margin: 0, color: cancel ? "#FECACA" : "#A9E3E6", fontSize: 13 }}>Hola, {name} · {acta}</Text>
          </Pad>

          <Pad style={{ padding: "24px 24px 8px" }}>
            <Row>
              <Column style={{ width: 76, verticalAlign: "top" }}>
                <Pad style={{ width: 64, borderRadius: 12, overflow: "hidden", border: `1px solid ${c.line}`, textAlign: "center" }}>
                  <Text style={{ margin: 0, padding: "4px 0", backgroundColor: cancel ? c.red : c.dark, color: "#fff", fontSize: 11, fontWeight: 800, letterSpacing: 1 }}>{p.month}</Text>
                  <Text style={{ margin: 0, padding: "6px 0 8px", color: cancel ? c.soft : c.deep, fontSize: 26, fontWeight: 800, lineHeight: "28px" }}>{p.day}</Text>
                </Pad>
              </Column>
              <Column style={{ verticalAlign: "top", paddingLeft: 14 }}>
                <Text style={{ margin: 0, color: cancel ? c.soft : c.ink, fontSize: 18, fontWeight: 800, lineHeight: "24px", textDecoration: cancel ? "line-through" : "none" }}>{m.title}</Text>
                <Text style={{ margin: "6px 0 0", color: c.muted, fontSize: 14 }}>{p.longDay}</Text>
                <Text style={{ margin: "2px 0 0", color: cancel ? c.muted : c.dark, fontSize: 14, fontWeight: 700 }}>{p.range} · hora Colombia</Text>
              </Column>
            </Row>
          </Pad>

          <Pad style={{ padding: "8px 24px 0" }}>
            <Pad style={{ backgroundColor: cancel ? c.redBg : c.tint, borderRadius: 12, padding: 16 }}>
              <Text style={label}>Dónde</Text>
              <Text style={{ margin: "6px 0 0", color: c.ink, fontSize: 14, fontWeight: 700 }}>{place}</Text>
              {virtual && !cancel && (
                <Text style={{ margin: "2px 0 0", fontSize: 13 }}><Link href={m.link!} style={{ color: c.dark, wordBreak: "break-all" }}>{m.link}</Link></Text>
              )}
            </Pad>
          </Pad>

          {!cancel && agenda.length > 0 && (
            <Pad style={{ padding: "20px 24px 0" }}>
              <Text style={label}>Orden del día</Text>
              {agenda.map((item, i) => (
                <Row key={i} style={{ borderBottom: i < agenda.length - 1 ? `1px solid ${c.line}` : "none" }}>
                  <Column style={{ width: 28, padding: "9px 0", verticalAlign: "top" }}>
                    <Text style={{ margin: 0, width: 20, height: 20, lineHeight: "20px", borderRadius: 999, backgroundColor: c.tint, color: c.dark, fontSize: 11, fontWeight: 800, textAlign: "center" }}>{i + 1}</Text>
                  </Column>
                  <Column style={{ padding: "9px 0" }}><Text style={{ margin: 0, color: c.ink, fontSize: 14 }}>{item}</Text></Column>
                </Row>
              ))}
            </Pad>
          )}

          {!cancel && m.participants.length > 0 && (
            <Pad style={{ padding: "20px 24px 0" }}>
              <Text style={label}>Participantes ({m.participants.length})</Text>
              <Text style={{ margin: "6px 0 0", color: c.ink, fontSize: 14, lineHeight: "22px" }}>
                {m.participants.map((x, i) => (
                  <span key={i}>{i > 0 && <span style={{ color: c.soft }}> · </span>}{x.name}{x.role === "PRESIDE" || x.role === "SECRETARIA" ? <span style={{ color: c.muted }}> ({ROLE[x.role]})</span> : null}</span>
                ))}
              </Text>
            </Pad>
          )}

          <Pad style={{ padding: 24 }}>
            {virtual && !cancel && (
              <Button href={m.link!} style={{ display: "block", backgroundColor: c.dark, color: "#fff", padding: "14px 24px", borderRadius: 10, fontSize: 14, fontWeight: 700, textAlign: "center", textDecoration: "none", marginBottom: 10 }}>
                Unirse a la reunión
              </Button>
            )}
            {!cancel && (
              <Button href={url} style={{ display: "block", backgroundColor: c.teal, color: c.deep, padding: "14px 24px", borderRadius: 10, fontSize: 14, fontWeight: 700, textAlign: "center", textDecoration: "none" }}>
                Ver la reunión en el panel
              </Button>
            )}
            <Text style={{ margin: "14px 0 0", color: c.muted, fontSize: 13, textAlign: "center" }}>{t.note}</Text>
          </Pad>

          <Pad style={{ padding: "16px 24px", borderTop: `1px solid ${c.line}` }}>
            <Text style={{ margin: 0, color: c.muted, fontSize: 11, textAlign: "center" }}>Reuniones · Correo automático de Kliniu</Text>
          </Pad>
        </Container>
      </Body>
    </Html>
  );
}

/**
 * Envía la invitación (o actualización/cancelación) a cada participante con correo, uno por uno:
 * así nadie ve los correos de los demás en el "Para". Devuelve a quién se envió y a quién no.
 */
export async function sendMeetingInvites(m: IcsMeeting, kind: InviteKind) {
  if (!resend) throw new Error("EMAIL_NOT_CONFIGURED");
  const url = `${BASE_URL}/panel/reuniones/${m.id}`;
  const method = kind === "cancel" ? "CANCEL" : "REQUEST";
  const ics = buildIcs(m, method, { panelUrl: url });
  const from = process.env.NOTIFICATION_EMAIL_FROM ?? "Kliniu <notificaciones@kliniu.com>";
  const subject = `${kind === "cancel" ? "Cancelada" : kind === "update" ? "Actualizada" : "Invitación"}: ${m.title}`;

  const sent: string[] = [];
  const failed: string[] = [];
  for (const r of inviteRecipients(m.participants)) {
    const { error } = await resend.emails.send({
      from,
      to: r.email,
      subject,
      html: await render(<MeetingInviteEmail meeting={m} kind={kind} name={r.name.split(" ")[0]} url={url} />),
      attachments: [{ filename: kind === "cancel" ? "cancelacion.ics" : "invitacion.ics", content: Buffer.from(ics), contentType: `text/calendar; charset=utf-8; method=${method}` }],
    });
    if (error) { console.error("[reuniones/invitar]", r.email, error); failed.push(r.name); } else sent.push(r.name);
  }
  return { sent, failed, skipped: m.participants.filter((p) => !inviteRecipients([p]).length).map((p) => p.name) };
}
