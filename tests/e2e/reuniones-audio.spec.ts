import { existsSync } from "node:fs";
import { expect, test, type Page } from "playwright/test";
import { SignJWT } from "jose";
import pg from "pg";
import { createClient } from "@supabase/supabase-js";
import { matchesAudioMagic } from "../../lib/meetings-audio";

/**
 * Fase 3.1 — grabación → transcripción. La prueba de UI usa una grabación real (llama a OpenAI, ~$0.27 por hora):
 * AUDIO_FIXTURE=/ruta/reunion.m4a npx playwright test reuniones-audio
 */
const PREFIX = "E2E-REU3-";
const AUDIO = process.env.AUDIO_FIXTURE ?? "";
const pool = () => new pg.Pool({ connectionString: process.env.DATABASE_URL });
const storage = () => {
  const m = (process.env.DIRECT_URL || process.env.DATABASE_URL || "").match(/postgres\.([a-z0-9]+):/i);
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || `https://${m?.[1]}.supabase.co`;
  return createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } }).storage.from("reuniones");
};
type U = { id: string; email: string; role: string; fullName: string };

async function q<T = Record<string, unknown>>(sql: string, params: unknown[] = []) {
  const db = pool();
  try { return (await db.query(sql, params)).rows as T[]; } finally { await db.end(); }
}
async function authenticateAs(page: Page, u: U) {
  await page.context().clearCookies();
  const token = await new SignJWT({ userId: u.id, email: u.email, role: u.role })
    .setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime("15m").sign(new TextEncoder().encode(process.env.APP_SESSION_SECRET));
  await page.addInitScript(() => localStorage.setItem("kliniu_cookie_consent", "rejected"));
  await page.context().addCookies([{ name: "kliniu_session", value: token, url: "http://localhost:3000", httpOnly: true, sameSite: "Lax" }]);
}

test.describe.configure({ mode: "serial" });
let boss: U;
let meetingId = "";

test.beforeAll(async () => {
  [boss] = await q<U>(`SELECT id, email, role, "fullName" FROM "User" WHERE role = 'JEFE_OPERACIONES' AND status = 'ACTIVE' ORDER BY "createdAt" LIMIT 1`);
  if (!boss) throw new Error("Usuario E2E no disponible");
});

test.afterAll(async () => {
  const docs = await q<{ path: string }>(`SELECT d.path FROM "MeetingDocument" d JOIN "Meeting" m ON m.id = d."meetingId" WHERE m.title LIKE $1`, [`${PREFIX}%`]);
  if (docs.length) await storage().remove(docs.map((d) => d.path));
  await q(`DELETE FROM "Meeting" WHERE title LIKE $1`, [`${PREFIX}%`]);
  await q(`SELECT setval(pg_get_serial_sequence('"Meeting"', 'number'), COALESCE((SELECT MAX(number) FROM "Meeting"), 0) + 1, false)`);
});

test("firma de bytes: audio real pasa, otro contenido con tipo de audio no", () => {
  const b = (s: string, pad = 16) => Buffer.concat([Buffer.from(s, "latin1"), Buffer.alloc(pad)]);
  expect(matchesAudioMagic("audio/x-m4a", b("\0\0\0\x20ftypM4A "))).toBe(true);
  expect(matchesAudioMagic("audio/mpeg", b("ID3\x04"))).toBe(true);
  expect(matchesAudioMagic("audio/mpeg", Buffer.from([0xff, 0xfb, 0x90, 0x00]))).toBe(true);
  expect(matchesAudioMagic("audio/ogg", b("OggS"))).toBe(true);
  expect(matchesAudioMagic("audio/wav", b("RIFF\0\0\0\0WAVE"))).toBe(true);
  expect(matchesAudioMagic("audio/webm", Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))).toBe(true);
  expect(matchesAudioMagic("audio/mpeg", b("%PDF-1.7"))).toBe(false);
  expect(matchesAudioMagic("audio/x-m4a", b("hola, soy texto"))).toBe(false);
  expect(matchesAudioMagic("application/zip", b("PK\x03\x04"))).toBe(false);
});

