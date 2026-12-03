import { expect, test, type Page } from "playwright/test";
import { SignJWT } from "jose";
import pg from "pg";
import { createClient } from "@supabase/supabase-js";
import { dedupeByEvidence, evidenceInTranscript, toSuggestions } from "../../lib/meetings-ai-verify";

const PREFIX = "E2E-REU2-";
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
async function userBy(role: string) {
  const [u] = await q<U>(`SELECT id, email, role, "fullName" FROM "User" WHERE role = $1 AND status = 'ACTIVE' ORDER BY "createdAt" LIMIT 1`, [role]);
  if (!u) throw new Error(`Usuario E2E no disponible (${role})`);
  return u;
}
async function authenticateAs(page: Page, u: U) {
  await page.context().clearCookies();
  const token = await new SignJWT({ userId: u.id, email: u.email, role: u.role })
    .setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime("10m").sign(new TextEncoder().encode(process.env.APP_SESSION_SECRET));
  await page.addInitScript(() => localStorage.setItem("kliniu_cookie_consent", "rejected"));
  await page.context().addCookies([{ name: "kliniu_session", value: token, url: "http://localhost:3000", httpOnly: true, sameSite: "Lax" }]);
}
const form = (m: Record<string, unknown>, patch: Record<string, unknown> = {}) => ({
  title: m.title, date: "2026-11-25", modality: "PRESENCIAL", agenda: m.agenda, conclusions: m.conclusions,
  participants: m.participants, transcript: m.transcript, executiveSummary: m.executiveSummary, ...patch,
});
// PNG 1x1 válido
const SIG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
const TRANSCRIPT = "Carlos: Revisamos los indicadores de la semana. María: Me comprometo a enviar el informe de calidad el viernes 28. Carlos: Perfecto, queda aprobado cambiar el proveedor de resina desde diciembre. ".repeat(2);

test.describe.configure({ mode: "serial" });
let boss: U, guest: U, outsider: U;
let meetingId = "";

test.beforeAll(async () => {
  [boss, guest, outsider] = await Promise.all([userBy("JEFE_OPERACIONES"), userBy("LOGISTICA"), userBy("BODEGA")]);
});

test.afterAll(async () => {
  const docs = await q<{ path: string }>(`SELECT d.path FROM "MeetingDocument" d JOIN "Meeting" m ON m.id = d."meetingId" WHERE m.title LIKE $1`, [`${PREFIX}%`]);
  if (docs.length) await storage().remove(docs.map((d) => d.path));
  await q(`DELETE FROM "PlannerTask" WHERE title LIKE $1 OR description LIKE $2`, [`${PREFIX}%`, `%${PREFIX}%`]);
  await q(`DELETE FROM "Meeting" WHERE title LIKE $1`, [`${PREFIX}%`]);
  await q(`SELECT setval(pg_get_serial_sequence('"Meeting"', 'number'), COALESCE((SELECT MAX(number) FROM "Meeting"), 0) + 1, false)`);
});

test("verificación de citas: sin tildes/puntuación coincide; inventada baja a pendiente", () => {
  expect(evidenceInTranscript("me comprometo a enviar el informe de calidad", TRANSCRIPT)).toBe(true);
  expect(evidenceInTranscript("Me COMPROMETO, a enviar el informe", "me comprometo a enviar el informe")).toBe(true);
  expect(evidenceInTranscript("enviar", TRANSCRIPT)).toBe(false); // menos de 3 palabras
  let n = 0;
  const [ok, fake] = toSuggestions("task", [
    { text: "Enviar informe", owner: "María", due: "2026-11-28", certainty: "confirmado", evidence: "Me comprometo a enviar el informe de calidad el viernes 28" },
    { text: "Comprar molde", owner: "", due: "mañana", certainty: "confirmado", evidence: "acordamos comprar un molde nuevo" },
  ], TRANSCRIPT, () => String(++n));
  expect(ok).toMatchObject({ verified: true, certainty: "confirmado", due: "2026-11-28", state: "pending" });
  expect(fake).toMatchObject({ verified: false, certainty: "pendiente de validación", due: "" });
  // La misma cita como tarea y como compromiso: queda solo la primera.
  const dup = toSuggestions("commitment", [{ text: "María enviará el informe", owner: "", due: "", certainty: "confirmado", evidence: "me comprometo a enviar el informe de calidad el viernes 28" }], TRANSCRIPT, () => "d");
  expect(dedupeByEvidence([ok, fake, ...dup]).map((i) => i.kind)).toEqual(["task", "task"]);
});

