import { createPlannerTask, deletePlannerTask, PLANNER_PRIORITIES } from "@/lib/planner";
import { canSeeMeeting, getMeeting, MEETING_ERRORS, resolveSuggestion, suggestionsOf } from "@/lib/meetings";
import { createNotification } from "@/lib/notifications";
import { broadcastPanelUpdate } from "@/lib/realtime";
import { prisma } from "@/lib/prisma";
import type { PlannerPriority } from "@/generated/prisma/client";
import { forbidden, meetingAccess } from "../../access";

type Ctx = { params: Promise<{ id: string }> };
const fail = (code: string, status = 400) => Response.json({ error: MEETING_ERRORS[code] }, { status });

/** Las tareas de la reunión son PlannerTask normales (aparecen en Tareas) enlazadas con meetingId. */
async function editableMeeting(ctx: Ctx) {
  const a = await meetingAccess();
  if (!a.ok) return { res: a.res };
  if (!a.perm.canEdit) return { res: forbidden() };
  const meeting = await getMeeting((await ctx.params).id);
  if (!meeting || !canSeeMeeting(meeting, a.user.id, a.perm.canView)) return { res: Response.json({ error: "Reunión no encontrada" }, { status: 404 }) };
  if (meeting.status === "APPROVED") return { res: fail("APPROVED", 409) };
  return { a, meeting };
}

export async function POST(request: Request, ctx: Ctx) {
  const r = await editableMeeting(ctx);
  if (!r.a) return r.res;
  const { a, meeting } = r;
  const body = await request.json().catch(() => null);
  const title = typeof body?.title === "string" ? body.title.trim().slice(0, 300) : "";
  const assigneeId = typeof body?.assigneeId === "string" ? body.assigneeId : "";
  if (!title || !assigneeId) return fail("MISSING_TASK");
  const assignee = await prisma!.user.findFirst({ where: { id: assigneeId, status: "ACTIVE", role: { not: "CUSTOMER" } }, select: { id: true } });
  if (!assignee) return fail("MISSING_TASK");
  const priority: PlannerPriority = PLANNER_PRIORITIES.includes(body?.priority) ? body.priority : "MEDIUM";
  // Aceptar una tarea sugerida por la IA: se valida antes de crear para no duplicar.
  const suggestionId = typeof body?.suggestionId === "string" ? body.suggestionId : null;
  if (suggestionId && !suggestionsOf(meeting).some((i) => i.id === suggestionId && i.state === "pending")) return fail("SUGGESTION_NOT_FOUND", 409);

  const task = await createPlannerTask({
    title,
    description: `Acordada en ACTA-${String(meeting.number).padStart(3, "0")} · ${meeting.title}`,
    priority,
    dueDate: body?.dueDate,
    assigneeIds: [assigneeId],
    createdById: a.user.id,
    meetingId: meeting.id,
  });
  if (assigneeId !== a.user.id) {
    createNotification({
      eventKey: "task.assigned",
      title: `Te asignaron una tarea: ${task.title}`,
      detail: `${a.user.fullName} te la asignó en la reunión «${meeting.title}»`,
      href: "/panel/tareas",
      targetUserId: assigneeId,
      createdById: a.user.id,
      metadata: { taskId: task.id, meetingId: meeting.id },
    }).catch(() => {});
  }
  if (suggestionId) {
    const fresh = await getMeeting(meeting.id);
    if (fresh) await resolveSuggestion(fresh, suggestionId, "accepted").catch(() => {});
  }
  broadcastPanelUpdate("planner").catch(() => {});
  return Response.json({ meeting: await getMeeting(meeting.id) });
}

export async function DELETE(request: Request, ctx: Ctx) {
  const r = await editableMeeting(ctx);
  if (!r.a) return r.res;
  const taskId = new URL(request.url).searchParams.get("taskId") ?? "";
  if (!r.meeting.tasks.some((t) => t.id === taskId)) return fail("TASK_NOT_FOUND", 404);
  await deletePlannerTask(taskId);
  broadcastPanelUpdate("planner").catch(() => {});
  return Response.json({ meeting: await getMeeting(r.meeting.id) });
}
