import { expect, test, type Page } from "playwright/test";
import { SignJWT } from "jose";
import pg from "pg";
import { buildIcs, foldLine, icsText, inviteRecipients, meetingWindow, type IcsMeeting } from "../../lib/meetings-calendar";

/**
 * Fase 3.2 — calendario, .ics e invitaciones por correo.
 * La prueba de envío REAL solo corre con INVITE_TEST_EMAIL (un buzón de prueba): nunca se escribe a gente real.
 */
const PREFIX = "E2E-REU32-";
const TEST_EMAIL = process.env.INVITE_TEST_EMAIL ?? "";
const pool = () => new pg.Pool({ connectionString: process.env.DATABASE_URL });
type U = { id: string; email: string; role: string; fullName: string };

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

const base: IcsMeeting = {
  id: "abc", number: 7, title: "Comité, seguimiento; planta\\norte", date: new Date("2026-12-03T05:00:00.000Z"),
  startTime: "09:30", endTime: null, modality: "VIRTUAL", location: null, link: "https://meet.google.com/abc-defg-hij",
  updatedAt: new Date("2026-11-26T15:00:00Z"), agenda: [{ title: "Indicadores" }, { title: "" }, { title: "Compras de resina" }],
  participants: [
    { name: "Ana Pérez", email: "Ana@Kliniu.com ", role: "PRESIDE" },
    { name: "Ana duplicada", email: "ana@kliniu.com", role: "ASISTENTE" },
    { name: "Sin correo", email: null, role: "ASISTENTE" },
    { name: "Correo malo", email: "no-es-correo", role: "INVITADO" },
  ],
};

test.describe.configure({ mode: "serial" });
let boss: U;
let meetingId = "";

test.beforeAll(async () => {
  [boss] = await q<U>(`SELECT id, email, role, "fullName" FROM "User" WHERE role = 'JEFE_OPERACIONES' AND status = 'ACTIVE' ORDER BY "createdAt" LIMIT 1`);
  if (!boss) throw new Error("Usuario E2E no disponible");
});

test.afterAll(async () => {
  const ids = (await q<{ id: string }>(`SELECT id FROM "Meeting" WHERE title LIKE $1`, [`${PREFIX}%`])).map((r) => r.id);
  if (meetingId) ids.push(meetingId);
  await q(`DELETE FROM "AuditLog" WHERE entity = 'meeting' AND "entityId" = ANY($1)`, [ids]);
  await q(`DELETE FROM "Meeting" WHERE title LIKE $1`, [`${PREFIX}%`]);
  await q(`SELECT setval(pg_get_serial_sequence('"Meeting"', 'number'), COALESCE((SELECT MAX(number) FROM "Meeting"), 0) + 1, false)`);
});

