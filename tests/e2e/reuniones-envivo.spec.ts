import { expect, test, type Page } from "playwright/test";
import { SignJWT } from "jose";
import pg from "pg";
import { createClient } from "@supabase/supabase-js";

/**
 * Fase 3.4 — modo en vivo: notas con guardado automático, dictado (Web Speech simulado),
 * captura rápida y grabación con el micrófono falso de Chromium (sube el audio; NO transcribe: no gasta OpenAI).
 */
const PREFIX = "E2E-REU34-";
const pool = () => new pg.Pool({ connectionString: process.env.DATABASE_URL });
type U = { id: string; email: string; role: string; fullName: string };
const storage = () => {
  const m = (process.env.DIRECT_URL || process.env.DATABASE_URL || "").match(/postgres\.([a-z0-9]+):/i);
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || `https://${m?.[1]}.supabase.co`;
  return createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } }).storage.from("reuniones");
};

async function q<T = Record<string, unknown>>(sql: string, params: unknown[] = []) {
  const db = pool();
  try { return (await db.query(sql, params)).rows as T[]; } finally { await db.end(); }
}
async function authenticateAs(page: Page, u: U) {
  await page.context().clearCookies();
  const token = await new SignJWT({ userId: u.id, email: u.email, role: u.role })
    .setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime("10m").sign(new TextEncoder().encode(process.env.APP_SESSION_SECRET));
  await page.addInitScript(() => localStorage.setItem("kliniu_cookie_consent", "rejected"));
  await page.context().addCookies([{ name: "kliniu_session", value: token, url: "http://localhost:3000", httpOnly: true, sameSite: "Lax" }]);
}

test.use({
  permissions: ["microphone"],
  launchOptions: { args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] },
});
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
  await q(`DELETE FROM "PlannerTask" WHERE "meetingId" IN (SELECT id FROM "Meeting" WHERE title LIKE $1)`, [`${PREFIX}%`]);
  await q(`DELETE FROM "Meeting" WHERE title LIKE $1`, [`${PREFIX}%`]);
  await q(`SELECT setval(pg_get_serial_sequence('"Meeting"', 'number'), COALESCE((SELECT MAX(number) FROM "Meeting"), 0) + 1, false)`);
});

const row = async () => (await q<{ agenda: { title: string; notes: string | null; status: string }[]; decisions: { topic: string; agendaId: string }[]; conclusions: { text: string }[] }>(
  `SELECT agenda, decisions, conclusions FROM "Meeting" WHERE id = $1`, [meetingId]))[0];