test("preparar reunión: transcripción, secretaría y guardas de la IA", async ({ page }) => {
  await authenticateAs(page, boss);
  meetingId = (await (await page.request.post("/api/panel/reuniones", { data: {} })).json()).meeting.id;
  const m = (await (await page.request.get(`/api/panel/reuniones/${meetingId}`)).json()).meeting;
  // Sin transcripción guardada, la IA no corre (no se llama a OpenAI).
  expect((await page.request.post(`/api/panel/reuniones/${meetingId}/ia`)).status()).toBe(400);
  const participants = [...m.participants, { userId: guest.id, name: guest.fullName, role: "SECRETARIA", attendance: "ASISTIO" }];
  const saved = await page.request.patch(`/api/panel/reuniones/${meetingId}`, { data: form(m, { title: `${PREFIX}comite`, participants, transcript: TRANSCRIPT }) });
  expect(saved.status()).toBe(200);
  expect((await saved.json()).meeting.transcript).toContain("Me comprometo");
  expect((await page.request.patch(`/api/panel/reuniones/${meetingId}`, { data: form(m, { title: `${PREFIX}comite`, transcript: "x".repeat(200_001) }) })).status()).toBe(400);

  await authenticateAs(page, guest);
  expect((await page.request.post(`/api/panel/reuniones/${meetingId}/ia`)).status()).toBe(403);
});

test("UI: sugerencias simuladas de la IA → conclusión, descarte y tarea", async ({ page }) => {
  // Respuesta de la IA simulada: se escribe directo, tal como la guarda el servidor.
  let n = 0;
  const items = [
    ...toSuggestions("task", [{ text: `${PREFIX}enviar informe de calidad`, owner: boss.fullName, due: "2026-11-28", certainty: "confirmado", evidence: "Me comprometo a enviar el informe de calidad el viernes 28" }], TRANSCRIPT, () => `s${++n}`),
    ...toSuggestions("decision", [{ text: "Cambiar el proveedor de resina desde diciembre", owner: "", due: "", certainty: "confirmado", evidence: "queda aprobado cambiar el proveedor de resina desde diciembre" }], TRANSCRIPT, () => `s${++n}`),
    ...toSuggestions("conclusion", [{ text: "Comprar un molde nuevo", owner: "", due: "", certainty: "confirmado", evidence: "acordamos comprar un molde nuevo" }], TRANSCRIPT, () => `s${++n}`),
  ];
  const ai = { generatedAt: new Date().toISOString(), model: "simulado", summary: "Resumen de prueba.", topics: ["Indicadores"], risks: [], openQuestions: [], items };
  await q(`UPDATE "Meeting" SET "aiSuggestions" = $1 WHERE id = $2`, [JSON.stringify(ai), meetingId]);

  await authenticateAs(page, boss);
  await page.goto(`/panel/reuniones/${meetingId}`);
  await page.getByRole("button", { name: "Transcripción y resumen" }).click();
  await expect(page.getByText("La cita no aparece en la transcripción")).toHaveCount(1); // la del molde
  await page.getByRole("button", { name: "Usar el resumen de la IA" }).click();
  await expect(page.getByLabel("Resumen ejecutivo (sale en el acta)")).toHaveValue("Resumen de prueba.");
  // Con cambios sin guardar, las sugerencias se bloquean.
  await expect(page.getByRole("button", { name: "Agregar a conclusiones" }).first()).toBeDisabled();
  await page.getByRole("button", { name: "Guardar" }).click();
  await expect(page.getByText("Reunión guardada")).toBeVisible();

  await page.getByRole("button", { name: "Agregar a conclusiones" }).first().click();
  await expect(page.getByText("Agregada a Conclusiones")).toBeVisible();
  await page.getByRole("button", { name: "Descartar" }).last().click();
  await expect(page.getByText("Sugerencia descartada")).toBeVisible();

  await page.getByRole("button", { name: "Crear tarea" }).first().click();
  await page.getByRole("button", { name: "Crear tarea" }).last().click();
  await expect(page.getByText("Tarea creada (también aparece en Tareas)")).toBeVisible();

  const m = (await (await page.request.get(`/api/panel/reuniones/${meetingId}`)).json()).meeting;
  expect(m.conclusions.map((c: { text: string }) => c.text)).toContain("Cambiar el proveedor de resina desde diciembre");
  expect(m.aiSuggestions.items.map((i: { state: string }) => i.state)).toEqual(["accepted", "accepted", "dismissed"]);
  expect(m.tasks[0]).toMatchObject({ title: `${PREFIX}enviar informe de calidad` });
  // La misma sugerencia no crea otra tarea.
  expect((await page.request.post(`/api/panel/reuniones/${meetingId}/tareas`, { data: { title: "x", assigneeId: boss.id, suggestionId: "s1" } })).status()).toBe(409);
});

