"use client";

import { useEffect, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { MdAdd, MdClose, MdDeleteOutline } from "react-icons/md";

type QuickReply = { shortcut: string; text: string };

const URL_API = "/api/panel/whatsapp/quick-replies";

/** Atajos tipo WhatsApp Business: escribir "/" en el chat muestra la lista. */
export function useQuickReplies(draft: string, setDraft: (value: string) => void) {
  const [replies, setReplies] = useState<QuickReply[]>([]);
  const [forced, setForced] = useState(false); // abierto con el botón
  const [dismissed, setDismissed] = useState(""); // borrador cerrado con Escape
  const [index, setIndex] = useState(0);
  const [editing, setEditing] = useState<QuickReply[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch(URL_API)
      .then((r) => (r.ok ? r.json() : []))
      .then(setReplies)
      .catch(() => {});
  }, []);

  // El Escape solo vale para ese borrador: al cambiarlo, "/" vuelve a abrir la lista.
  if (dismissed && draft !== dismissed) setDismissed("");
  const typed = /^\/\S*$/.test(draft) && draft !== dismissed;
  const query = typed ? draft.slice(1).toLowerCase() : "";
  const matches = replies.filter((r) => r.shortcut.startsWith(query));
  const open = forced || typed;
  const active = Math.min(index, Math.max(0, matches.length - 1));

  const close = () => {
    setForced(false);
    setDismissed(draft);
    setIndex(0);
  };

  const pick = (reply: QuickReply) => {
    setDraft(typed || !draft ? reply.text : `${draft} ${reply.text}`);
    setForced(false);
    setIndex(0);
  };

  /** Devuelve true si la tecla la consumió el menú (el chat no debe enviar). */
  const onKeyDown = (event: KeyboardEvent) => {
    if (!open) return false;
    if (event.key === "Escape") close();
    else if (!matches.length) return false;
    else if (event.key === "ArrowDown") setIndex((active + 1) % matches.length);
    else if (event.key === "ArrowUp") setIndex((active - 1 + matches.length) % matches.length);
    else if ((event.key === "Enter" && !event.shiftKey) || event.key === "Tab") pick(matches[active]);
    else return false;
    event.preventDefault();
    return true;
  };

  const save = async () => {
    if (!editing) return;
    setSaving(true);
    setError("");
    try {
      const response = await fetch(URL_API, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(editing),
      });
      const data = await response.json();
      if (!response.ok) return setError(data.error ?? "No fue posible guardar.");
      setReplies(data);
      setEditing(null);
    } catch {
      setError("No fue posible conectar con el servidor.");
    } finally {
      setSaving(false);
    }
  };

  const update = (i: number, patch: Partial<QuickReply>) =>
    setEditing((list) => list!.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  const menu = (
    <>
      {open ? (
        <div className="mx-auto mb-2 max-w-3xl overflow-hidden rounded-xl border border-[#DCE5EA] bg-white shadow-lg">
          <div className="flex items-center justify-between border-b border-[#DCE5EA] px-3 py-2 text-xs">
            <span className="font-bold text-[#0F172A]">Atajos</span>
            <span className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setError("");
                  setEditing(replies.length ? replies : [{ shortcut: "", text: "" }]);
                  close();
                }}
                className="font-bold text-[#0E7C82] hover:underline"
              >
                Administrar
              </button>
              <button type="button" onClick={close} aria-label="Cerrar atajos" className="text-[#64748B]">
                <MdClose size={16} />
              </button>
            </span>
          </div>
          <ul className="max-h-56 overflow-y-auto">
            {matches.map((reply, i) => (
              <li key={`${reply.shortcut}-${i}`}>
                <button
                  type="button"
                  onClick={() => pick(reply)}
                  className={`flex w-full items-baseline gap-3 px-3 py-2 text-left text-xs hover:bg-[#F1F5F9] ${i === active ? "bg-[#F1F5F9]" : ""}`}
                >
                  <span className="shrink-0 font-bold text-[#0E7C82]">/{reply.shortcut}</span>
                  <span className="truncate text-[#475569]">{reply.text}</span>
                </button>
              </li>
            ))}
          </ul>
          {!matches.length ? (
            <p className="px-3 py-3 text-xs text-[#64748B]">
              {replies.length ? "Ningún atajo coincide." : "Aún no hay atajos. Créalos en Administrar."}
            </p>
          ) : null}
        </div>
      ) : null}
      {editing
        ? createPortal(
            <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/40 p-4">
              <div role="dialog" aria-modal="true" aria-label="Administrar atajos" className="flex max-h-[85vh] w-full max-w-lg flex-col rounded-2xl bg-white p-5 shadow-xl">
                <p className="text-sm font-bold text-[#0F172A]">Atajos del chat</p>
                <p className="mt-1 text-xs text-[#64748B]">Compartidos por el equipo. En el chat, escribe / y la palabra.</p>
                <div className="mt-4 flex-1 space-y-3 overflow-y-auto">
                  {editing.map((reply, i) => (
                    <div key={i} className="rounded-xl border border-[#DCE5EA] p-3">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-bold text-[#0E7C82]">/</span>
                        <input
                          value={reply.shortcut}
                          onChange={(e) => update(i, { shortcut: e.target.value.replace(/[\s/]/g, "") })}
                          maxLength={30}
                          placeholder="saludo"
                          aria-label="Palabra del atajo"
                          className="min-w-0 flex-1 rounded-lg border border-[#CBD5E1] px-2 py-1.5 text-sm outline-none focus:border-[#27B1B8]"
                        />
                        <button type="button" onClick={() => setEditing(editing.filter((_, j) => j !== i))} aria-label="Eliminar atajo" className="text-[#64748B] hover:text-[#B91C1C]">
                          <MdDeleteOutline size={18} />
                        </button>
                      </div>
                      <textarea
                        value={reply.text}
                        onChange={(e) => update(i, { text: e.target.value })}
                        maxLength={4096}
                        rows={3}
                        placeholder="Mensaje que se va a escribir"
                        aria-label="Mensaje del atajo"
                        className="mt-2 w-full resize-y rounded-lg border border-[#CBD5E1] p-2 text-sm outline-none focus:border-[#27B1B8]"
                      />
                    </div>
                  ))}
                  <button type="button" onClick={() => setEditing([...editing, { shortcut: "", text: "" }])} className="flex items-center gap-1 text-xs font-bold text-[#0E7C82]">
                    <MdAdd size={16} /> Agregar atajo
                  </button>
                </div>
                {error ? <p className="mt-3 text-xs text-[#B91C1C]">{error}</p> : null}
                <div className="mt-4 flex justify-end gap-2">
                  <button type="button" onClick={() => setEditing(null)} className="rounded-xl px-4 py-2.5 text-xs font-bold text-[#64748B]">
                    Cancelar
                  </button>
                  <button type="button" onClick={save} disabled={saving} className="rounded-xl bg-[#0E7C82] px-4 py-2.5 text-xs font-bold text-white disabled:opacity-50">
                    {saving ? "Guardando…" : "Guardar"}
                  </button>
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );

  return { menu, onKeyDown, toggle: () => (open ? close() : setForced(true)) };
}
