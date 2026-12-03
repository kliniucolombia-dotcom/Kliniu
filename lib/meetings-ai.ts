import OpenAI from "openai";
import { dedupeByEvidence, toSuggestions, CERTAINTY, type RawItem, type Suggestion } from "@/lib/meetings-ai-verify";

/**
 * Resumen ejecutivo y extracción estructurada de una transcripción (idea de meet'r AI).
 * La IA no decide: propone con grado de certeza y cita; el servidor verifica cada cita.
 */

export type AiSuggestions = {
  generatedAt: string;
  model: string;
  summary: string;
  topics: string[];
  risks: string[];
  openQuestions: string[];
  items: Suggestion[];
};

const ITEM = {
  type: "object",
  additionalProperties: false,
  properties: {
    text: { type: "string", description: "Redacción clara y breve, en español." },
    owner: { type: "string", description: "Responsable SOLO si se nombra explícitamente. Si no, cadena vacía." },
    due: { type: "string", description: "Fecha límite AAAA-MM-DD SOLO si se dice explícitamente. Si no, cadena vacía." },
    certainty: { type: "string", enum: [...CERTAINTY] },
    evidence: { type: "string", description: "Cita textual corta (máx. 30 palabras) copiada literalmente de la transcripción." },
  },
  required: ["text", "owner", "due", "certainty", "evidence"],
} as const;

const strings = { type: "array", items: { type: "string" } } as const;
const SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    executive_summary: { type: "string", description: "Resumen ejecutivo de 4 a 8 frases, orientado a gerencia, en español." },
    topics: strings,
    decisions: { type: "array", items: ITEM },
    tasks: { type: "array", items: ITEM, description: "Acciones operativas a ejecutar." },
    commitments: { type: "array", items: ITEM, description: "Lo que una persona o área se comprometió a cumplir." },
    conclusions: { type: "array", items: ITEM },
    risks: strings,
    open_questions: strings,
  },
  required: ["executive_summary", "topics", "decisions", "tasks", "commitments", "conclusions", "risks", "open_questions"],
};

const SYSTEM = `Eres el asistente de actas de Kliniu (fabricante colombiano de dispensadores y productos de aseo). Analizas transcripciones de reuniones internas y respondes SIEMPRE en español.
Reglas que no puedes romper:
1. Nunca inventes decisiones, responsables, fechas ni votaciones. Si algo no se dijo, deja el campo vacío.
2. certainty = "confirmado" solo si quedó explícitamente acordado; "propuesta" si alguien lo propuso sin acuerdo explícito; "pendiente de validación" si es ambiguo.
3. evidence es una cita textual copiada de la transcripción, sin parafrasear ni corregir.
4. Las fechas relativas ("el viernes") conviértelas a AAAA-MM-DD solo si la fecha de la reunión permite calcularlas sin duda; si no, deja due vacío.
5. No repitas el mismo elemento en varias listas. Una decisión no es una tarea.
6. Identifica a las personas por el nombre que aparece en la transcripción o en la lista de participantes; nunca atribuyas algo sin evidencia.`;

export const MEETINGS_AI_MODEL = process.env.OPENAI_MEETINGS_MODEL ?? "gpt-4.1";
export const TRANSCRIPT_MAX = 200_000;
export const TRANSCRIPT_MIN = 200;

const list = (v: unknown, max: number) =>
  (Array.isArray(v) ? v : []).filter((x): x is string => typeof x === "string" && !!x.trim()).slice(0, max).map((x) => x.trim().slice(0, 300));

export async function summarizeTranscript(input: {
  transcript: string;
  title: string;
  date: string;
  participants: string[];
}): Promise<AiSuggestions> {
  if (!process.env.OPENAI_API_KEY) throw new Error("AI_NOT_CONFIGURED");
  const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY, timeout: 90_000 });
  const res = await openai.chat.completions.create({
    model: MEETINGS_AI_MODEL,
    temperature: 0.1,
    response_format: { type: "json_schema", json_schema: { name: "acta", strict: true, schema: SCHEMA } },
    messages: [
      { role: "system", content: SYSTEM },
      {
        role: "user",
        content: `Reunión: ${input.title}\nFecha de la reunión: ${input.date}\nParticipantes: ${input.participants.join(", ") || "(sin lista)"}\n\nTranscripción:\n"""\n${input.transcript}\n"""`,
      },
    ],
  });
  const raw = res.choices[0]?.message?.content;
  if (!raw) throw new Error("AI_EMPTY");
  const out = JSON.parse(raw) as Record<string, unknown>;
  const id = () => crypto.randomUUID().slice(0, 8);
  const items = (k: string) => (Array.isArray(out[k]) ? (out[k] as RawItem[]) : []);
  return {
    generatedAt: new Date().toISOString(),
    model: MEETINGS_AI_MODEL,
    summary: typeof out.executive_summary === "string" ? out.executive_summary.trim().slice(0, 4000) : "",
    topics: list(out.topics, 30),
    risks: list(out.risks, 30),
    openQuestions: list(out.open_questions, 30),
    items: dedupeByEvidence([
      ...toSuggestions("task", items("tasks"), input.transcript, id),
      ...toSuggestions("commitment", items("commitments"), input.transcript, id),
      ...toSuggestions("decision", items("decisions"), input.transcript, id),
      ...toSuggestions("conclusion", items("conclusions"), input.transcript, id),
    ]),
  };
}
