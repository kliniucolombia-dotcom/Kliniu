"use client";
import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { MdChevronLeft, MdChevronRight, MdClose, MdExpandMore, MdLogout, MdMenu, MdSearch, MdViewCarousel } from "react-icons/md";
import { ROLE_LABELS } from "@/lib/roles";
import { NotificationBell } from "./notification-bell";
import { NAV, type NavChild, type NavItem } from "./panel-nav";

/** Vista clásica del panel: menú a la izquierda. Usa el mismo NAV y permisos que la barra inferior. */
export function PanelSidebar({
  visibleModules, isSuperAdmin, user, onProfile, onLogout, loggingOut, onSwitchView,
}: {
  visibleModules: Set<string> | null;
  isSuperAdmin: boolean;
  user: { fullName: string; avatarUrl: string | null; role: string } | null;
  onProfile: () => void;
  onLogout: () => void;
  loggingOut: boolean;
  onSwitchView: () => void;
}) {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  // El menú móvil se cierra solo al navegar (se guarda en qué ruta se abrió).
  const [openAt, setOpenAt] = useState<string | null>(null);
  const mobileOpen = openAt === pathname;
  const [areaOverride, setAreaOverride] = useState<Record<string, boolean>>({});
  const [closedGroups, setClosedGroups] = useState<Record<string, boolean>>({});
  const [search, setSearch] = useState("");

  const matches = (href: string) => pathname === href || (href !== "/panel" && pathname.startsWith(`${href}/`));
  const canSee = (c: NavChild) =>
    c.superAdminOnly ? isSuperAdmin : c.anyModule ? c.anyModule.some((m) => visibleModules?.has(m)) : !!visibleModules?.has(c.module);
  const q = search.trim().toLowerCase();

  const items: NavItem[] = NAV.flatMap((item) => {
    if (!visibleModules) return [];
    if (!item.children) {
      if (!item.label.toLowerCase().includes(q)) return [];
      const allowed = !!item.module && visibleModules.has(item.module);
      // En esta vista "Inicio" es el tablero comercial; sin ese permiso, el inicio de módulos.
      if (item.key === "inicio") return [{ ...item, href: allowed ? "/panel/tablero" : "/panel" }];
      return allowed ? [item] : [];
    }
    let children = item.children.filter(canSee);
    if (q && !item.label.toLowerCase().includes(q)) children = children.filter((c) => c.label.toLowerCase().includes(q));
    return children.length ? [{ ...item, children }] : [];
  });

  // La página más específica manda; las copias compartidas pertenecen a su área dueña.
  const current = items
    .flatMap((item) => (item.children ? item.children.filter((c) => !c.shared).map((c) => ({ key: item.key, href: c.href })) : [{ key: item.key, href: item.href }]))
    .filter((x) => matches(x.href))
    .sort((a, b) => b.href.length - a.href.length)[0];

  const itemClass = (active: boolean) =>
    `flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition-all ${
      active ? "bg-[#27B1B8] text-white shadow-[0_2px_8px_rgba(39,177,184,0.3)]" : "text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#1A1A1A]"
    } ${collapsed ? "md:justify-center" : ""}`;
  const hideWhenCollapsed = collapsed ? "md:hidden" : "";

  const brand = (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/favicon.ico" alt="Kliniu" className="h-8 w-8 shrink-0 rounded-lg" />
      <span className={hideWhenCollapsed}>
        <span className="block text-xs font-black leading-none text-[#1A1A1A]">Panel</span>
        <span className="block text-[10px] font-semibold text-[#27B1B8]">Comercial Kliniu</span>
      </span>
    </>
  );

  return (
    <>
      <div className="fixed inset-x-0 top-0 z-[60] flex h-14 items-center justify-between border-b border-[#E2E8F0] bg-white px-4 md:hidden">
        <Link href="/" className="flex items-center gap-2">{brand}</Link>
        <div className="flex items-center gap-2">
          <NotificationBell />
          <button
            type="button"
            onClick={() => setOpenAt(mobileOpen ? null : pathname)}
            aria-label={mobileOpen ? "Cerrar menú" : "Abrir menú"}
            aria-expanded={mobileOpen}
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#E2E8F0] text-[#1A1A1A]"
          >
            {mobileOpen ? <MdClose size={20} /> : <MdMenu size={20} />}
          </button>
        </div>
      </div>

      {mobileOpen && <div className="fixed inset-0 z-[60] bg-black/40 md:hidden" onClick={() => setOpenAt(null)} />}

      <aside
        className={`fixed inset-y-0 left-0 z-[70] flex h-screen w-64 shrink-0 flex-col border-r border-[#E2E8F0] bg-white transition-all duration-200 md:sticky md:top-0 md:z-30 md:translate-x-0 ${collapsed ? "md:w-16" : "md:w-56"} ${mobileOpen ? "translate-x-0" : "-translate-x-full"}`}
      >
        <Link href="/" title="Ir a la tienda" className={`flex items-center gap-2 border-b border-[#E2E8F0] px-4 py-4 transition-opacity hover:opacity-80 ${collapsed ? "md:justify-center" : ""}`}>
          {brand}
        </Link>

        <div className={`border-b border-[#E2E8F0] px-3 py-2.5 ${hideWhenCollapsed}`}>
          <div className="relative">
            <MdSearch size={16} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[#94A3B8]" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar en el menú…"
              aria-label="Buscar en el menú"
              className="w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] py-1.5 pl-8 pr-2 text-xs outline-none focus:border-[#27B1B8]"
            />
          </div>
        </div>

        <nav aria-label="Menú del panel" className="flex-1 overflow-y-auto px-2 py-3">
          {q && items.length === 0 && <p className="px-3 py-4 text-center text-xs text-[#94A3B8]">Sin resultados</p>}
          {items.map((item) => {
            const active = item.key === current?.key;
            if (!item.children) {
              return (
                <Link key={item.key} href={item.href} title={item.label} className={`mb-1 ${itemClass(active)}`}>
                  <span className="shrink-0">{item.icon}</span>
                  <span className={`flex-1 ${hideWhenCollapsed}`}>{item.label}</span>
                </Link>
              );
            }
            const isOpen = q ? true : (areaOverride[item.key] ?? active);
            const sections: { title?: string; icon?: React.ReactNode; children: NavChild[] }[] = [];
            item.children.forEach((c) => {
              if (c.group || !sections.length) sections.push({ title: c.group, icon: c.groupIcon, children: [c] });
              else sections[sections.length - 1].children.push(c);
            });
            return (
              <div key={item.key} className="mb-1">
                <button
                  type="button"
                  onClick={() => {
                    // Con el menú colapsado, tocar un área lo expande y la muestra.
                    setAreaOverride((p) => ({ ...p, [item.key]: collapsed ? true : !isOpen }));
                    setCollapsed(false);
                  }}
                  aria-expanded={isOpen}
                  title={item.label}
                  className={itemClass(active)}
                >
                  <span className="shrink-0">{item.icon}</span>
                  <span className={`flex-1 text-left ${hideWhenCollapsed}`}>{item.label}</span>
                  <MdExpandMore size={16} className={`opacity-70 transition-transform ${isOpen ? "rotate-180" : ""} ${hideWhenCollapsed}`} />
                </button>
                {isOpen && (
                  <div className={`mt-2 pl-1 ${hideWhenCollapsed}`}>
                    {sections.map((s, i) => {
                      const key = `${item.key}:${s.title ?? i}`;
                      const closed = !q && !!s.title && closedGroups[key];
                      return (
                        <div key={key} className={i ? "mt-1" : ""}>
                          {s.title && (
                            <button type="button" onClick={() => setClosedGroups((p) => ({ ...p, [key]: !p[key] }))} aria-expanded={!closed} className="flex w-full items-center gap-1.5 px-3 py-2 text-[#94A3B8] hover:text-[#64748B]">
                              {s.icon}
                              <span className="flex-1 text-left text-[12px] font-semibold uppercase tracking-wide">{s.title}</span>
                              <MdExpandMore size={14} className={`transition-transform ${closed ? "-rotate-90" : ""}`} />
                            </button>
                          )}
                          {!closed && s.children.map((c) => {
                            const here = current?.href === c.href && !c.shared;
                            return (
                              <Link
                                key={c.href}
                                href={c.href}
                                aria-current={here ? "page" : undefined}
                                className={`relative flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${here ? "bg-[#E8FAFB] text-[#0C535B]" : "text-[#475569] hover:bg-[#F8FAFC] hover:text-[#1A1A1A]"}`}
                              >
                                {here && <span className="absolute inset-y-1 left-0 w-[3px] rounded-full bg-[#27B1B8]" />}
                                <span className="shrink-0 opacity-80">{c.icon}</span>
                                {c.label}
                              </Link>
                            );
                          })}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </nav>

        <div className="space-y-2 border-t border-[#E2E8F0] p-3">
          <div className={`flex items-center gap-2 ${collapsed ? "md:flex-col" : ""}`}>
            <NotificationBell />
            {user && (
              <button type="button" onClick={onProfile} title={user.fullName} className={`flex min-w-0 flex-1 items-center gap-2.5 rounded-xl bg-[#F8FAFC] px-3 py-2 text-left transition-colors hover:bg-[#F1F5F9] ${collapsed ? "md:flex-none md:p-1" : ""}`}>
                {user.avatarUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={user.avatarUrl} alt="" className="h-8 w-8 shrink-0 rounded-full object-cover" />
                ) : (
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#27B1B8] text-xs font-bold text-white">{user.fullName.charAt(0).toUpperCase()}</span>
                )}
                <span className={`min-w-0 flex-1 ${hideWhenCollapsed}`}>
                  <span className="block truncate text-xs font-semibold text-[#1A1A1A]">{user.fullName}</span>
                  <span className="block truncate text-[10px] text-[#94A3B8]">{ROLE_LABELS[user.role as keyof typeof ROLE_LABELS] ?? user.role}</span>
                </span>
              </button>
            )}
          </div>
          <button type="button" onClick={onSwitchView} title="Cambiar a la vista de barra inferior" className="flex w-full items-center justify-center gap-2 rounded-xl border border-[#CFE8EA] px-3 py-2 text-xs font-semibold text-[#004B52] transition-colors hover:bg-[#E8FAFB]">
            <MdViewCarousel size={16} className="shrink-0" />
            <span className={hideWhenCollapsed}>Vista de barra</span>
          </button>
          <button type="button" onClick={onLogout} disabled={loggingOut} title="Cerrar sesión" className="flex w-full items-center justify-center gap-2 rounded-xl border border-red-100 bg-red-50 px-3 py-2 text-xs font-semibold text-red-500 transition-colors hover:border-red-300 hover:bg-red-100 disabled:opacity-60">
            <MdLogout size={16} className="shrink-0" />
            <span className={hideWhenCollapsed}>{loggingOut ? "Cerrando sesión..." : "Cerrar sesión"}</span>
          </button>
          <button type="button" onClick={() => setCollapsed((c) => !c)} title={collapsed ? "Expandir menú" : "Colapsar menú"} aria-label={collapsed ? "Expandir menú" : "Colapsar menú"} className="hidden h-7 w-full items-center justify-center rounded-lg border border-[#E2E8F0] text-[#94A3B8] transition-colors hover:border-[#27B1B8] hover:text-[#27B1B8] md:flex">
            {collapsed ? <MdChevronRight size={18} /> : <MdChevronLeft size={18} />}
          </button>
        </div>
      </aside>
    </>
  );
}