test("guardas: archivo disfrazado de audio se rechaza; transcribir exige una grabación de la reunión", async ({ page }) => {
  await authenticateAs(page, boss);
  meetingId = (await (await page.request.post("/api/panel/reuniones", { data: {} })).json()).meeting.id;
  const m = (await (await page.request.get(`/api/panel/reuniones/${meetingId}`)).json()).meeting;
  await page.request.patch(`/api/panel/reuniones/${meetingId}`, {
    data: { title: `${PREFIX}seguimiento`, date: "2026-11-26", modality: "PRESENCIAL", agenda: m.agenda, conclusions: m.conclusions, participants: m.participants },
  });
  const url = `/api/panel/reuniones/${meetingId}/documentos`;

  // Más de 50 MB: ni siquiera entrega URL de subida.
  expect((await page.request.post(url, { data: { action: "start", mimeType: "audio/mpeg", size: 51 * 1024 * 1024 } })).status()).toBe(400);

  // Texto subido como audio/mpeg: el servidor mira los bytes, lo borra y responde 400.
  const { path, signedUrl } = await (await page.request.post(url, { data: { action: "start", mimeType: "audio/mpeg", size: 20 } })).json();
  expect((await fetch(signedUrl, { method: "PUT", headers: { "Content-Type": "audio/mpeg" }, body: "esto no es un audio." })).ok).toBe(true);
  expect((await page.request.post(url, { data: { action: "confirm", path, name: "falso.mp3" } })).status()).toBe(400);
  expect(await q(`SELECT 1 FROM "MeetingDocument" WHERE path = $1`, [path])).toHaveLength(0);

  // Documento que no es audio, o de otra reunión → 404 (sin llamar a OpenAI).
  expect((await page.request.post(`/api/panel/reuniones/${meetingId}/transcribir`, { data: { docId: "no-existe" } })).status()).toBe(404);
});

test("UI: subir una grabación de ~1 hora la transcribe y la guarda en Documentos", async ({ page }) => {
  test.skip(!AUDIO || !existsSync(AUDIO), "Define AUDIO_FIXTURE con una grabación real");
  test.setTimeout(8 * 60_000);
  await authenticateAs(page, boss);
  await page.goto(`/panel/reuniones/${meetingId}`);
  await page.getByRole("button", { name: "Transcripción y resumen" }).click();

  const started = Date.now();
  await page.getByLabel("Subir grabación").setInputFiles(AUDIO);
  await expect(page.getByRole("status")).toContainText("Transcribiendo", { timeout: 120_000 });
  await expect(page.getByText(/Transcripción lista/)).toBeVisible({ timeout: 6 * 60_000 });
  console.log(`transcripción: ${Math.round((Date.now() - started) / 1000)} s`);

  const text = await page.getByLabel("Transcripción").inputValue();
  console.log(`caracteres: ${text.length}\n${text.slice(0, 400)}`);
  expect(text.length).toBeGreaterThan(20_000); // una hora de habla, no un fragmento
  expect(text).toMatch(/inyectora/i);
  expect(text).toMatch(/Cristian/);

  // Queda guardada como documento privado de la reunión.
  const [doc] = await q<{ mimeType: string; size: number }>(`SELECT "mimeType", size FROM "MeetingDocument" WHERE "meetingId" = $1`, [meetingId]);
  expect(doc.mimeType).toMatch(/^audio\//);
  await expect(page.getByText(AUDIO.split("/").pop()!).first()).toBeVisible();

  // Volver a transcribir con texto ya guardado: pide confirmación (se cancela, no se gasta otra llamada).
  await page.getByRole("button", { name: "Transcribir", exact: true }).click();
  await expect(page.getByText("La reunión ya tiene transcripción")).toBeVisible();
  await page.getByRole("button", { name: "Cancelar" }).click();
  await expect(page.getByLabel("Transcripción")).toHaveValue(text);
});
