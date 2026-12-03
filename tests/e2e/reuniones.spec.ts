import { expect, test, type Page } from "playwright/test";
import { SignJWT } from "jose";
import pg from "pg";

const PREFIX = "E2E-REU-";
const pool = () => new pg.Pool({ connectionString: process.env.DATABASE_URL });

async function userBy(where: string, param: string) {
  const db = pool();
  try {
    const { rows } = await db.query(`SELECT id, email, role, "fullName" FROM "User" WHERE ${where} AND status = 'ACTIVE' ORDER BY "createdAt" LIMIT 1`, [param]);
    if (!rows[0]) throw new Error(`Usuario E2E no disponible (${where}=${param})`);
    return rows[0] as { id: string; email: string; role: string; fullName: string };
  } finally { await db.end(); }
}

async function authenticateAs(page: Page, u: { id: string; email: string; role: string }) {
  await page.context().clearCookies();
  const token = await new SignJWT({ userId: u.id, email: u.email, role: u.role })
    .setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime("10m").sign(new TextEncoder().encode(process.env.APP_SESSION_SECRET));
  await page.addInitScript(() => localStorage.setItem("kliniu_cookie_consent", "rejected"));
  await page.context().addCookies([{ name: "kliniu_session", value: token, url: "http://localhost:3000", httpOnly: true, sameSite: "Lax" }]);
}

const form = (m: Record<string, unknown>, patch: Record<string, unknown> = {}) => ({
  title: m.title, date: "2026-11-25", startTime: "08:00", endTime: "09:00", modality: "PRESENCIAL", location: "Sala de juntas",
  agenda: m.agenda, conclusions: [{ text: "Se aprueba el plan de la semana." }], otherMatters: null, nextMeeting: null,
  participants: m.participants, ...patch,
});

test.describe.configure({ mode: "serial" });

let boss: Awaited<ReturnType<typeof userBy>>; // JEFE_OPERACIONES: crea y edita, no borra
let guest: Awaited<ReturnType<typeof userBy>>; // LOGISTICA: sin módulo, participante
let outsider: Awaited<ReturnType<typeof userBy>>; // BODEGA: sin módulo, no participa
let meetingId = "";

test.beforeAll(async () => {
  boss = await userBy("role = $1", "JEFE_OPERACIONES");
  guest = await userBy("role = $1", "LOGISTICA");
  outsider = await userBy("role = $1", "BODEGA");
});

test.afterAll(async () => {
  const db = pool();
  await db.query(`DELETE FROM "PlannerTask" WHERE title LIKE $1`, [`${PREFIX}%`]);
  await db.query(`DELETE FROM "Meeting" WHERE title LIKE $1`, [`${PREFIX}%`]);
  // Que las pruebas no se coman números de acta reales.
  await db.query(`SELECT setval(pg_get_serial_sequence('"Meeting"', 'number'), COALESCE((SELECT MAX(number) FROM "Meeting"), 0) + 1, false)`);
  await db.end();
});

test("sin el módulo no se crean reuniones ni plantillas", async ({ page }) => {
  await authenticateAs(page, guest);
  expect((await page.request.post("/api/panel/reuniones", { data: {} })).status()).toBe(403);
  expect((await page.request.post("/api/panel/reuniones/plantillas", { data: { name: "x" } })).status()).toBe(403);
  const list = await page.request.get("/api/panel/reuniones");
  expect(list.status()).toBe(200);
  expect((await list.json()).permission.canView).toBe(false);
});

test("UI: crear desde plantilla, editar y guardar", async ({ page }) => {
  await authenticateAs(page, boss);
  await page.goto("/panel/reuniones/nueva");
  await page.getByRole("button", { name: /Reunión operativa/ }).click();
  await page.waitForURL(/\/panel\/reuniones\/(?!nueva)[a-z0-9]+$/);
  meetingId = page.url().split("/").pop()!;

  // La plantilla armó el orden del día y quien crea preside.
  await page.getByRole("button", { name: "Orden del día" }).click();
  await expect(page.getByLabel("Punto 1")).toHaveValue("Indicadores de producción");
  await page.getByRole("button", { name: "Pegar lista" }).click();
  await page.getByLabel("Un punto por línea").fill("1. Pedidos atrasados\n- Varios");
  await page.getByRole("button", { name: "Agregar puntos" }).click();
  await expect(page.getByLabel("Punto 6")).toHaveValue("Varios");

  await page.getByRole("button", { name: "Datos" }).click();
  await page.getByLabel("Nombre de la reunión").fill(`${PREFIX}operativa`);
  await expect(page.getByText("Tienes cambios sin guardar")).toBeVisible();
  await page.getByRole("button", { name: "Guardar" }).click();
  await expect(page.getByText("Reunión guardada")).toBeVisible();
  await expect(page.getByRole("heading", { name: `${PREFIX}operativa` })).toBeVisible();

  const j = await (await page.request.get(`/api/panel/reuniones/${meetingId}`)).json();
  expect(j.meeting.agenda).toHaveLength(6);
  expect(j.meeting.participants[0]).toMatchObject({ userId: boss.id, role: "PRESIDE" });
});

