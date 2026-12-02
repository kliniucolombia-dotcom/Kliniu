import { requirePermission } from "@/lib/permissions";
import { canSignDispatch, deleteDispatchKpi, getDispatchKpi, parseDispatchInput, signDispatchKpi, updateDispatchKpi } from "@/lib/dispatch-kpi";
import { isRecord } from "@/lib/operations-validation";

type Ctx = { params: Promise<{ id: string }> };
const fail = (error: string, status: number) => Response.json({ error }, { status });

function handle(e: unknown) {
  const code = (e as { code?: string }).code;
  if (code === "P2002") return fail("Ya hay un registro para esa fecha", 409);
  if (code === "P2025") return fail("El registro cambió o ya está firmado. Recarga la página", 409);
  if (e instanceof Error && e.message === "INVALID") return fail("Datos inválidos", 400);
  throw e;
}

export async function PATCH(request: Request, { params }: Ctx) {
  const access = await requirePermission("MODULE_BODEGAS", "view");
  if (!access.ok) return fail("No autorizado", access.status);
  const { id } = await params;
  const body: unknown = await request.json().catch(() => null);
  try {
    if (isRecord(body) && body.action === "sign") {
      if (!canSignDispatch(access.user)) return fail("No tienes permiso para firmar", 403);
      return Response.json({ record: await signDispatchKpi(id, access.user.fullName, body.signatureData, body.updatedAt) });
    }
    const edit = await requirePermission("MODULE_BODEGAS", "edit");
    if (!edit.ok) return fail("No autorizado", edit.status);
    const current = await getDispatchKpi(id);
    if (!current) return fail("No existe", 404);
    if (current.signedAt && !canSignDispatch(access.user)) return fail("Ya está firmado: solo un firmante puede corregirlo", 403);
    return Response.json({ record: await updateDispatchKpi(id, parseDispatchInput(body)) });
  } catch (e) {
    return handle(e);
  }
}

export async function DELETE(_: Request, { params }: Ctx) {
  const access = await requirePermission("MODULE_BODEGAS", "delete");
  if (!access.ok) return fail("No autorizado", access.status);
  try {
    await deleteDispatchKpi((await params).id);
    return Response.json({ ok: true });
  } catch (e) {
    return handle(e);
  }
}
