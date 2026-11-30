"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { MdArrowBack, MdArrowForward, MdCheck, MdDragIndicator, MdRestartAlt, MdTune } from "react-icons/md";

export type Tile = { key: string; label: string; href: string; icon: React.ReactNode; color: number; count?: number };
export type TileGroup = { title: string | null; tiles: Tile[] };

/** Grilla de íconos del home. Con `view`, el usuario puede reordenarlos dentro de cada grupo (se guarda por usuario). */
export function TileBoard({ groups: initial, view, home }: { groups: TileGroup[]; view?: string; home?: boolean }) {
  const [groups, setGroups] = useState(initial);
  const [editing, setEditing] = useState(false);
  const [drag, setDrag] = useState<{ g: number; i: number } | null>(null);
  const [error, setError] = useState(false);

  // Guardados en serie: si dos POST viajan a la vez, el más viejo podría llegar último y pisar al nuevo.
  const queue = useRef<Promise<void>>(Promise.resolve());
  const save = (keys: string[]) =>
    (queue.current = queue.current.then(() =>
      fetch("/api/panel/tile-order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ view, keys }),
      })
        .then((r) => setError(!r.ok))
        .catch(() => setError(true)),
    ));

  const move = (g: number, from: number, to: number) => {
    if (to < 0 || to >= groups[g].tiles.length || from === to) return;
    const next = groups.map((grp, gi) => {
      if (gi !== g) return grp;
      const tiles = [...grp.tiles];
      tiles.splice(to, 0, tiles.splice(from, 1)[0]);
      return { ...grp, tiles };
    });
    setGroups(next);
    save(next.flatMap((grp) => grp.tiles.map((t) => t.key)));
  };

  const reset = () => {
    // El orden original lo da el servidor; se recarga para no duplicar la lógica de NAV aquí.
    save([]).then(() => window.location.reload());
  };

  return (
    <>
      {view && (
        <div className={`mt-4 flex items-center gap-2 ${home ? "justify-center" : ""}`}>
          <button
            type="button"
            onClick={() => setEditing((e) => !e)}
            className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-bold transition ${
              editing ? "border-[#27B1B8] bg-[#27B1B8] text-white" : "border-[#CFE8EA] bg-white text-[#004B52] hover:bg-[#EAF7F8]"
            }`}
          >
            {editing ? <MdCheck size={16} /> : <MdTune size={16} />}
            {editing ? "Listo" : "Organizar"}
          </button>
          {editing && (
            <button
              type="button"
              onClick={reset}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#CFE8EA] bg-white px-3.5 py-1.5 text-xs font-bold text-[#004B52] hover:bg-[#EAF7F8]"
            >
              <MdRestartAlt size={16} /> Restablecer
            </button>
          )}
          {editing && <span className="text-xs text-[#004B52]/60">Arrastra o usa las flechas</span>}
          {error && <span role="alert" className="text-xs font-semibold text-red-600">No se pudo guardar el orden</span>}
        </div>
      )}

      {groups.map((g, gi) => (
        <section key={g.title ?? gi} aria-label={g.title ?? undefined}>
          {g.title && <h3 className="mt-8 text-xs font-extrabold uppercase tracking-[0.1em] text-[#004B52]/60">{g.title}</h3>}
          <div className={home ? "mt-6 flex flex-wrap justify-center gap-x-4 gap-y-7 sm:gap-x-10" : "mt-5 grid grid-cols-3 gap-x-2 gap-y-7 sm:grid-cols-4 lg:grid-cols-6"}>
            {g.tiles.map((t, i) => {
              const icon = (
                <span
                  className={`panel-tile panel-c${t.color} grid place-items-center transition-transform duration-200 ${
                    editing ? "" : "group-hover:-translate-y-1"
                  } group-focus-visible:ring-2 group-focus-visible:ring-[#27B1B8] group-focus-visible:ring-offset-2 ${
                    home
                      ? "h-[76px] w-[76px] rounded-[22px] [&>svg]:h-9 [&>svg]:w-9 sm:h-[84px] sm:w-[84px] sm:rounded-[24px] sm:[&>svg]:h-10 sm:[&>svg]:w-10"
                      : "h-[88px] w-[88px] rounded-[24px] [&>svg]:h-10 [&>svg]:w-10"
                  }`}
                >
                  {t.icon}
                </span>
              );
              const cls = `group flex flex-col items-center gap-2.5 text-center outline-none ${home ? "w-[100px] sm:w-[128px]" : ""}`;
              const text = (
                <>
                  <span className={`font-bold text-[#002A2E] ${home ? "text-[13px] sm:text-[14px]" : "text-[13px]"}`}>{t.label}</span>
                  {t.count != null && <span className="-mt-2 text-[11px] font-semibold text-[#004B52]/55">{t.count} módulos</span>}
                </>
              );

              if (!editing) {
                return (
                  <Link key={t.key} href={t.href} className={cls}>
                    {icon}
                    {text}
                  </Link>
                );
              }

              return (
                <div
                  key={t.key}
                  draggable
                  onDragStart={() => setDrag({ g: gi, i })}
                  onDragOver={(e) => drag?.g === gi && e.preventDefault()}
                  onDrop={() => drag && move(gi, drag.i, i)}
                  onDragEnd={() => setDrag(null)}
                  className={`${cls} cursor-grab active:cursor-grabbing ${drag?.g === gi && drag.i === i ? "opacity-40" : ""}`}
                >
                  <span className="relative">
                    {icon}
                    <MdDragIndicator className="absolute -right-1 -top-1 rounded-full bg-white text-[#004B52] shadow" size={20} aria-hidden />
                  </span>
                  {text}
                  <span className="-mt-1 flex gap-1">
                    <button
                      type="button"
                      onClick={() => move(gi, i, i - 1)}
                      disabled={i === 0}
                      aria-label={`Mover ${t.label} antes`}
                      className="grid h-7 w-7 place-items-center rounded-full border border-[#CFE8EA] bg-white text-[#004B52] hover:bg-[#EAF7F8] disabled:opacity-30"
                    >
                      <MdArrowBack size={15} />
                    </button>
                    <button
                      type="button"
                      onClick={() => move(gi, i, i + 1)}
                      disabled={i === g.tiles.length - 1}
                      aria-label={`Mover ${t.label} después`}
                      className="grid h-7 w-7 place-items-center rounded-full border border-[#CFE8EA] bg-white text-[#004B52] hover:bg-[#EAF7F8] disabled:opacity-30"
                    >
                      <MdArrowForward size={15} />
                    </button>
                  </span>
                </div>
              );
            })}
          </div>
        </section>
      ))}
    </>
  );
}