test("documentos privados: subida directa, verificación de bytes y enlace temporal", async ({ page }) => {
  await authenticateAs(page, boss);
  const url = `/api/panel/reuniones/${meetingId}/documentos`;
  expect((await page.request.post(url, { data: { action: "start", mimeType: "application/x-msdownload", size: 10 } })).status()).toBe(400);
  expect((await page.request.post(url, { data: { action: "start", mimeType: "application/pdf", size: 26 * 1024 * 1024 } })).status()).toBe(400);

  const pdf = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");
  const upload = async (body: Buffer, name: string) => {
    const { path, signedUrl } = await (await page.request.post(url, { data: { action: "start", mimeType: "application/pdf", size: body.length } })).json();
    expect((await fetch(signedUrl, { method: "PUT", headers: { "Content-Type": "application/pdf" }, body: new Uint8Array(body) })).ok).toBe(true);
    return { path, res: await page.request.post(url, { data: { action: "confirm", path, name } }) };
  };
  // Dice ser PDF pero no lo es: se rechaza y se borra del bucket.
  const fake = await upload(Buffer.from("MZ esto no es un pdf"), "falso.pdf");
  expect(fake.res.status()).toBe(400);
  expect((await storage().list(meetingId)).data?.some((o) => fake.path.endsWith(o.name))).toBe(false);

  const real = await upload(pdf, "estados-financieros.pdf");
  expect(real.res.status()).toBe(200);
  const doc = (await real.res.json()).meeting.documents[0];
  expect(doc).toMatchObject({ name: "estados-financieros.pdf", mimeType: "application/pdf", size: pdf.length });

  const link = await page.request.get(`${url}/${doc.id}`, { maxRedirects: 0 });
  expect(link.status()).toBe(302);
  expect(link.headers().location).toContain("token=");
  expect((await (await fetch(link.headers().location)).text())).toContain("%PDF");
  // El bucket es privado: la ruta pública no sirve.
  expect((await fetch(link.headers().location.replace("/object/sign/", "/object/public/").split("?")[0])).ok).toBe(false);

  await authenticateAs(page, outsider);
  expect((await page.request.get(`${url}/${doc.id}`, { maxRedirects: 0 })).status()).toBe(404);
  await authenticateAs(page, guest); // participante: lo abre
  expect((await page.request.get(`${url}/${doc.id}`, { maxRedirects: 0 })).status()).toBe(302);
});

