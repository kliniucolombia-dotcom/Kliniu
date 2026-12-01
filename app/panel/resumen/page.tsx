import Link from "next/link";
import { redirect } from "next/navigation";
import { requireActiveUser, getEffectivePermissions, PANEL_NO_ACCESS_PATH } from "@/lib/permissions";
import { isSuperAdmin } from "@/lib/roles";
import { prisma } from "@/lib/prisma";

/** Inicio de la vista de menú lateral para quien no tiene el Dashboard: solo cifras propias. */
export const dynamic = "force-dynamic";
export const metadata = { title: "Mi resumen — Kliniu" };

const TZ = "America/Bogota";
const cop = (n: number) => n.toLocaleString("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 0 });
const date = (d: Date) => d.toLocaleDateString("es-CO", { timeZone: TZ, day: "numeric", month: "short" });

const SHIPPING = { PENDING: "Pendiente", PREPARING: "En preparación", SHIPPED: "Enviado", DELIVERED: "Entregado", CANCELLED: "Cancelado" };
const QUOTE = { DRAFT: "Borrador", SENT: "Enviada", APPROVED: "Aprobada", REJECTED: "Rechazada", EXPIRED: "Vencida" };

async function loadOrders(userId: string, monthStart: Date) {
  const [sold, toShip, waiting, recent] = await Promise.all([
    prisma!.order.aggregate({ where: { assignedSellerId: userId, status: "PAID", createdAt: { gte: monthStart } }, _sum: { subtotal: true } }),
    prisma!.order.count({ where: { assignedSellerId: userId, status: "PAID", shippingStatus: "PENDING" } }),
    prisma!.order.count({ where: { assignedSellerId: userId, status: "PENDING" } }),
    prisma!.order.findMany({ where: { assignedSellerId: userId }, orderBy: { createdAt: "desc" }, take: 6, select: { id: true, customerName: true, createdAt: true, subtotal: true, status: true, shippingStatus: true } }),
  ]);
  return {
    kpis: [
      { label: "Mis ventas del mes", value: cop(sold._sum.subtotal ?? 0) },
      { label: "Por despachar", value: String(toShip) },
      { label: "Esperando pago", value: String(waiting) },
    ],
    rows: recent.map((o) => ({ id: o.id, title: o.customerName, sub: date(o.createdAt), amount: cop(o.subtotal), status: o.status === "PENDING" ? "Esperando pago" : o.status === "CANCELLED" ? "Cancelado" : SHIPPING[o.shippingStatus] })),
  };
}

async function loadQuotes(userId: string) {
  const [drafts, sent, approved, recent] = await Promise.all([
    prisma!.quotation.count({ where: { sellerId: userId, status: "DRAFT" } }),
    prisma!.quotation.count({ where: { sellerId: userId, status: "SENT" } }),
    prisma!.quotation.count({ where: { sellerId: userId, status: "APPROVED" } }),
    prisma!.quotation.findMany({ where: { sellerId: userId }, orderBy: { createdAt: "desc" }, take: 6, include: { client: { select: { fullName: true } }, items: { select: { quantity: true, unitPrice: true } } } }),
  ]);
  return {
    kpis: [
      { label: "Cotizaciones en borrador", value: String(drafts) },
      { label: "Cotizaciones enviadas", value: String(sent) },
      { label: "Cotizaciones aprobadas", value: String(approved) },
    ],
    rows: recent.map((c) => ({
      id: c.id,
      title: c.client.fullName,
      sub: `${c.number} · ${date(c.createdAt)}`,
      amount: cop(c.items.reduce((sum, i) => sum + i.quantity * i.unitPrice, 0)),
      status: QUOTE[c.status],
    })),
  };
}

export default async function MiResumen() {
  const access = await requireActiveUser();
  if (!access.ok) redirect("/login");
  const { user } = access;
  const perms = await getEffectivePermissions(user);
  const superAdmin = isSuperAdmin(user);
  if (!superAdmin && !Object.values(perms).some((p) => p.canView)) redirect(PANEL_NO_ACCESS_PATH);
  const can = (m: keyof typeof perms) => superAdmin || perms[m]?.canView;

  const today = new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date());
  const monthStart = new Date(`${today.slice(0, 7)}-01T00:00:00-05:00`);

  // Un fallo de la base de datos muestra "Sin datos"; nunca un número inventado.
  const load = async (title: string, href: string, loader: () => ReturnType<typeof loadOrders | typeof loadQuotes>) => ({
    title,
    href,
    data: prisma ? await loader().catch(() => null) : null,
  });
  const sections = await Promise.all([
    ...(can("MODULE_PEDIDOS") ? [load("Mis pedidos", "/panel/pedidos", () => loadOrders(user.id, monthStart))] : []),
    ...(can("MODULE_COTIZACIONES") ? [load("Mis cotizaciones", "/panel/cotizaciones", () => loadQuotes(user.id))] : []),
  ]);
  const kpis = sections.flatMap((s) => s.data?.kpis ?? []);

  return (
    <div className="mx-auto max-w-[1200px] px-4 py-6 sm:px-6">
      <p className="text-xs font-bold uppercase tracking-[0.12em] text-[#27B1B8]">Mi resumen</p>
      <h1 className="mt-1 text-2xl font-black text-[#1A1A1A]">Hola, {user.fullName}</h1>

      {kpis.length > 0 && (
        <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-3">
          {kpis.map((k) => (
            <div key={k.label} className="min-w-0 rounded-2xl border border-[#E2E8F0] bg-white p-4">
              <p className="text-[10px] font-semibold uppercase tracking-widest text-[#94A3B8]">{k.label}</p>
              <p className="mt-1 text-xl font-black text-[#0C535B]">{k.value}</p>
            </div>
          ))}
        </div>
      )}

      {sections.length === 0 ? (
        <p className="mt-6 rounded-2xl border border-[#E2E8F0] bg-white p-6 text-sm text-[#64748B]">
          Sin datos para tu resumen. Entra a tus módulos desde el menú de la izquierda.
        </p>
      ) : (
        <div className="mt-6 grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-2">
          {sections.map((s) => (
            <section key={s.href} className="min-w-0 rounded-2xl border border-[#E2E8F0] bg-white p-5">
              <div className="mb-3 flex items-center justify-between gap-2">
                <h2 className="text-sm font-black text-[#1A1A1A]">{s.title}</h2>
                <Link href={s.href} className="text-xs font-semibold text-[#0C535B] hover:underline">Ver todo</Link>
              </div>
              {!s.data ? (
                <p className="text-xs text-[#94A3B8]">Sin datos.</p>
              ) : s.data.rows.length === 0 ? (
                <p className="text-xs text-[#94A3B8]">Todavía no tienes registros.</p>
              ) : (
                <ul className="divide-y divide-[#F1F5F9]">
                  {s.data.rows.map((r) => (
                    <li key={r.id} className="flex items-center justify-between gap-3 py-2.5">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-[#1A1A1A]">{r.title}</p>
                        <p className="text-xs text-[#94A3B8]">{r.sub}</p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="text-sm font-bold text-[#0C535B]">{r.amount}</p>
                        <p className="text-xs text-[#64748B]">{r.status}</p>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
