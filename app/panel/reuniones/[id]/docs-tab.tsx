"use client";
import { useState } from "react";
import { MdDelete, MdInsertDriveFile, MdLock, MdUploadFile } from "react-icons/md";
import { btnPrimary, fmtDate } from "../../_components/ops-ui";

export type MeetingDoc = { id: string; name: string; mimeType: string; size: number; createdAt: string; uploadedBy: { fullName: string } };

export const AUDIO_ACCEPT = ".mp3,.m4a,.aac,.ogg,.wav,.webm,.mp4,audio/*";
const ACCEPT = `.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.csv,.txt,.jpg,.jpeg,.png,.webp,${AUDIO_ACCEPT}`;
const MB = 1024 * 1024;
export const isAudioFile = (type: string) => type.startsWith("audio/") || type.startsWith("video/");
const kb = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

async function json(url: string, body: unknown) {
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? "Error");
  return j;
}

/** Sube directo a Storage (URL firmada) y luego el servidor verifica y registra. Grabaciones hasta 50 MB. */
export async function uploadMeetingFile(meetingId: string, f: File): Promise<{ meeting: unknown; docId: string }> {
  const max = isAudioFile(f.type) ? 50 * MB : 25 * MB;
  if (f.size > max) throw new Error(`«${f.name}» supera ${max / MB} MB${isAudioFile(f.type) ? ". Expórtala en menor calidad (mono, 64 kbps)" : ""}`);
  const url = `/api/panel/reuniones/${meetingId}/documentos`;
  const { path, signedUrl } = await json(url, { action: "start", mimeType: f.type, size: f.size });
  const put = await fetch(signedUrl, { method: "PUT", headers: { "Content-Type": f.type, "x-upsert": "false" }, body: f });
  if (!put.ok) throw new Error(`No se pudo subir «${f.name}»`);
  return json(url, { action: "confirm", path, name: f.name });
}

export function DocsTab({ meetingId, docs, ro, busy, onChange, onError, onDelete }: {
  meetingId: string; docs: MeetingDoc[]; ro: boolean; busy: boolean;
  onChange: (meeting: unknown) => void; onError: (msg: string) => void; onDelete: (d: MeetingDoc) => void;
}) {
  const [progress, setProgress] = useState<string | null>(null);

  async function upload(files: FileList | null) {
    if (!files?.length) return;
    for (const [i, f] of [...files].entries()) {
      setProgress(`Subiendo ${i + 1} de ${files.length}: ${f.name}`);
      try {
        onChange((await uploadMeetingFile(meetingId, f)).meeting);
      } catch (e) {
        onError(e instanceof Error ? e.message : "Error al subir");
      }
    }
    setProgress(null);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="inline-flex items-center gap-1.5 text-sm text-[#64748B]"><MdLock size={15} />Privados: solo quien puede ver la reunión los abre, con un enlace que vence en 5 minutos.</p>
        {!ro && (
          <label className={`${btnPrimary} cursor-pointer ${progress || busy ? "pointer-events-none opacity-50" : ""}`}>
            <MdUploadFile size={16} />Subir documentos
            <input type="file" multiple accept={ACCEPT} className="sr-only" aria-label="Subir documentos" disabled={!!progress || busy}
              onChange={(e) => { void upload(e.target.files); e.target.value = ""; }} />
          </label>
        )}
      </div>
      {progress && <p role="status" className="text-sm font-bold text-[#0C535B]">{progress}…</p>}
      {docs.length === 0 ? <p className="py-6 text-center text-sm text-[#94A3B8]">Sin documentos.</p> : (
        <div className="space-y-2">
          {docs.map((d) => (
            <div key={d.id} className="flex items-center gap-3 rounded-xl border border-[#E2E8F0] p-3">
              <MdInsertDriveFile size={22} className="shrink-0 text-[#27B1B8]" />
              <div className="min-w-0 flex-1">
                <a href={`/api/panel/reuniones/${meetingId}/documentos/${d.id}`} target="_blank" rel="noopener" className="block truncate text-sm font-bold text-[#1A1A1A] hover:text-[#0C535B] hover:underline">{d.name}</a>
                <p className="text-xs text-[#94A3B8]">{kb(d.size)} · {d.uploadedBy.fullName} · {fmtDate(d.createdAt)}</p>
              </div>
              {!ro && <button className="rounded-lg p-1.5 text-[#94A3B8] hover:bg-[#FEE2E2] hover:text-[#B91C1C]" onClick={() => onDelete(d)} disabled={busy} aria-label={`Eliminar ${d.name}`}><MdDelete size={16} /></button>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
