/** Verificación de citas de la IA de Reuniones. Sin dependencias: lo importan el servidor y las pruebas. */

export const CERTAINTY = ["confirmado", "propuesta", "pendiente de validación"] as const;
export const SUGGESTION_KINDS = ["task", "commitment", "decision", "conclusion"] as const;

export type RawItem = { text: string; owner: string; due: string; certainty: string; evidence: string };
export type Suggestion = {
  id: string;
  kind: (typeof SUGGESTION_KINDS)[number];
  text: string;
  owner: string;
  due: string;
  certainty: (typeof CERTAINTY)[number];
  evidence: string;
  /** La cita aparece en la transcripción. */
  verified: boolean;
  state: "pending" | "accepted" | "dismissed";
};

/** minúsculas, sin tildes, sin puntuación y con espacios colapsados: "¿Lo envías, María?" → "lo envias maria". */
export function normalize(s: string) {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** Una cita vale si (normalizada) aparece tal cual en la transcripción y tiene al menos 3 palabras. */
export function evidenceInTranscript(evidence: string, transcript: string) {
  const e = normalize(evidence);
  return e.split(" ").length >= 3 && normalize(transcript).includes(e);
}

const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T12:00:00Z`));

/** Convierte la salida cruda en sugerencias: si la cita no se encuentra, baja a "pendiente de validación". */
export function toSuggestions(kind: Suggestion["kind"], items: RawItem[], transcript: string, makeId: () => string): Suggestion[] {
  return items
    .filter((it) => typeof it?.text === "string" && it.text.trim())
    .slice(0, 40)
    .map((it) => {
      const evidence = String(it.evidence ?? "").trim().slice(0, 400);
      const verified = evidenceInTranscript(evidence, transcript);
      const certainty = (CERTAINTY as readonly string[]).includes(it.certainty) ? (it.certainty as Suggestion["certainty"]) : "pendiente de validación";
      return {
        id: makeId(),
        kind,
        text: it.text.trim().slice(0, 500),
        owner: String(it.owner ?? "").trim().slice(0, 120),
        due: isDate(String(it.due ?? "")) ? String(it.due) : "",
        certainty: verified ? certainty : "pendiente de validación",
        evidence,
        verified,
        state: "pending",
      };
    });
}

/** La IA a veces repite lo mismo como tarea y compromiso: si la cita (normalizada) ya salió, se descarta el repetido. */
export function dedupeByEvidence(items: Suggestion[]) {
  const seen = new Set<string>();
  return items.filter((it) => {
    const key = normalize(it.evidence);
    if (!key) return true;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
