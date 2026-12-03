import { expect, test, type Page } from "playwright/test";
import { SignJWT } from "jose";
import pg from "pg";
import { parseDecisions, tally, voterKey, type Decision } from "../../lib/meetings-votes";

/** Fase 3.3 — decisiones y votaciones (las registra la secretaría, 1 persona = 1 voto). */
const PREFIX = "E2E-REU33-";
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

const P = (name: string, attendance = "ASISTIO", role = "ASISTENTE") => ({ userId: null, name, role, attendance });
const dec = (votes: Decision["votes"], majority: Decision["majority"] = "SIMPLE", quorumPct = 50) => ({ votes, majority, quorumPct });
const k = (name: string) => voterKey({ userId: null, name });

test.describe.configure({ mode: "serial" });
let boss: U;
let meetingId = "";

test.beforeAll(async () => {
  [boss] = await q<U>(`SELECT id, email, role, "fullName" FROM "User" WHERE role = 'JEFE_OPERACIONES' AND status = 'ACTIVE' ORDER BY "createdAt" LIMIT 1`);
  if (!boss) throw new Error("Usuario E2E no disponible");
});

test.afterAll(async () => {
  await q(`DELETE FROM "Meeting" WHERE title LIKE $1`, [`${PREFIX}%`]);
  await q(`SELECT setval(pg_get_serial_sequence('"Meeting"', 'number'), COALESCE((SELECT MAX(number) FROM "Meeting"), 0) + 1, false)`);
});

test("conteo: quórum, mayorías, abstención, conflicto e invitados", () => {
  const four = [P("Ana"), P("Beto"), P("Caro"), P("Dani", "AUSENTE"), P("Externo", "ASISTIO", "INVITADO")];
  // El invitado no cuenta; Dani ausente sin voto tampoco está presente.
  let t = tally(dec({ [k("Ana")]: "FAVOR", [k("Beto")]: "CONTRA", [k("Caro")]: "FAVOR" }), four);
  expect([t.eligible, t.present, t.favor, t.contra, t.result]).toEqual([4, 3, 2, 1, "APROBADA"]);
  // Falta un voto de un presente → en votación.
  expect(tally(dec({ [k("Ana")]: "FAVOR" }), four).result).toBe("EN_VOTACION");
  // Abstención: simple aprueba 1-0, absoluta (1 > 3/2) no.
  const abst = { [k("Ana")]: "FAVOR", [k("Beto")]: "ABSTENCION", [k("Caro")]: "ABSTENCION" } as const;
  expect(tally(dec(abst), four).result).toBe("APROBADA");
  expect(tally(dec(abst, "ABSOLUTA"), four).result).toBe("RECHAZADA");
  // Empate simple: rechazada. Dos tercios: 2 de 3 sí.
  expect(tally(dec({ [k("Ana")]: "FAVOR", [k("Beto")]: "CONTRA", [k("Caro")]: "ABSTENCION" }), four).result).toBe("RECHAZADA");
  expect(tally(dec({ [k("Ana")]: "FAVOR", [k("Beto")]: "FAVOR", [k("Caro")]: "CONTRA" }, "DOS_TERCIOS"), four).result).toBe("APROBADA");
  expect(tally(dec({ [k("Ana")]: "FAVOR", [k("Beto")]: "FAVOR", [k("Caro")]: "CONTRA" }, "UNANIMIDAD"), four).result).toBe("RECHAZADA");
  // Quórum: 1 presente de 4 (25 %) < 50 %.
  const one = [P("Ana"), P("Beto", "PENDIENTE"), P("Caro", "PENDIENTE"), P("Dani", "PENDIENTE")];
  expect(tally(dec({ [k("Ana")]: "FAVOR" }), one).result).toBe("SIN_QUORUM");
  expect(tally(dec({ [k("Ana")]: "FAVOR" }, "SIMPLE", 25), one).result).toBe("APROBADA");
  // Si votó, estaba: el voto cuenta como asistencia.
  expect(tally(dec({ [k("Ana")]: "FAVOR", [k("Beto")]: "FAVOR" }), one).present).toBe(2);
  // Conflicto: se aparta del cálculo (no suma a votantes ni a quórum).
  t = tally(dec({ [k("Ana")]: "FAVOR", [k("Beto")]: "CONFLICTO", [k("Caro")]: "FAVOR" }), four);
  expect([t.eligible, t.present, t.conflicts, t.result]).toEqual([3, 2, 1, "APROBADA"]);
  // Sin votantes (solo invitados).
  expect(tally(dec({}), [P("X", "ASISTIO", "INVITADO")]).result).toBe("SIN_VOTANTES");
  // El voto se ata a la cuenta, o al nombre del externo sin importar mayúsculas/espacios.
  expect(voterKey({ userId: "u1", name: "Ana" })).toBe("u1");
  expect(voterKey({ userId: null, name: " Ana Pérez " })).toBe(voterKey({ userId: null, name: "ana pérez" }));
});

