import Link from "next/link";
import { redirect } from "next/navigation";
import { requireActiveUser, getEffectivePermissions, PANEL_NO_ACCESS_PATH } from "@/lib/permissions";
import { isSuperAdmin } from "@/lib/roles";
import { prisma } from "@/lib/prisma";
import { NOT_SYSTEM_EMPLOYEE } from "@/lib/tickets";
import { MdArrowBack, MdChevronRight } from "react-icons/md";
import { NAV, type NavChild } from "../_components/panel-nav";
import { TileBoard, type Tile } from "../_components/tile-board";

const HIDDEN_KEYS = new Set(["inicio", "notificaciones"]);
const COLORS = 10;


export const dynamic = "force-dynamic";
export const metadata = { title: "Panel — Kliniu" };

const TZ = "America/Bogota";
const cop = (n: number) =>
  n.toLocaleString("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 0 });

type Kpi = { label: string; module: string; value: () => Promise<number | string> };

function startOfToday() {
  const ymd = new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date());
  return new Date(`${ymd}T00:00:00-05:00`);
}

// KPIs por vista: "inicio" = nivel 1; el resto, por departamento. Cada uno se muestra solo si el usuario ve su módulo.
const KPIS: Record<string, Kpi[]> = {
  inicio: [
    { label: "Vendido hoy", module: "MODULE_PEDIDOS", value: async () => cop(Number((await prisma!.order.aggregate({ where: { status: "PAID", createdAt: { gte: startOfToday() } }, _sum: { subtotal: true } }))._sum.subtotal ?? 0)) },
    { label: "Por despachar", module: "MODULE_PEDIDOS", value: () => prisma!.order.count({ where: { status: "PAID", shippingStatus: "PENDING" } }) },
    { label: "Esperando pago", module: "MODULE_PEDIDOS", value: () => prisma!.order.count({ where: { status: "PENDING" } }) },
  ],
  comercial: [],
  operaciones: [
    { label: "Órdenes de producción activas", module: "MODULE_PRODUCCION", value: () => prisma!.productionOrder.count({ where: { status: { in: ["APPROVED", "IN_PRODUCTION"] } } }) },
    { label: "Casos de calidad sin acción", module: "MODULE_CALIDAD", value: () => prisma!.qualityCase.count({ where: { status: { not: "PROPOSED_ACTION" } } }) },
    { label: "Mantenimientos pendientes", module: "MODULE_MANTENIMIENTO", value: () => prisma!.maintenanceOrder.count({ where: { status: { in: ["PENDING", "IN_PROGRESS"] } } }) },
  ],
  administracion: [
    { label: "Vacaciones/ausencias por aprobar", module: "MODULE_RRHH", value: () => prisma!.timeOffRequest.count({ where: { status: "PENDING" } }) },
    { label: "Empleados activos", module: "MODULE_RRHH", value: () => prisma!.employee.count({ where: { status: "ACTIVE", ...NOT_SYSTEM_EMPLOYEE } }) },
    { label: "Usuarios activos", module: "MODULE_USUARIOS", value: () => prisma!.user.count({ where: { status: "ACTIVE" } }) },
  ],
};
KPIS.comercial = [
  ...KPIS.inicio,
  { label: "Cotizaciones enviadas", module: "MODULE_COTIZACIONES", value: () => prisma!.quotation.count({ where: { status: "SENT" } }) },
  { label: "Campañas activas", module: "MODULE_CAMPANAS", value: () => prisma!.campaign.count({ where: { status: "ACTIVE" } }) },
  { label: "Productos sin stock", module: "MODULE_PRODUCTOS", value: () => prisma!.product.count({ where: { active: true, stock: { lte: 0 } } }) },
];

/** Un KPI que falla muestra "Sin datos"; nunca un número inventado. */
async function loadKpis(view: string, can: (m: string) => boolean) {
  const list = (KPIS[view] ?? []).filter((k) => can(k.module));
  return Promise.all(
    list.map(async (k) => {
      if (!prisma) return { label: k.label, value: "Sin datos" };
      try {
        const v = await k.value();
        return { label: k.label, value: typeof v === "number" ? v.toLocaleString("es-CO") : v };
      } catch {
        return { label: k.label, value: "Sin datos" };
      }
    }),
  );
}

