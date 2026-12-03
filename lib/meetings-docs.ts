import { createSupabaseStorageClient } from "@/lib/supabase-storage";
import { DOC_TYPES, matchesMagic } from "@/lib/maintenance-upload";
import { AUDIO_MAX_BYTES, AUDIO_TYPES, isAudio, matchesAudioMagic } from "@/lib/meetings-audio";

/**
 * Documentos de reuniones en el bucket PRIVADO "reuniones".
 * El navegador sube directo con URL firmada (evita el límite de 4,5 MB de Vercel);
 * al confirmar, el servidor revisa tamaño, tipo y primeros bytes del objeto ya subido.
 */
export const MEETINGS_BUCKET = "reuniones";
export const DOC_MAX_BYTES = 25 * 1024 * 1024;
const IMAGE_MAGIC: Record<string, (h: Buffer) => boolean> = {
  "image/jpeg": (h) => h[0] === 0xff && h[1] === 0xd8 && h[2] === 0xff,
  "image/png": (h) => h[0] === 0x89 && h[1] === 0x50 && h[2] === 0x4e && h[3] === 0x47,
  "image/webp": (h) => h.subarray(0, 4).toString() === "RIFF" && h.subarray(8, 12).toString() === "WEBP",
};
const EXT: Record<string, string> = { ...DOC_TYPES, ...AUDIO_TYPES, "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
/** Grabaciones: hasta 50 MB; el resto de documentos, 25 MB. */
const maxBytes = (mimeType: string) => (isAudio(mimeType) ? AUDIO_MAX_BYTES : DOC_MAX_BYTES);

function storage() {
  const sb = createSupabaseStorageClient();
  if (!sb) throw new Error("STORAGE_NOT_CONFIGURED");
  return sb.storage.from(MEETINGS_BUCKET);
}

export async function startUpload(meetingId: string, mimeType: unknown, size: unknown) {
  if (typeof mimeType !== "string" || !Object.hasOwn(EXT, mimeType)) throw new Error("INVALID_FILE_TYPE");
  if (typeof size !== "number" || size <= 0 || size > maxBytes(mimeType)) throw new Error("FILE_TOO_LARGE");
  const path = `${meetingId}/${Date.now()}-${crypto.randomUUID()}.${EXT[mimeType]}`;
  const { data, error } = await storage().createSignedUploadUrl(path);
  if (error || !data) throw new Error(error?.message ?? "UPLOAD_URL_FAILED");
  return { path, signedUrl: data.signedUrl };
}

/** Verifica el objeto subido. Si no pasa, lo borra. Devuelve tipo y tamaño REALES (no los del cliente). */
export async function verifyUpload(meetingId: string, path: unknown) {
  if (typeof path !== "string" || !path.startsWith(`${meetingId}/`) || path.includes("..")) throw new Error("INVALID_PATH");
  const bucket = storage();
  const file = path.slice(meetingId.length + 1);
  const { data: list } = await bucket.list(meetingId, { search: file, limit: 1 });
  const meta = list?.find((o) => o.name === file)?.metadata as { size?: number; mimetype?: string } | undefined;
  if (!meta) throw new Error("NOT_UPLOADED");
  const size = Number(meta.size ?? 0);
  const mimeType = String(meta.mimetype ?? "");
  const signed = await bucket.createSignedUrl(path, 60);
  const head = signed.data
    ? Buffer.from(await (await fetch(signed.data.signedUrl, { headers: { Range: "bytes=0-15" } })).arrayBuffer())
    : Buffer.alloc(0);
  const magic = IMAGE_MAGIC[mimeType] ? IMAGE_MAGIC[mimeType](head) : isAudio(mimeType) ? matchesAudioMagic(mimeType, head) : matchesMagic(mimeType, head);
  const ok = size > 0 && Object.hasOwn(EXT, mimeType) && size <= maxBytes(mimeType) && path.endsWith(`.${EXT[mimeType]}`) && magic;
  if (!ok) {
    await bucket.remove([path]);
    throw new Error("INVALID_FILE_TYPE");
  }
  return { size, mimeType };
}

/** Enlace temporal de 5 minutos. */
export async function signedDocUrl(path: string) {
  const { data, error } = await storage().createSignedUrl(path, 300);
  if (error || !data) throw new Error(error?.message ?? "SIGN_FAILED");
  return data.signedUrl;
}

export async function removeDocs(paths: string[]) {
  if (paths.length) await storage().remove(paths);
}
