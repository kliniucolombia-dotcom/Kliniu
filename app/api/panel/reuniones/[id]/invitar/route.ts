import { logAudit } from "@/lib/audit";
import { canSeeMeeting, getMeeting, MEETING_ERRORS } from "@/lib/meetings";
import { inviteRecipients } from "@/lib/meetings-calendar";
import { lastInvite, sendMeetingInvites } from "@/lib/meetings-invite";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { forbidden, meetingAccess } from "../../access";

type Ctx = { params: Promise<{ id: string }> };
const err = (error: string, status = 400) => Response.json({ error }, { status });

/** Envía la invitación con .ics a los participantes con correo. Si ya se había enviado, va como actualización. */
export async function POST(request: Request, { params }: Ctx) {
  const a = await meetingAccess();
  if (!a.ok) return a.res;
  if (!a.perm.canEdit) return forbidden();
  const meeting = await getMeeting((await params).id);
  if (!meeting || !canSeeMeeting(meeting, a.user.id, a.perm.canView)) return err("Reunión no encontrada", 404);
  if (meeting.status === "APPROVED") return err(MEETING_ERRORS.APPROVED, 409);
  if (!meeting.startTime) return err("Ponle hora de inicio a la reunión antes de invitar");
  if (!inviteRecipients(meeting.participants).length) return err("Ningún participante tiene correo");
  if (!(await checkRateLimit(`meetings-invite:${a.user.id}`, 20, 24 * 3600 * 1000))) return err("Llegaste al límite de 20 envíos de invitaciones por día", 429);

  const previous = await lastInvite(meeting.id);
  try {
    const result = await sendMeetingInvites(meeting, previous ? "update" : "invite");
    if (result.sent.length) {
      await logAudit({
        actorId: a.user.id, actorEmail: a.user.email, action: "meeting.invite", entity: "meeting", entityId: meeting.id,
        meta: { kind: previous ? "update" : "invite", sent: result.sent, failed: result.failed }, ip: getClientIp(request),
      });
    }
    if (!result.sent.length) return err("No se pudo enviar ninguna invitación. Intenta de nuevo", 502);
    return Response.json({ ...result, kind: previous ? "update" : "invite", invitedAt: new Date().toISOString() });
  } catch (e) {
    if (e instanceof Error && e.message === "EMAIL_NOT_CONFIGURED") return err("El correo no está configurado (RESEND_API_KEY)", 503);
    console.error("[reuniones/invitar]", e);
    return err("No se pudo enviar la invitación", 502);
  }
}
