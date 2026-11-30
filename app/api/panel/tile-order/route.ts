import { getSessionFromCookies } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

/** Orden personal de los íconos del home del panel, por vista ("inicio" o un departamento). */
export async function POST(req: Request) {
  const session = await getSessionFromCookies();
  if (!session) return Response.json({ error: "UNAUTHORIZED" }, { status: 401 });
  if (!prisma) return Response.json({ error: "NO_DB" }, { status: 503 });

  const body = (await req.json().catch(() => null)) as { view?: unknown; keys?: unknown } | null;
  const view = body?.view;
  const keys = body?.keys;
  if (typeof view !== "string" || !/^[a-z0-9_-]{1,40}$/.test(view)) {
    return Response.json({ error: "INVALID_VIEW" }, { status: 400 });
  }
  if (!Array.isArray(keys) || keys.length > 100 || keys.some((k) => typeof k !== "string" || k.length > 200)) {
    return Response.json({ error: "INVALID_KEYS" }, { status: 400 });
  }

  const key = `tile_order:${session.userId}:${view}`;
  if (keys.length === 0) {
    await prisma.appConfig.deleteMany({ where: { key } });
  } else {
    const value = JSON.stringify(keys);
    await prisma.appConfig.upsert({ where: { key }, create: { key, value }, update: { value } });
  }
  return Response.json({ ok: true });
}
