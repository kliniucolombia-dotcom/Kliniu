import { canSeeMeeting, getMeeting } from "@/lib/meetings";
import { buildIcs } from "@/lib/meetings-calendar";
import { SITE_URL } from "@/lib/site";
import { meetingAccess } from "../../access";

type Ctx = { params: Promise<{ id: string }> };

/** "Agregar a mi calendario": descarga el .ics de la reunión (cualquiera que pueda verla). */
export async function GET(_: Request, { params }: Ctx) {
  const a = await meetingAccess();
  if (!a.ok) return a.res;
  const meeting = await getMeeting((await params).id);
  if (!meeting || !canSeeMeeting(meeting, a.user.id, a.perm.canView)) return Response.json({ error: "Reunión no encontrada" }, { status: 404 });
  if (!meeting.startTime) return Response.json({ error: "La reunión no tiene hora de inicio" }, { status: 400 });
  const base = SITE_URL.startsWith("http") ? SITE_URL : `https://${SITE_URL}`;
  const ics = buildIcs(meeting, "PUBLISH", { panelUrl: `${base}/panel/reuniones/${meeting.id}` });
  return new Response(ics, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `attachment; filename="reunion-${String(meeting.number).padStart(3, "0")}.ics"`,
      "Cache-Control": "no-store",
    },
  });
}