test("quien edita sin presidir no puede quedarse con la presidencia ni la secretaría", async ({ page }) => {
  const director = await userBy("role = $1", "DIRECTOR_OPERACIONES");
  await authenticateAs(page, director);
  const url = `/api/panel/reuniones/${meetingId}`;
  const m = (await (await page.request.get(url)).json()).meeting;
  for (const role of ["PRESIDE", "SECRETARIA"]) {
    const participants = [...m.participants.filter((p: { role: string }) => p.role !== role), { userId: director.id, name: director.fullName, role }];
    expect((await page.request.patch(url, { data: form(m, { title: m.title, participants }) })).status()).toBe(403);
  }
  // Tampoco haciendo pasar el id del presidente por el nombre de un externo.
  const spoof = m.participants.map((p: { role: string; userId: string }) => (p.role === "PRESIDE" ? { role: p.role, name: p.userId } : p));
  expect((await page.request.patch(url, { data: form(m, { title: m.title, participants: spoof }) })).status()).toBe(403);
});

test("las tareas de la reunión son PlannerTask enlazadas", async ({ page }) => {
  await authenticateAs(page, boss);
  const res = await page.request.post(`/api/panel/reuniones/${meetingId}/tareas`, {
    data: { title: `${PREFIX}revisar molde`, assigneeId: boss.id, dueDate: "2026-11-28", priority: "HIGH" },
  });
  expect(res.status()).toBe(200);
  expect((await page.request.post(`/api/panel/reuniones/${meetingId}/tareas`, { data: { title: "", assigneeId: boss.id } })).status()).toBe(400);
  const db = pool();
  const row = (await db.query(`SELECT "meetingId", priority FROM "PlannerTask" WHERE title = $1`, [`${PREFIX}revisar molde`])).rows[0];
  await db.end();
  expect(row).toMatchObject({ meetingId, priority: "HIGH" });
});

test("un participante sin el módulo solo ve su reunión, en lectura", async ({ page }) => {
  await authenticateAs(page, boss);
  const m = (await (await page.request.get(`/api/panel/reuniones/${meetingId}`)).json()).meeting;
  const participants = [...m.participants, { userId: guest.id, name: guest.fullName, role: "ASISTENTE", attendance: "ASISTIO" }];
  expect((await page.request.patch(`/api/panel/reuniones/${meetingId}`, { data: form(m, { participants }) })).status()).toBe(200);

  await authenticateAs(page, guest);
  const list = (await (await page.request.get("/api/panel/reuniones")).json()).meetings as { id: string }[];
  expect(list.some((r) => r.id === meetingId)).toBe(true);
  const detail = await (await page.request.get(`/api/panel/reuniones/${meetingId}`)).json();
  expect(detail).toMatchObject({ canEdit: false, canApprove: false });
  expect((await page.request.patch(`/api/panel/reuniones/${meetingId}`, { data: form(m) })).status()).toBe(403);
  expect((await page.request.patch(`/api/panel/reuniones/${meetingId}`, { data: { action: "approve" } })).status()).toBe(403);

  await page.goto(`/panel/reuniones/${meetingId}`);
  await expect(page.getByText(/ACTA-\d{3}/).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Imprimir / PDF" })).toBeVisible(); // abre en la pestaña Acta
  await expect(page.getByRole("button", { name: "Guardar" })).toHaveCount(0);

  await authenticateAs(page, outsider);
  expect((await page.request.get(`/api/panel/reuniones/${meetingId}`)).status()).toBe(404);
});

test("solo se aprueba finalizada; aprobada queda inmutable", async ({ page }) => {
  await authenticateAs(page, boss);
  await page.goto(`/panel/reuniones/${meetingId}`);
  await expect(page.getByRole("button", { name: "Aprobar acta" })).toHaveCount(0);
  expect((await page.request.patch(`/api/panel/reuniones/${meetingId}`, { data: { action: "approve" } })).status()).toBe(400);
  expect((await page.request.patch(`/api/panel/reuniones/${meetingId}`, { data: { action: "status", value: "APPROVED" } })).status()).toBe(400);

  expect((await page.request.patch(`/api/panel/reuniones/${meetingId}`, { data: { action: "status", value: "FINISHED" } })).status()).toBe(200);
  await page.reload();
  await page.getByRole("button", { name: "Aprobar acta" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Aprobar" }).click();
  await expect(page.getByText("Acta aprobada")).toBeVisible();
  await expect(page.getByText("Solo lectura")).toBeVisible();

  const m = (await (await page.request.get(`/api/panel/reuniones/${meetingId}`)).json()).meeting;
  expect(m.status).toBe("APPROVED");
  expect((await page.request.patch(`/api/panel/reuniones/${meetingId}`, { data: form(m, { title: `${PREFIX}cambiada` }) })).status()).toBe(409);
  expect((await page.request.post(`/api/panel/reuniones/${meetingId}/tareas`, { data: { title: `${PREFIX}tarde`, assigneeId: boss.id } })).status()).toBe(409);

  await page.getByRole("button", { name: "Acta" }).click();
  await expect(page.locator("article").first().getByText(`Aprobada por:`)).toBeVisible();
  await expect(page.locator("article").first().getByText(`${PREFIX}revisar molde`)).toBeVisible();
});

test("la barra inferior muestra las páginas de Reuniones", async ({ page }) => {
  await authenticateAs(page, boss);
  await page.goto("/panel/reuniones");
  for (const href of ["/panel/reuniones/nueva", "/panel/reuniones/plantillas"]) {
    await expect(page.locator(`a[href="${href}"]`).first()).toBeVisible();
  }
});