test("firmas: copia fija con SHA-256, solo preside y secretaría, una vez", async ({ page }) => {
  await authenticateAs(page, boss);
  expect((await page.request.patch(`/api/panel/reuniones/${meetingId}`, { data: { action: "status", value: "FINISHED" } })).status()).toBe(200);
  expect((await page.request.patch(`/api/panel/reuniones/${meetingId}`, { data: { action: "approve" } })).status()).toBe(200);
  const [row] = await q<{ snapshot: unknown; snapshotHash: string }>(`SELECT snapshot, "snapshotHash" FROM "Meeting" WHERE id = $1`, [meetingId]);
  expect(row.snapshotHash).toMatch(/^[0-9a-f]{64}$/);
  const detail = await (await page.request.get(`/api/panel/reuniones/${meetingId}`)).json();
  expect(detail.meeting.snapshotHash).toBe(row.snapshotHash);
  expect(detail.signers.map((s: { role: string }) => s.role)).toEqual(["PRESIDE", "SECRETARIA"]);
  expect((await page.request.post(`/api/panel/reuniones/${meetingId}/documentos`, { data: { action: "start", mimeType: "application/pdf", size: 10 } })).status()).toBe(409);

  const sign = (data: Record<string, unknown>) => page.request.post(`/api/panel/reuniones/${meetingId}/firmas`, { data });
  const ok = { role: "SECRETARIA", signatureData: SIG, consent: true, hash: row.snapshotHash };
  await authenticateAs(page, guest);
  expect((await sign({ ...ok, role: "PRESIDE" })).status()).toBe(403);
  expect((await sign({ ...ok, consent: false })).status()).toBe(400);
  expect((await sign({ ...ok, hash: "0".repeat(64) })).status()).toBe(409);
  expect((await sign(ok)).status()).toBe(200);
  expect((await sign(ok)).status()).toBe(409);
  const [ev] = await q<{ ip: string; userAgent: string; contentHash: string }>(`SELECT ip, "userAgent", "contentHash" FROM "MeetingSignature" WHERE "meetingId" = $1 AND role = 'SECRETARIA'`, [meetingId]);
  expect(ev.contentHash).toBe(row.snapshotHash);
  expect(ev.userAgent).toBeTruthy();

  await authenticateAs(page, outsider);
  expect((await sign(ok)).status()).toBe(404);

  // Quien preside firma desde la pantalla.
  await authenticateAs(page, boss);
  await page.goto(`/panel/reuniones/${meetingId}`);
  await page.getByRole("button", { name: "Acta" }).click();
  await page.getByRole("button", { name: "Firmar como Preside" }).click();
  const modal = page.locator("div.fixed").filter({ hasText: "Firmar como Preside" });
  await expect(modal.getByRole("button", { name: "Firmar acta" })).toBeDisabled();
  const box = (await modal.locator("canvas").boundingBox())!;
  await page.mouse.move(box.x + 20, box.y + 20);
  await page.mouse.down();
  await page.mouse.move(box.x + 140, box.y + 50, { steps: 8 });
  await page.mouse.up();
  await expect(modal.getByRole("button", { name: "Firmar acta" })).toBeDisabled(); // falta el consentimiento
  await modal.getByRole("checkbox").check();
  await modal.getByRole("button", { name: "Firmar acta" }).click();
  await expect(page.getByText("Firma registrada")).toBeVisible();
  const acta = page.locator("article").first();
  await expect(acta.getByRole("img", { name: `Firma de ${boss.fullName}` })).toBeVisible();
  await expect(acta.getByRole("img", { name: `Firma de ${guest.fullName}` })).toBeVisible();
  await expect(acta.getByText(row.snapshotHash)).toBeVisible();
  await expect(acta.getByText("Resumen de prueba.")).toBeVisible();
  await expect(acta.getByRole("link", { name: "estados-financieros.pdf" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Firmar como/ })).toHaveCount(0);
});
