import { canSeeMeeting, getMeeting, MEETING_ERRORS, signMeeting } from "@/lib/meetings";
import { getClientIp } from "@/lib/rate-limit";
import { meetingAccess } from "../../access";

type Ctx = { params: Promise<{ id: string }> };
const STATUS: Record<string, number> = { NOT_SIGNER: 403, ALREADY_SIGNED: 409, HASH_MISMATCH: 409, NOT_APPROVED: 409 };

/** Firma del acta aprobada: solo preside/secretaría con su propia sesión. No requiere el módulo. */
export async function POST(request: Request, { params }: Ctx) {
  const a = await meetingAccess();
  if (!a.ok) return a.res;
  const meeting = await getMeeting((await params).id);
  if (!meeting || !canSeeMeeting(meeting, a.user.id, a.perm.canView)) return Response.json({ error: "Reunión no encontrada" }, { status: 404 });
  try {
    await signMeeting(meeting, a.user, await request.json().catch(() => null), {
      ip: getClientIp(request),
      userAgent: request.headers.get("user-agent"),
    });
    return Response.json({ meeting: await getMeeting(meeting.id) });
  } catch (e) {
    const code = e instanceof Error ? e.message : "";
    if (MEETING_ERRORS[code]) return Response.json({ error: MEETING_ERRORS[code] }, { status: STATUS[code] ?? 400 });
    throw e;
  }
}