export default async function PanelHome({ searchParams }: { searchParams: Promise<{ s?: string }> }) {
  const { s: sectionKey } = await searchParams;
  const access = await requireActiveUser();
  if (!access.ok) redirect("/login");
  const { user } = access;

  const perms = await getEffectivePermissions(user);
  const superAdmin = isSuperAdmin(user);
  const can = (m: string) => superAdmin || !!perms[m as keyof typeof perms]?.canView;
  if (!superAdmin && !Object.values(perms).some((p) => p.canView)) redirect(PANEL_NO_ACCESS_PATH);
  const canSee = (c: NavChild) =>
    c.superAdminOnly ? superAdmin : c.anyModule ? c.anyModule.some(can) : can(c.module);

  const visible = NAV.filter((n) => !HIDDEN_KEYS.has(n.key))
    .map((n) => ({ ...n, children: n.children?.filter(canSee) }))
    .filter((n) => (n.children ? n.children.length > 0 : !!n.module && can(n.module)));
  const departments = visible.filter((n) => !n.tool && !n.parent && n.children);
  const department = departments.find((n) => n.key === sectionKey);

  // Herramientas compartidas: van directo a su página, en cualquier nivel.
  const tools: Tile[] = visible
    .filter((n) => n.tool)
    .map((n, i) => ({ key: n.key, label: n.label, href: n.children?.[0]?.href ?? n.href, icon: n.icon, color: ((i + 6) % COLORS) + 1 }));

  // Nivel 1: departamentos. Nivel 2: módulos del departamento, agrupados por `group`.
  const groups: { title: string | null; tiles: Tile[] }[] = department
    ? department.children!.reduce<{ title: string | null; tiles: Tile[] }[]>((acc, c, i) => {
        if (c.group || acc.length === 0) acc.push({ title: c.group ?? null, tiles: [] });
        acc[acc.length - 1].tiles.push({ key: c.href, label: c.label, href: c.href, icon: c.icon, color: (i % COLORS) + 1 });
        return acc;
      }, [])
    : [
        {
          title: null,
          tiles: departments.map((n, i) => ({
            key: n.key,
            label: n.label,
            href: `/panel?s=${n.key}`,
            icon: n.icon,
            color: (i % COLORS) + 1,
            count: n.children!.length,
          })),
        },
      ];

  // Orden personal (botón "Organizar"): reordena dentro de cada grupo; los módulos nuevos quedan al final.
  const view = department?.key ?? "inicio";
  const saved = prisma
    ? await prisma.appConfig.findUnique({ where: { key: `tile_order:${user.id}:${view}` } }).catch(() => null)
    : null;
  if (saved) {
    let order: string[] = [];
    try { order = JSON.parse(saved.value); } catch {}
    const rank = (k: string) => { const i = order.indexOf(k); return i === -1 ? Infinity : i; };
    for (const g of groups) g.tiles.sort((a, b) => rank(a.key) - rank(b.key));
  }

  const now = new Date();
  const hour = Number(new Intl.DateTimeFormat("es-CO", { timeZone: TZ, hour: "numeric", hour12: false }).format(now));
  const greeting = hour < 12 ? "Buenos días" : hour < 19 ? "Buenas tardes" : "Buenas noches";
  const dateLabel = new Intl.DateTimeFormat("es-CO", { timeZone: TZ, weekday: "long", day: "numeric", month: "long" })
    .format(now)
    .toUpperCase();
  const firstName = user.fullName.split(" ")[0];

  // Las cifras son de toda la empresa: solo para quien tiene el Dashboard.
  const chips = can("MODULE_DASHBOARD") ? await loadKpis(view, can) : [];

  return (
    // Inicio (pocos ítems) va centrado; dentro de un departamento, alineado a la izquierda como una lista.
    <div className={`mx-auto max-w-[1000px] px-5 pb-32 pt-8 sm:px-6 sm:pt-10 ${department ? "" : "text-center"}`}>
      <p className="text-xs font-extrabold tracking-[0.12em] text-[#27B1B8]">{dateLabel}</p>
      <h1 className="mt-2 text-3xl font-extrabold italic text-[#002A2E] sm:text-5xl">
        {greeting}, <span className="text-[#27B1B8]">{firstName}</span>
      </h1>

      {chips.length > 0 && (
      <div className={`mt-6 gap-2.5 ${department ? "grid grid-cols-2 sm:flex sm:flex-wrap" : "flex flex-wrap justify-center"}`}>
        {chips.map((c) => (
          <div key={c.label} className={`min-w-0 rounded-2xl sm:min-w-[130px] border border-[#CFE8EA] bg-white px-4 py-3 ${department ? "" : "w-[calc(50%-0.3125rem)] sm:w-auto"}`}>
            <p className="text-[10px] font-bold uppercase tracking-[0.08em] text-[#004B52]/60">{c.label}</p>
            <p className="mt-1 text-xl font-extrabold text-[#004B52]">{c.value}</p>
          </div>
        ))}
      </div>
      )}

      {department ? (
        <div className="mt-10 flex items-center gap-3">
          <Link
            href="/panel"
            aria-label="Volver a departamentos"
            className="grid h-9 w-9 place-items-center rounded-full border border-[#CFE8EA] bg-white text-[#004B52] hover:bg-[#EAF7F8]"
          >
            <MdArrowBack size={18} />
          </Link>
          <nav aria-label="Ruta" className="flex items-center gap-1.5 text-xl font-extrabold">
            <Link href="/panel" className="text-[#004B52]/50 hover:text-[#004B52]">Inicio</Link>
            <MdChevronRight size={20} className="text-[#004B52]/40" aria-hidden />
            <h2 className="text-[#002A2E]">{department.label}</h2>
          </nav>
        </div>
      ) : (
        <h2 className="mt-10 text-xl font-extrabold text-[#002A2E]">Departamentos</h2>
      )}

      <TileBoard key={view} groups={groups} view={groups[0].tiles.length > 1 ? view : undefined} home={!department} />
      {groups[0].tiles.length === 0 && <p className="mt-10 text-sm text-[#64748B]">Sin módulos asignados.</p>}

      {tools.length > 0 && (
        <section aria-label="Herramientas compartidas" className="mt-12 border-t border-[#CFE8EA] pt-8">
          <h2 className="text-xs font-extrabold uppercase tracking-[0.1em] text-[#004B52]/60">Herramientas de todos los departamentos</h2>
          <TileBoard groups={[{ title: null, tiles: tools }]} home={!department} />
        </section>
      )}
    </div>
  );
}
