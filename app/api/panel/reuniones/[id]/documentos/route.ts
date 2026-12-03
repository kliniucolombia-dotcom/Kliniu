import { prisma } from "@/lib/prisma";
import { canSeeMeeting, getMeeting, MEETING_ERRORS } from "@/lib/meetings";
import { startUpload, verifyUpload } from "@/lib/meetings-docs";
import { forbidden, meetingAccess } from "../../access";

type Ctx = { params: Promise<{ id: string }> };
const err = (error: string, status = 400) => Response.json({ error }, { status });
const UPLOAD_ERRORS: Record<string, string> = {
  INVALID_FILE_TYPE: "Tipo de archivo no permitido. Usa PDF, imágenes, Word, Excel, PowerPoint, CSV, TXT o audio (mp3, m4a, ogg, wav, webm)",
  FILE_TOO_LARGE: "El archivo supera el límite (25 MB documentos, 50 MB grabaciones)",
  NOT_UPLOADED: "El archivo no terminó de subir. Intenta de nuevo",
  INVALID_PATH: "Datos inválidos",
  STORAGE_NOT_CONFIGURED: "Storage no configurado",
};

/**
 * Dos pasos: { action: "start", mimeType, size } → URL firmada de subida;
 * el navegador hace PUT directo a Storage; { action: "confirm", path, name } → verifica y registra.
 */
export async function POST(request: Request, { params }: Ctx) {
  const a = await meetingAccess();
  if (!a.ok) return a.res;
  if (!a.perm.canEdit) return forbidden();
  const meeting = await getMeeting((await params).id);
  if (!meeting || !canSeeMeeting(meeting, a.user.id, a.perm.canView)) return err("Reunión no encontrada", 404);
  if (meeting.status === "APPROVED") return err(MEETING_ERRORS.APPROVED, 409);
  const body = await request.json().catch(() => null);
  try {
    if (body?.action === "start") return Response.json(await startUpload(meeting.id, body.mimeType, body.size));
    if (body?.action === "confirm") {
      const name = typeof body.name === "string" && body.name.trim() ? body.name.trim().slice(0, 200) : "documento";
      const { size, mimeType } = await verifyUpload(meeting.id, body.path);
      const doc = await prisma!.meetingDocument.create({ data: { meetingId: meeting.id, path: body.path, name, size, mimeType, uploadedById: a.user.id } });
      return Response.json({ meeting: await getMeeting(meeting.id), docId: doc.id });
    }
    return err(MEETING_ERRORS.INVALID_BODY);
  } catch (e) {
    const code = e instanceof Error ? e.message : "";
    if (UPLOAD_ERRORS[code]) return err(UPLOAD_ERRORS[code]);
    if ((e as { code?: string })?.code === "P2002") return err("Ese archivo ya está registrado", 409);
    console.error("[reuniones/documentos]", e);
    return err("No fue posible subir el archivo", 500);
  }
}
