import {
  approveMeeting, canSaveChair, canSeeMeeting, deleteMeeting, getMeeting, isPresident, listStaff, MEETING_ERRORS, parseMeetingInput,
  requiredSigners, resolveSuggestion, setMeetingStatus, updateMeeting,
} from "@/lib/meetings";
import { removeDocs } from "@/lib/meetings-docs";
import { lastInvite, sendMeetingInvites } from "@/lib/meetings-invite";
import { prisma } from "@/lib/prisma";
import { forbidden, meetingAccess, meetingError } from "../access";

type Ctx = { params: Promise<{ id: string }> };
const notFound = () => Response.json({ error: "Reunión no encontrada" }, { status: 404 });

export async function GET(_: Request, { params }: Ctx) {
  const a = await meetingAccess();
  if (!a.ok) return a.res;
  const meeting = await getMeeting((await params).id);
  if (!meeting || !canSeeMeeting(meeting, a.user.id, a.perm.canView)) return notFound();
  const approved = meeting.status === "APPROVED";
  return Response.json({
    meeting,
    permission: a.perm,
    canEdit: a.perm.canEdit && !approved,
    canApprove: !approved && (a.superAdmin || isPresident(meeting, a.user.id)),
    staff: a.perm.canEdit && !approved ? await listStaff() : [],
    signers: requiredSigners(meeting),
    currentUserId: a.user.id,
    invitedAt: (await lastInvite(meeting.id))?.createdAt ?? null,
  });
}

/** body.action: "status" (value) | "approve" | "suggestion" (suggestionId, state, text?) | ausente = guardar todo el formulario. */
export async function PATCH(request: Request, { params }: Ctx) {
  const a = await meetingAccess();
  if (!a.ok) return a.res;
  const { id } = await params;
  const meeting = await getMeeting(id);
  if (!meeting || !canSeeMeeting(meeting, a.user.id, a.perm.canView)) return notFound();
  if (meeting.status === "APPROVED") return Response.json({ error: MEETING_ERRORS.APPROVED }, { status: 409 });
  const body = await request.json().catch(() => null);
  try {
    if (body?.action === "approve") {
      if (!a.superAdmin && !isPresident(meeting, a.user.id)) return Response.json({ error: MEETING_ERRORS.NOT_PRESIDENT }, { status: 403 });
      if (meeting.status !== "FINISHED") return Response.json({ error: MEETING_ERRORS.NOT_FINISHED }, { status: 400 });
      await approveMeeting(meeting, a.user.id);
    } else if (!a.perm.canEdit) {
      return forbidden();
    } else if (body?.action === "suggestion") {
      const state = body.state === "accepted" ? "accepted" : body.state === "dismissed" ? "dismissed" : null;
      if (!state || typeof body.suggestionId !== "string") return Response.json({ error: MEETING_ERRORS.INVALID_BODY }, { status: 400 });
      await resolveSuggestion(meeting, body.suggestionId, state, typeof body.text === "string" ? body.text : undefined);
    } else if (body?.action === "status") {
      await setMeetingStatus(id, body.value);
    } else {
      const input = parseMeetingInput(body);
      if (!a.superAdmin && !canSaveChair(meeting, input.participants, a.user.id)) return Response.json({ error: MEETING_ERRORS.CHAIR_LOCKED }, { status: 403 });
      await updateMeeting(id, input, meeting.updatedAt);
    }
    return Response.json({ meeting: await getMeeting(id) });
  } catch (e) {
    return meetingError(e);
  }
}

/** ?notify=1: antes de borrar, envía la cancelación a quienes ya recibieron la invitación. */
export async function DELETE(request: Request, { params }: Ctx) {
  const a = await meetingAccess();
  if (!a.ok) return a.res;
  if (!a.perm.canDelete) return forbidden();
  const { id } = await params;
  const meeting = await getMeeting(id);
  if (!meeting || !canSeeMeeting(meeting, a.user.id, a.perm.canView)) return notFound();
  try {
    const paths = (await prisma!.meetingDocument.findMany({ where: { meetingId: id }, select: { path: true } })).map((d) => d.path);
    let cancelled: string[] = [];
    if (new URL(request.url).searchParams.get("notify") === "1" && meeting.startTime && (await lastInvite(id))) {
      // Si el correo falla, la reunión igual se borra: se avisa en la respuesta.
      cancelled = (await sendMeetingInvites(meeting, "cancel").catch((e) => { console.error("[reuniones] cancelación", e); return { sent: [] }; })).sent;
    }
    await deleteMeeting(id);
    await removeDocs(paths).catch((e) => console.error("[reuniones] storage remove", e));
    return Response.json({ ok: true, cancelled });
  } catch (e) {
    return meetingError(e);
  }
}