test(".ics: hora de Bogotá en UTC, texto escapado, líneas ≤ 75 octetos, destinatarios limpios", () => {
  const win = meetingWindow(base)!;
  expect(win.start.toISOString()).toBe("2026-12-03T14:30:00.000Z"); // 9:30 a. m. Bogotá
  expect(win.end.toISOString()).toBe("2026-12-03T15:30:00.000Z"); // sin hora de fin: 1 hora
  expect(meetingWindow({ ...base, endTime: "08:00" })!.end.toISOString()).toBe("2026-12-03T15:30:00.000Z"); // fin antes del inicio
  expect(meetingWindow({ ...base, startTime: null })).toBeNull();

  const ics = buildIcs(base, "REQUEST", { panelUrl: "https://kliniu.com/panel/reuniones/abc", now: new Date("2026-11-26T16:00:00Z") });
  const unfolded = ics.replace(/\r\n /g, "");
  expect(unfolded).toContain("DTSTART:20261203T143000Z");
  expect(unfolded).toContain("DTEND:20261203T153000Z");
  expect(unfolded).toContain("SUMMARY:Comité\\, seguimiento\\; planta\\\\norte");
  expect(unfolded).toContain("UID:reunion-abc@kliniu.com");
  expect(unfolded).toContain("METHOD:REQUEST");
  expect(unfolded).toContain("1. Indicadores\\n3. Compras de resina");
  expect(unfolded.match(/^ATTENDEE/gm)).toHaveLength(1); // duplicado, sin correo y correo malo fuera
  expect(unfolded).toContain("ROLE=CHAIR;PARTSTAT=NEEDS-ACTION;RSVP=TRUE:mailto:ana@kliniu.com");
  for (const line of ics.split("\r\n")) expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75);
  expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);

  // La cancelación lleva SEQUENCE mayor que la invitación para que el calendario la aplique.
  const seq = (s: string) => Number(/SEQUENCE:(\d+)/.exec(s)![1]);
  const cancel = buildIcs(base, "CANCEL", { panelUrl: "x", now: new Date("2026-11-27T10:00:00Z") });
  expect(seq(cancel)).toBeGreaterThan(seq(ics));
  expect(cancel).toContain("STATUS:CANCELLED");
  expect(cancel).not.toContain("BEGIN:VALARM");

  expect(icsText("a\nb")).toBe("a\\nb");
  expect(foldLine("á".repeat(60)).split("\r\n ").every((l) => Buffer.byteLength(l) <= 75)).toBe(true);
  expect(inviteRecipients(base.participants)).toEqual([{ name: "Ana Pérez", email: "ana@kliniu.com", role: "PRESIDE" }]);
});

test("API: .ics descargable; sin hora o sin correos no se invita", async ({ page }) => {
  await authenticateAs(page, boss);
  meetingId = (await (await page.request.post("/api/panel/reuniones", { data: {} })).json()).meeting.id;
  const m = (await (await page.request.get(`/api/panel/reuniones/${meetingId}`)).json()).meeting;
  const body = (patch: Record<string, unknown>) => ({
    title: `${PREFIX}comite`, date: "2026-12-03", modality: "VIRTUAL", link: "https://meet.google.com/abc-defg-hij",
    agenda: m.agenda, conclusions: m.conclusions, participants: m.participants.map((p: Record<string, unknown>) => ({ ...p, email: null })), ...patch,
  });

  // Sin hora: ni .ics ni invitación.
  expect((await page.request.patch(`/api/panel/reuniones/${meetingId}`, { data: body({ startTime: null }) })).status()).toBe(200);
  expect((await page.request.get(`/api/panel/reuniones/${meetingId}/ics`)).status()).toBe(400);
  expect((await page.request.post(`/api/panel/reuniones/${meetingId}/invitar`)).status()).toBe(400);

  // Con hora pero nadie con correo: no se envía nada.
  await page.request.patch(`/api/panel/reuniones/${meetingId}`, { data: body({ startTime: "09:30", endTime: "10:15" }) });
  const none = await page.request.post(`/api/panel/reuniones/${meetingId}/invitar`);
  expect(none.status()).toBe(400);
  expect((await none.json()).error).toContain("Ningún participante tiene correo");

  const ics = await page.request.get(`/api/panel/reuniones/${meetingId}/ics`);
  expect(ics.status()).toBe(200);
  expect(ics.headers()["content-type"]).toContain("text/calendar");
  const text = (await ics.text()).replace(/\r\n /g, "");
  expect(text).toContain("DTSTART:20261203T143000Z");
  expect(text).toContain("DTEND:20261203T151500Z");
  expect(text).toContain("METHOD:PUBLISH");
});

