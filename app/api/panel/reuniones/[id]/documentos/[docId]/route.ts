import { prisma } from "@/lib/prisma";
import { canSeeMeeting, getMeeting, MEETING_ERRORS } from "@/lib/meetings";
import { removeDocs, signedDocUrl } from "@/lib/meetings-docs";
import { forbidden, meetingAccess } from "../../../access";

type Ctx = { params: Promise<{ id: string; docId: string }> };
const notFound = () => Response.json({ error: "Documento no encontrado" }, { status: 404 });

async function load(ctx: Ctx) {
  const a = await meetingAccess();
  if (!a.ok) return { res: a.res };
  const { id, docId } = await ctx.params;
  const meeting = await getMeeting(id);
  if (!meeting || !canSeeMeeting(meeting, a.user.id, a.perm.canView)) return { res: notFound() };
  const doc = await prisma!.meetingDocument.findFirst({ where: { id: docId, meetingId: id } });
  if (!doc) return { res: notFound() };
  return { a, meeting, doc };
}

/** Redirige a un enlace temporal (5 min). Solo quien puede ver la reunión. */
export async function GET(_: Request, ctx: Ctx) {
  const r = await load(ctx);
  if (!r.doc) return r.res;
  // Response.redirect() trae headers inmutables: se arma a mano para poner no-store.
  return new Response(null, { status: 302, headers: { Location: await signedDocUrl(r.doc.path), "Cache-Control": "no-store" } });
}

export async function DELETE(_: Request, ctx: Ctx) {
  const r = await load(ctx);
  if (!r.doc) return r.res;
  if (!r.a.perm.canEdit) return forbidden();
  if (r.meeting.status === "APPROVED") return Response.json({ error: MEETING_ERRORS.APPROVED }, { status: 409 });
  await prisma!.meetingDocument.delete({ where: { id: r.doc.id } });
  await removeDocs([r.doc.path]).catch((e) => console.error("[reuniones/documentos] storage remove", e));
  return Response.json({ meeting: await getMeeting(r.meeting.id) });
}
