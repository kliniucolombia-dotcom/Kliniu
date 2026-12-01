import { useSyncExternalStore } from "react";

export type PanelView = "dock" | "sidebar";
const KEY = "panel_view";
const listeners = new Set<() => void>();
const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => void listeners.delete(cb);
};
let memory: PanelView | null = null;
const read = (): PanelView => {
  if (memory) return memory;
  try {
    return localStorage.getItem(KEY) === "sidebar" ? "sidebar" : "dock";
  } catch {
    return "dock";
  }
};

// ponytail: la preferencia vive en el navegador (por equipo). Si debe seguir a la persona entre equipos,
// guardarla en AppConfig como tile_order:<userId>.
export function setPanelView(view: PanelView) {
  memory = view;
  try {
    localStorage.setItem(KEY, view);
  } catch {}
  listeners.forEach((cb) => cb());
}

export const usePanelView = () => useSyncExternalStore(subscribe, read, (): PanelView => "dock");
