import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { canSeeMeeting, getMeeting, MEETING_ERRORS } from "@/lib/meetings";
import { summarizeTranscript, TRANSCRIPT_MIN } from "@/lib/meetings-ai";
import { checkRateLimit } from "@/lib/rate-limit";
import { forbidden, meetingAccess } from "../../access";

export const maxDuration = 120;

type Ctx = { params: Promise<{ id: string }> };
const err = (error: string, status: number) => Response.json({ error }, { status });

/** Resume la transcripción GUARDADA de la reunión. 10 por usuario al día (costo). */
export async function POST(_: Request, { params }: Ctx) {
  const a = await meetingAccess();
  if (!a.ok) return a.res;
  if (!a.perm.canEdit) return forbidden();
  const meeting = await getMeeting((await params).id);
  if (!meeting || !canSeeMeeting(meeting, a.user.id, a.perm.canView)) return err("Reunión no encontrada", 404);
  if (meeting.status === "APPROVED") return err(MEETING_ERRORS.APPROVED, 409);
  if ((meeting.transcript?.length ?? 0) < TRANSCRIPT_MIN) return err("Guarda primero una transcripción (mínimo 200 caracteres)", 400);
  if (!(await checkRateLimit(`meetings-ai:${a.user.id}`, 10, 24 * 3600 * 1000))) return err("Llegaste al límite de 10 resúmenes por día", 429);

  try {
    const result = await summarizeTranscript({
      transcript: meeting.transcript!,
      title: meeting.title,
      date: meeting.date.toISOString().slice(0, 10),
      participants: meeting.participants.map((p) => p.name),
    });
    await prisma!.meeting.update({
      where: { id: meeting.id, status: { not: "APPROVED" } },
      data: {
        aiSuggestions: result as unknown as Prisma.InputJsonValue,
        // El resumen solo se escribe si no hay uno; si ya existe, la pantalla ofrece reemplazarlo.
        ...(meeting.executiveSummary?.trim() ? {} : { executiveSummary: result.summary }),
      },
    });
    return Response.json({ meeting: await getMeeting(meeting.id) });
  } catch (e) {
    const code = e instanceof Error ? e.message : "";
    if (code === "AI_NOT_CONFIGURED") return err("La IA no está configurada (OPENAI_API_KEY)", 503);
    console.error("[reuniones/ia]", e);
    return err("La IA no respondió. Intenta de nuevo en un momento", 502);
  }
}
