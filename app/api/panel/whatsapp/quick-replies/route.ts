import { requirePermission } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";

// Atajos del chat, compartidos por todo el equipo.
const KEY = "wati_quick_replies";

export async function GET() {
  const access = await requirePermission("MODULE_WHATSAPP", "view");
  if (!access.ok) return Response.json({ error: "No autorizado" }, { status: access.status });

  const row = await prisma!.appConfig.findUnique({ where: { key: KEY } });
  return Response.json(row ? JSON.parse(row.value) : []);
}

export async function PUT(request: Request) {
  const access = await requirePermission("MODULE_WHATSAPP", "edit");
  if (!access.ok) return Response.json({ error: "No autorizado" }, { status: access.status });

  const body: unknown = await request.json().catch(() => null);
  const ok =
    Array.isArray(body) &&
    body.length <= 100 &&
    body.every(
      (r) =>
        typeof r?.shortcut === "string" && /^[^\s/]{1,30}$/.test(r.shortcut) &&
        typeof r.text === "string" && r.text.trim() !== "" && r.text.length <= 4096,
    );
  if (!ok) return Response.json({ error: "Cada atajo necesita una palabra sin espacios y un mensaje." }, { status: 400 });

  const value = JSON.stringify(body.map(({ shortcut, text }) => ({ shortcut: shortcut.toLowerCase(), text })));
  await prisma!.appConfig.upsert({ where: { key: KEY }, update: { value }, create: { key: KEY, value } });
  return Response.json(JSON.parse(value));
}