test("UI: el calendario muestra la reunión en su día y lleva a ella", async ({ page }) => {
  await authenticateAs(page, boss);
  await page.goto("/panel/reuniones");
  await page.getByRole("button", { name: "Calendario" }).click();
  await expect(page.getByRole("button", { name: "Calendario" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByLabel("Desde")).toHaveCount(0); // el mes manda
  // Navega hasta diciembre de 2026.
  const heading = page.getByRole("heading", { level: 2 });
  for (let i = 0; i < 24 && !/diciembre 2026/i.test(await heading.innerText()); i++) {
    const after = /^(\w+) (\d{4})$/.exec((await heading.innerText()).trim());
    const ahead = after ? Number(after[2]) < 2026 || (Number(after[2]) === 2026 && after[1].toLowerCase() !== "diciembre") : true;
    await page.getByRole("button", { name: ahead ? "Mes siguiente" : "Mes anterior" }).click();
  }
  await expect(heading).toHaveText(/diciembre 2026/i);
  const link = page.getByRole("link", { name: new RegExp(`${PREFIX}comite`) });
  await expect(link).toBeVisible();
  await expect(link).toHaveAttribute("title", /9:30 a\. m\. · Borrador/);
  await link.click();
  await expect(page).toHaveURL(new RegExp(`/panel/reuniones/${meetingId}$`));
  await expect(page.getByRole("link", { name: "Agregar a mi calendario" })).toHaveAttribute("href", `/api/panel/reuniones/${meetingId}/ics`);
});

test("correo real: invitación, actualización y cancelación a un buzón de prueba", async ({ page }) => {
  test.skip(!TEST_EMAIL, "Define INVITE_TEST_EMAIL con un buzón de prueba");
  await authenticateAs(page, boss);
  const m = (await (await page.request.get(`/api/panel/reuniones/${meetingId}`)).json()).meeting;
  // Solo el buzón de prueba tiene correo: así no se escribe a nadie real.
  const participants = [
    { ...m.participants[0], email: TEST_EMAIL },
    { userId: null, name: "Invitado sin correo", role: "INVITADO", attendance: "PENDIENTE", email: null, company: "Proveedor" },
  ];
  await page.request.patch(`/api/panel/reuniones/${meetingId}`, {
    data: { title: `${PREFIX}comite`, date: "2026-12-03", startTime: "09:30", endTime: "10:15", modality: "VIRTUAL", link: "https://meet.google.com/abc-defg-hij", agenda: m.agenda, conclusions: m.conclusions, participants },
  });

  await page.goto(`/panel/reuniones/${meetingId}`);
  await page.getByRole("button", { name: "Enviar invitación" }).click();
  await expect(page.getByText(/con el archivo de calendario a 1 participante/)).toBeVisible();
  await page.getByRole("button", { name: "Enviar", exact: true }).click();
  await expect(page.getByText(/Invitación enviada a 1 \(sin correo: Invitado sin correo\)/)).toBeVisible({ timeout: 20_000 });
  const [log] = await q<{ meta: { kind: string; sent: string[] } }>(`SELECT meta FROM "AuditLog" WHERE action = 'meeting.invite' AND "entityId" = $1`, [meetingId]);
  expect(log.meta.kind).toBe("invite");

  // Ya invitada: el botón pasa a reenviar y sale como actualización.
  await page.getByRole("button", { name: "Reenviar invitación" }).click();
  await page.getByRole("button", { name: "Enviar", exact: true }).click();
  await expect(page.getByText(/Actualización enviada a 1/)).toBeVisible({ timeout: 20_000 });

  // Eliminar con aviso (lo hace quien tiene permiso de borrar): manda la cancelación y borra.
  const [admin] = await q<U>(`SELECT id, email, role, "fullName" FROM "User" WHERE role = 'SUPERADMIN' AND status = 'ACTIVE' ORDER BY "createdAt" LIMIT 1`);
  await authenticateAs(page, admin);
  await page.goto(`/panel/reuniones/${meetingId}`);
  await page.getByRole("button", { name: "Eliminar reunión" }).click();
  await page.getByRole("button", { name: "Eliminar", exact: true }).click();
  await expect(page.getByText("Los participantes recibieron la invitación")).toBeVisible();
  const del = page.waitForResponse((r) => r.url().includes(`/api/panel/reuniones/${meetingId}?notify=1`) && r.request().method() === "DELETE");
  await page.getByRole("button", { name: "Sí, avisar" }).click();
  expect((await (await del).json()).cancelled).toHaveLength(1);
  await expect(page).toHaveURL(/\/panel\/reuniones$/);
});
