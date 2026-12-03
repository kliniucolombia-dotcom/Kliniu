import { prisma } from "@/lib/prisma";
import { canSeeMeeting, getMeeting, MEETING_ERRORS } from "@/lib/meetings";
import { isAudio, transcribeRecording } from "@/lib/meetings-audio";
import { signedDocUrl } from "@/lib/meetings-docs";
import { TRANSCRIPT_MAX } from "@/lib/meetings-ai";
import { checkRateLimit } from "@/lib/rate-limit";
import { forbidden, meetingAccess } from "../../access";

// Una hora de audio: ~20-40 s de ffmpeg + trozos transcritos en paralelo.
export const maxDuration = 300;

type Ctx = { params: Promise<{ id: string }> };
const err = (error: string, status: number, code?: string) => Response.json({ error, code }, { status });
const ERRORS: Record<string, [string, number]> = {
  AI_NOT_CONFIGURED: ["La IA no está configurada (OPENAI_API_KEY)", 503],
  FFMPEG_MISSING: ["El conversor de audio no está instalado en el servidor", 503],
  DOWNLOAD_FAILED: ["No se pudo leer la grabación guardada. Intenta de nuevo", 502],
  AUDIO_UNREADABLE: ["No se pudo leer el audio. Prueba exportarlo como mp3 o m4a", 422],
  AUDIO_TOO_LONG: ["La grabación supera 3 horas", 422],
};

/**
 * Transcribe una grabación ya subida a los documentos de la reunión y guarda el texto como transcripción.
 * Body: { docId, replace? }. Si ya hay transcripción y no viene replace=true → 409 NEEDS_CONFIRM.
 * 5 por usuario al día (costo).
 */
export async function POST(request: Request, { params }: Ctx) {
  const a = await meetingAccess();
  if (!a.ok) return a.res;
  if (!a.perm.canEdit) return forbidden();
  const meeting = await getMeeting((await params).id);
  if (!meeting || !canSeeMeeting(meeting, a.user.id, a.perm.canView)) return err("Reunión no encontrada", 404);
  if (meeting.status === "APPROVED") return err(MEETING_ERRORS.APPROVED, 409);

  const body = await request.json().catch(() => null);
  const doc = await prisma!.meetingDocument.findFirst({ where: { id: String(body?.docId ?? ""), meetingId: meeting.id } });
  if (!doc || !isAudio(doc.mimeType)) return err("Grabación no encontrada", 404);
  if (meeting.transcript?.trim() && body?.replace !== true) return err("La reunión ya tiene transcripción", 409, "NEEDS_CONFIRM");
  if (!(await checkRateLimit(`meetings-transcribe:${a.user.id}`, 5, 24 * 3600 * 1000))) return err("Llegaste al límite de 5 transcripciones por día", 429);

  try {
    const result = await transcribeRecording({
      url: await signedDocUrl(doc.path),
      participants: meeting.participants.map((p) => p.name),
      title: meeting.title,
    });
    if (!result.text) return err("No se detectó voz en la grabación", 422);
    await prisma!.meeting.update({
      where: { id: meeting.id, status: { not: "APPROVED" } },
      data: { transcript: result.text.slice(0, TRANSCRIPT_MAX) },
    });
    return Response.json({ meeting: await getMeeting(meeting.id), truncated: result.text.length > TRANSCRIPT_MAX });
  } catch (e) {
    const code = e instanceof Error ? e.message : "";
    if (ERRORS[code]) return err(...ERRORS[code]);
    console.error("[reuniones/transcribir]", e);
    return err("La transcripción falló. Intenta de nuevo en un momento", 502);
  }
}
