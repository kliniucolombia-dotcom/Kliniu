import { prisma } from "@/lib/prisma";
import { listTemplates, parseTemplateInput } from "@/lib/meetings";
import { forbidden, meetingAccess, meetingError } from "../access";

export async function GET() {
  const a = await meetingAccess();
  if (!a.ok) return a.res;
  if (!a.perm.canView && !a.perm.canCreate) return forbidden();
  return Response.json({ templates: await listTemplates(), permission: a.perm });
}

export async function POST(request: Request) {
  const a = await meetingAccess();
  if (!a.ok) return a.res;
  if (!a.perm.canEdit) return forbidden();
  try {
    const data = parseTemplateInput(await request.json().catch(() => null));
    const last = await prisma!.meetingTemplate.findFirst({ orderBy: { position: "desc" }, select: { position: true } });
    return Response.json({ template: await prisma!.meetingTemplate.create({ data: { ...data, position: (last?.position ?? -1) + 1 } }) });
  } catch (e) {
    return meetingError(e);
  }
}
