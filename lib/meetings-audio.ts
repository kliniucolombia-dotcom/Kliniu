import { execFile } from "node:child_process";
import { createWriteStream } from "node:fs";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";
import ffmpegPath from "ffmpeg-static";
import OpenAI, { toFile } from "openai";

/**
 * Grabaciones de reuniones → texto (Fase 3.1).
 * OpenAI acepta máx. 25 MB por archivo: el audio se pasa a Opus mono 16 kHz (~11 MB/hora)
 * y se parte en trozos de 20 min que se transcriben en paralelo.
 */

export const AUDIO_TYPES: Record<string, string> = {
  "audio/mpeg": "mp3",
  "audio/mp4": "m4a",
  "audio/x-m4a": "m4a",
  "audio/m4a": "m4a",
  "audio/aac": "aac",
  "audio/ogg": "ogg",
  "audio/wav": "wav",
  "audio/x-wav": "wav",
  "audio/webm": "webm",
  "video/mp4": "mp4",
  "video/webm": "webm",
};
/** Límite global de Storage del plan actual de Supabase (50 MB por objeto). */
export const AUDIO_MAX_BYTES = 50 * 1024 * 1024;
export const isAudio = (mimeType: string) => Object.hasOwn(AUDIO_TYPES, mimeType);

/** El content-type lo declara el navegador: se compara con los primeros bytes del archivo. */
export function matchesAudioMagic(mimeType: string, h: Buffer) {
  const ascii = (from: number, to: number) => h.subarray(from, to).toString("latin1");
  switch (AUDIO_TYPES[mimeType]) {
    case "mp3": return ascii(0, 3) === "ID3" || (h[0] === 0xff && (h[1] & 0xe0) === 0xe0);
    case "aac": return h[0] === 0xff && (h[1] & 0xf6) === 0xf0;
    case "m4a":
    case "mp4": return ascii(4, 8) === "ftyp";
    case "ogg": return ascii(0, 4) === "OggS";
    case "wav": return ascii(0, 4) === "RIFF" && ascii(8, 12) === "WAVE";
    case "webm": return h[0] === 0x1a && h[1] === 0x45 && h[2] === 0xdf && h[3] === 0xa3;
    default: return false;
  }
}

export const TRANSCRIBE_MODEL = process.env.OPENAI_TRANSCRIBE_MODEL ?? "gpt-transcribe";
const SEGMENT_SECONDS = 20 * 60;
/** 3 horas de grabación como máximo (9 trozos). */
const MAX_SEGMENTS = 9;
const run = promisify(execFile);

/** Descarga la grabación (URL firmada), la parte con ffmpeg y devuelve el texto unido. */
export async function transcribeRecording(input: { url: string; participants: string[]; title: string }) {
  if (!process.env.OPENAI_API_KEY) throw new Error("AI_NOT_CONFIGURED");
  if (!ffmpegPath) throw new Error("FFMPEG_MISSING");
  const dir = await mkdtemp(join(tmpdir(), "meeting-audio-"));
  try {
    const res = await fetch(input.url);
    if (!res.ok || !res.body) throw new Error("DOWNLOAD_FAILED");
    const src = join(dir, "input");
    await pipeline(Readable.fromWeb(res.body as import("node:stream/web").ReadableStream), createWriteStream(src));

    try {
      await run(ffmpegPath, [
        "-hide_banner", "-loglevel", "error", "-i", src,
        "-vn", "-ac", "1", "-ar", "16000", "-c:a", "libopus", "-b:a", "24k",
        "-f", "segment", "-segment_time", String(SEGMENT_SECONDS), "-reset_timestamps", "1",
        join(dir, "part-%03d.ogg"),
      ], { timeout: 180_000 });
    } catch (e) {
      console.error("[meetings-audio] ffmpeg", e);
      throw new Error("AUDIO_UNREADABLE");
    }
    const parts = (await readdir(dir)).filter((f) => f.startsWith("part-")).sort();
    if (!parts.length) throw new Error("AUDIO_UNREADABLE");
    if (parts.length > MAX_SEGMENTS) throw new Error("AUDIO_TOO_LONG");

    const openai = new OpenAI();
    // `keywords` es lo que corrige la ortografía de nombres propios ("Cliniu" → "Kliniu", probado); `prompt` da contexto.
    const prompt = `Reunión interna de Kliniu: «${input.title}».`.slice(0, 300);
    const keywords = [...new Set(["Kliniu", ...input.participants.map((p) => p.trim()).filter(Boolean)])].slice(0, 50);
    const texts = await Promise.all(
      parts.map(async (name) => {
        const file = await toFile(await readFile(join(dir, name)), name, { type: "audio/ogg" });
        const r = await openai.audio.transcriptions.create({
          file,
          model: TRANSCRIBE_MODEL,
          prompt,
          // gpt-transcribe usa `languages` (lista) en vez de `language`; el SDK aún no tipa estos campos.
          ...({ languages: ["es"], keywords } as object),
        });
        return r.text.trim();
      }),
    );
    return { text: texts.filter(Boolean).join("\n\n"), parts: parts.length, model: TRANSCRIBE_MODEL };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
