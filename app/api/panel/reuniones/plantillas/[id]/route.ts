import { prisma } from "@/lib/prisma";
import { parseTemplateInput } from "@/lib/meetings";
import { forbidden, meetingAccess, meetingError } from "../../access";

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Ctx) {
  const a = await meetingAccess();
  if (!a.ok) return a.res;
  if (!a.perm.canEdit) return forbidden();
  try {
    const data = parseTemplateInput(await request.json().catch(() => null));
    return Response.json({ template: await prisma!.meetingTemplate.update({ where: { id: (await params).id }, data }) });
  } catch (e) {
    if ((e as { code?: string })?.code === "P2025") return Response.json({ error: "Plantilla no encontrada" }, { status: 404 });
    return meetingError(e);
  }
}

export async function DELETE(_: Request, { params }: Ctx) {
  const a = await meetingAccess();
  if (!a.ok) return a.res;
  if (!a.perm.canEdit) return forbidden();
  await prisma!.meetingTemplate.deleteMany({ where: { id: (await params).id } });
  return Response.json({ ok: true });
}
