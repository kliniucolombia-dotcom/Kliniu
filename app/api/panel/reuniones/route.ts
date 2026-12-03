import { createMeeting, listMeetings } from "@/lib/meetings";
import { forbidden, meetingAccess, meetingError } from "./access";

export async function GET() {
  const a = await meetingAccess();
  if (!a.ok) return a.res;
  return Response.json({ meetings: await listMeetings(a.user.id, a.perm.canView), permission: a.perm });
}

export async function POST(request: Request) {
  const a = await meetingAccess();
  if (!a.ok) return a.res;
  if (!a.perm.canCreate) return forbidden();
  const body = await request.json().catch(() => null);
  try {
    const templateId = typeof body?.templateId === "string" ? body.templateId : null;
    return Response.json({ meeting: await createMeeting(templateId, a.user) });
  } catch (e) {
    return meetingError(e);
  }
}