test("en vivo: notas y dictado se guardan solos; captura rápida a tarea, decisión y conclusión", async ({ page }) => {
  // Reconocedor de voz falso: al empezar "dice" una frase final.
  await page.addInitScript(() => {
    class FakeRecognition {
      lang = ""; continuous = false; interimResults = false;
      onresult: ((e: unknown) => void) | null = null; onend: (() => void) | null = null; onerror: ((e: unknown) => void) | null = null;
      start() {
        setTimeout(() => this.onresult?.({ resultIndex: 0, results: [{ isFinal: false, 0: { transcript: "se revisaron los" } }] }), 100);
        setTimeout(() => this.onresult?.({ resultIndex: 0, results: [{ isFinal: true, 0: { transcript: "se revisaron los indicadores de noviembre" } }] }), 300);
      }
      stop() { setTimeout(() => this.onend?.(), 0); }
    }
    Object.assign(window, { SpeechRecognition: FakeRecognition, webkitSpeechRecognition: FakeRecognition });
  });
  await authenticateAs(page, boss);
  meetingId = (await (await page.request.post("/api/panel/reuniones", { data: {} })).json()).meeting.id;
  const m = (await (await page.request.get(`/api/panel/reuniones/${meetingId}`)).json()).meeting;
  await page.request.patch(`/api/panel/reuniones/${meetingId}`, {
    data: { title: `${PREFIX}comite`, date: "2026-12-05", modality: "PRESENCIAL", participants: m.participants, conclusions: [],
      agenda: [{ id: "a1", title: "Indicadores" }, { id: "a2", title: "Compras" }] },
  });

  await page.goto(`/panel/reuniones/${meetingId}`);
  await page.getByRole("button", { name: "En vivo" }).click();
  await page.getByRole("button", { name: "Iniciar reunión" }).click();
  await expect(page.getByLabel("Tiempo de reunión")).toHaveText(/0:0[1-9]/, { timeout: 5000 });

  await page.getByLabel("Notas del punto").fill("Ventas subieron.");
  await page.getByRole("button", { name: "Dictar" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Ya avisé, continuar" }).click();
  await expect(page.getByLabel("Notas del punto")).toHaveValue("Ventas subieron. Se revisaron los indicadores de noviembre.");
  await page.getByRole("button", { name: "Detener dictado" }).click();
  await page.getByRole("button", { name: "Marcar tratado" }).click();
  // Sin barra de "cambios sin guardar": se guarda solo.
  await expect(page.getByText("Tienes cambios sin guardar")).toHaveCount(0);
  await expect(page.getByText(/^Guardado \d/)).toBeVisible({ timeout: 10_000 });
  let r = await row();
  expect(r.agenda[0]).toMatchObject({ notes: "Ventas subieron. Se revisaron los indicadores de noviembre.", status: "TRATADO" });

  // Segundo punto + captura rápida.
  await page.getByRole("button", { name: /Compras/ }).click();
  await expect(page.getByRole("heading", { name: "2. Compras" })).toBeVisible();
  await page.getByLabel("Captura rápida").fill("Comprar resina a nuevo proveedor");
  await page.getByRole("button", { name: "Decisión", exact: true }).click();
  await page.getByLabel("Captura rápida").fill("El stock alcanza hasta enero");
  await page.getByRole("button", { name: "Conclusión", exact: true }).click();
  await page.getByLabel("Captura rápida").fill(`${PREFIX}cotizar resina`);
  await page.getByRole("button", { name: /^Responsable \(para tarea\)/ }).click();
  await page.getByLabel("Buscar opción").fill(boss.fullName);
  await page.getByLabel("Buscar opción").press("Enter");
  await page.getByRole("button", { name: "Tarea", exact: true }).click();
  await expect(page.getByText("Tarea creada (también aparece en Tareas)")).toBeVisible();
  await expect(page.getByText(/^Guardado \d/)).toBeVisible({ timeout: 10_000 });
  await expect.poll(async () => (await row()).decisions.length, { timeout: 10_000 }).toBe(1);
  r = await row();
  expect(r.decisions[0]).toMatchObject({ topic: "Comprar resina a nuevo proveedor", agendaId: "a2" });
  expect(r.conclusions.map((c) => c.text)).toEqual(["El stock alcanza hasta enero"]);
  expect(await q(`SELECT 1 FROM "PlannerTask" WHERE "meetingId" = $1 AND title = $2`, [meetingId, `${PREFIX}cotizar resina`])).toHaveLength(1);
});

test("grabar: el audio del micrófono se sube a Documentos y sigue grabando al cambiar de pestaña", async ({ page }) => {
  await authenticateAs(page, boss);
  await page.goto(`/panel/reuniones/${meetingId}`);
  await page.getByRole("button", { name: "En vivo" }).click();
  await page.getByRole("button", { name: "Grabar" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Ya avisé, continuar" }).click();
  const stop = page.getByRole("button", { name: /Detener grabación/ });
  await expect(stop).toBeVisible();
  // Cambiar de pestaña no corta la grabación.
  await page.getByRole("button", { name: /^Orden del día/ }).click();
  await page.waitForTimeout(3000);
  await page.getByRole("button", { name: "En vivo" }).click();
  await expect(stop).toHaveText(/0:0[3-9]/);
  await stop.click();
  // Pregunta si transcribir: "Más tarde" (no gasta OpenAI en el test).
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Transcribir la grabación", { timeout: 30_000 }); // espera la subida a Storage
  await dialog.getByRole("button", { name: "Más tarde" }).click();
  await expect(page.getByText(/Grabación guardada en Documentos/)).toBeVisible();
  const docs = await q<{ name: string; mimeType: string; size: number }>(`SELECT name, "mimeType", size FROM "MeetingDocument" WHERE "meetingId" = $1`, [meetingId]);
  expect(docs).toHaveLength(1);
  expect(docs[0].name).toMatch(/^grabacion-\d{12}\.webm$/);
  expect(docs[0].mimeType).toBe("audio/webm");
  expect(docs[0].size).toBeGreaterThan(1000);
});