test("parseDecisions limpia lo que llega del cliente", () => {
  const [d, ...rest] = parseDecisions([
    { topic: "  Compra  ", majority: "HACK", quorumPct: 300, status: "X", voting: "si", votes: { a: "FAVOR", b: "MAYBE", c: 1 } },
    { topic: "   " },
    "basura",
  ]);
  expect(rest).toHaveLength(0);
  expect(d).toMatchObject({ topic: "Compra", majority: "SIMPLE", quorumPct: 100, status: "PENDIENTE", voting: false, votes: { a: "FAVOR" }, agendaId: null });
});

test("UI: la secretaría registra la votación, se guarda y sale en el acta", async ({ page }) => {
  await authenticateAs(page, boss);
  meetingId = (await (await page.request.post("/api/panel/reuniones", { data: {} })).json()).meeting.id;
  const m = (await (await page.request.get(`/api/panel/reuniones/${meetingId}`)).json()).meeting;
  const res = await page.request.patch(`/api/panel/reuniones/${meetingId}`, {
    data: {
      title: `${PREFIX}junta`, date: "2026-12-04", modality: "PRESENCIAL", agenda: [{ id: "p1", title: "Compras" }], conclusions: [],
      participants: [
        { ...m.participants[0], attendance: "ASISTIO" },
        { userId: null, name: "Laura Externa", role: "ASISTENTE", attendance: "ASISTIO" },
        { userId: null, name: "Mario Externo", role: "ASISTENTE", attendance: "ASISTIO" },
        { userId: null, name: "Cliente Invitado", role: "INVITADO", attendance: "ASISTIO" },
      ],
    },
  });
  expect(res.status()).toBe(200);

  await page.goto(`/panel/reuniones/${meetingId}`);
  await page.getByRole("button", { name: /^Decisiones/ }).click();
  await page.getByRole("button", { name: "Decisión", exact: true }).click();
  await page.getByLabel("Tema de la decisión 1").fill("Comprar molde nuevo");
  await page.getByLabel("Propuesta de la decisión 1").fill("Aprobar la compra del molde de dispensador");
  await page.getByRole("button", { name: /^Sin punto/ }).click();
  await page.getByRole("button", { name: "1. Compras" }).click();
  await page.getByRole("button", { name: "Someter a votación" }).click();

  // El invitado no aparece como votante.
  await expect(page.getByRole("group", { name: "Voto de Cliente Invitado" })).toHaveCount(0);
  await expect(page.getByText("En votación", { exact: true })).toBeVisible(); // 3 presentes, ninguno ha votado
  await page.getByRole("group", { name: `Voto de ${boss.fullName}` }).getByRole("button", { name: "A favor" }).click();
  await expect(page.getByText("En votación", { exact: true })).toBeVisible();
  await page.getByRole("group", { name: "Voto de Laura Externa" }).getByRole("button", { name: "A favor" }).click();
  const mario = page.getByRole("group", { name: "Voto de Mario Externo" });
  await mario.getByRole("button", { name: "En contra" }).click();
  await expect(mario.getByRole("button", { name: "En contra" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("Aprobada", { exact: true })).toBeVisible();
  await expect(page.getByText(/2 a favor · 1 en contra · 0 abstención · quórum 3\/3/)).toBeVisible();

  await page.getByRole("button", { name: "Guardar" }).click();
  await expect(page.getByRole("status")).toHaveText("Reunión guardada");

  // Persistió con los votos atados a la cuenta / nombre.
  const [row] = await q<{ decisions: Decision[] }>(`SELECT decisions FROM "Meeting" WHERE id = $1`, [meetingId]);
  expect(row.decisions).toHaveLength(1);
  expect(row.decisions[0].votes).toEqual({ [boss.id]: "FAVOR", [k("Laura Externa")]: "FAVOR", [k("Mario Externo")]: "CONTRA" });

  await page.reload();
  await page.getByRole("button", { name: /^Acta/ }).click();
  const acta = page.locator("article").first();
  await expect(acta.getByRole("heading", { name: "Decisiones" })).toBeVisible();
  await expect(acta.getByText("Comprar molde nuevo")).toBeVisible();
  await expect(acta.getByText(/Punto 1 del orden del día · Votación \(mayoría simple\): 2 a favor · 1 en contra/)).toBeVisible();
});

test("UI: aprobar el acta avisa si hay una votación abierta", async ({ page }) => {
  await authenticateAs(page, boss);
  const m = (await (await page.request.get(`/api/panel/reuniones/${meetingId}`)).json()).meeting;
  await page.request.patch(`/api/panel/reuniones/${meetingId}`, {
    data: {
      title: m.title, date: "2026-12-04", modality: m.modality, agenda: m.agenda, conclusions: [], participants: m.participants,
      decisions: [...m.decisions, { topic: "Cambiar proveedor de resina", voting: true, votes: {} }],
    },
  });
  await page.request.patch(`/api/panel/reuniones/${meetingId}`, { data: { action: "status", value: "FINISHED" } });

  await page.goto(`/panel/reuniones/${meetingId}`);
  await page.getByRole("button", { name: "Aprobar acta" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("«Cambiar proveedor de resina» (en votación) sigue abierta");
  await dialog.getByRole("button", { name: "Cancelar" }).click();
  await expect(page.getByRole("button", { name: "Aprobar acta" })).toBeVisible();
});
