import { getEffectivePermission, requireActiveUser } from "@/lib/permissions";
import { isSuperAdmin } from "@/lib/roles";
import { MEETING_ERRORS } from "@/lib/meetings";

/** Cualquier usuario activo del panel entra (ve sus reuniones como participante); el permiso decide el resto. */
export async function meetingAccess() {
  const auth = await requireActiveUser();
  if (!auth.ok) return { ok: false as const, res: Response.json({ error: "No autorizado" }, { status: auth.status }) };
  if (auth.user.role === "CUSTOMER") return { ok: false as const, res: Response.json({ error: "No autorizado" }, { status: 403 }) };
  const perm = await getEffectivePermission(auth.user, "MODULE_REUNIONES");
  return { ok: true as const, user: auth.user, perm, superAdmin: isSuperAdmin(auth.user) };
}

export const forbidden = () => Response.json({ error: "No autorizado" }, { status: 403 });

/** Traduce errores conocidos de lib/meetings y P2025 (el acta se aprobó o borró entre lectura y escritura). */
export function meetingError(e: unknown) {
  if ((e as { code?: string })?.code === "P2025") return Response.json({ error: MEETING_ERRORS.APPROVED }, { status: 409 });
  const msg = e instanceof Error ? MEETING_ERRORS[e.message] : undefined;
  if (msg) return Response.json({ error: msg }, { status: 400 });
  throw e;
}
