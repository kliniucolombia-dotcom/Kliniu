import { getEffectivePermission, requirePermission } from "@/lib/permissions";
import { canSignDispatch, createDispatchKpi, listDispatchKpis, parseDispatchInput } from "@/lib/dispatch-kpi";

export async function GET() {
  const access = await requirePermission("MODULE_BODEGAS", "view");
  if (!access.ok) return Response.json({ error: "No autorizado" }, { status: access.status });
  return Response.json({
    records: await listDispatchKpis(),
    permission: await getEffectivePermission(access.user, "MODULE_BODEGAS"),
    canSign: canSignDispatch(access.user),
  });
}

export async function POST(request: Request) {
  const access = await requirePermission("MODULE_BODEGAS", "create");
  if (!access.ok) return Response.json({ error: "No autorizado" }, { status: access.status });
  try {
    const data = parseDispatchInput(await request.json().catch(() => null));
    return Response.json({ record: await createDispatchKpi(data, access.user.fullName) });
  } catch (e) {
    if ((e as { code?: string }).code === "P2002") return Response.json({ error: "Ya hay un registro para esa fecha: edítalo" }, { status: 409 });
    if (e instanceof Error && e.message === "INVALID") return Response.json({ error: "Revisa la fecha y las cantidades (enteros, sin negativos)" }, { status: 400 });
    throw e;
  }
}
