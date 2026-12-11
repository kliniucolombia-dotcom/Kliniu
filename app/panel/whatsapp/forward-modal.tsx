"use client";

import { useState } from "react";
import { createPortal } from "react-dom";

type Target = { id: string; phone: string; contactName: string | null };

/** Reenvía el texto de un mensaje a otra conversación. */
export function ForwardModal({ text, targets, onClose }: { text: string; targets: Target[]; onClose: () => void }) {
  const [search, setSearch] = useState("");
  const [target, setTarget] = useState<Target | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");

  const query = search.trim().toLowerCase();
  const matches = targets.filter((t) => `${t.contactName ?? ""} ${t.phone}`.toLowerCase().includes(query));

  const send = async () => {
    if (!target) return;
    setSending(true);
    setError("");
    try {
      const response = await fetch(`/api/panel/whatsapp/conversations/${target.id}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      });
      if (response.ok) return onClose();
      const data = await response.json().catch(() => ({}));
      setError(data.error ?? "WATI rechazó el mensaje. Puede que ese chat lleve más de 24 horas sin respuesta.");
    } catch {
      setError("No fue posible conectar con el servidor.");
    } finally {
      setSending(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/40 p-4">
      <div role="dialog" aria-modal="true" aria-label="Reenviar mensaje" className="flex max-h-[85vh] w-full max-w-md flex-col rounded-2xl bg-white p-5 shadow-xl">
        <p className="text-sm font-bold text-[#0F172A]">Reenviar mensaje</p>
        <p className="mt-2 line-clamp-3 whitespace-pre-wrap rounded-lg bg-[#F1F5F9] px-3 py-2 text-xs text-[#475569]">{text}</p>
        <input
          autoFocus
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Buscar contacto"
          aria-label="Buscar contacto"
          className="mt-3 rounded-lg border border-[#CBD5E1] px-3 py-2 text-sm outline-none focus:border-[#27B1B8]"
        />
        <ul className="mt-2 min-h-24 flex-1 overflow-y-auto">
          {matches.map((t) => (
            <li key={t.id}>
              <button
                type="button"
                aria-pressed={target?.id === t.id}
                onClick={() => setTarget(t)}
                className={`flex w-full justify-between gap-3 rounded-lg px-3 py-2 text-left text-xs hover:bg-[#F1F5F9] ${target?.id === t.id ? "bg-[#CCFBF1]" : ""}`}
              >
                <span className="truncate font-semibold text-[#0F172A]">{t.contactName ?? `+${t.phone}`}</span>
                <span className="shrink-0 text-[#64748B]">+{t.phone}</span>
              </button>
            </li>
          ))}
          {!matches.length ? <li className="px-3 py-3 text-xs text-[#64748B]">No hay contactos que coincidan.</li> : null}
        </ul>
        {error ? <p className="mt-2 text-xs text-[#B91C1C]">{error}</p> : null}
        <div className="mt-3 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-xl px-4 py-2.5 text-xs font-bold text-[#64748B]">
            Cancelar
          </button>
          <button type="button" onClick={send} disabled={!target || sending} className="rounded-xl bg-[#0E7C82] px-4 py-2.5 text-xs font-bold text-white disabled:opacity-50">
            {sending ? "Enviando…" : "Reenviar"}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
