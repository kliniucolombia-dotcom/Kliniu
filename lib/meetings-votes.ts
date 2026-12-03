/**
 * Decisiones y votaciones de reuniones (Fase 3.3). Puro: sin BD, lo usan la página, el API y el E2E.
 * Los votos los registra la secretaría; 1 persona = 1 voto.
 */

export const MAJORITY = {
  SIMPLE: "Mayoría simple (más a favor que en contra)",
  ABSOLUTA: "Mayoría absoluta (más de la mitad de los presentes)",
  DOS_TERCIOS: "Dos tercios de los presentes",
  UNANIMIDAD: "Unanimidad de los presentes",
} as const;
export type Majority = keyof typeof MAJORITY;

export const VOTE = { FAVOR: "A favor", CONTRA: "En contra", ABSTENCION: "Abstención", CONFLICTO: "Se aparta (conflicto)" } as const;
export type Vote = keyof typeof VOTE;

/** Cierre directo, sin votación. */
export const DIRECT_STATUS = { PENDIENTE: "Pendiente", APROBADA: "Aprobada", RECHAZADA: "Rechazada", APLAZADA: "Aplazada" } as const;
export type DirectStatus = keyof typeof DIRECT_STATUS;

export const RESULT = {
  PENDIENTE: "Pendiente", APROBADA: "Aprobada", RECHAZADA: "Rechazada", APLAZADA: "Aplazada",
  EN_VOTACION: "En votación", SIN_QUORUM: "Sin quórum", SIN_VOTANTES: "Sin votantes",
} as const;
export type Result = keyof typeof RESULT;

export type Decision = {
  id: string;
  topic: string;
  proposal: string;
  agendaId: string | null;
  voting: boolean;
  majority: Majority;
  quorumPct: number;
  status: DirectStatus;
  /** voterKey → voto */
  votes: Record<string, Vote>;
};

type Voter = { userId: string | null; name: string; role: string; attendance: string };

/**
 * Los participantes se recrean al guardar (cambian de id): el voto se ata a la cuenta,
 * o al nombre si es externo.
 */
export const voterKey = (p: Pick<Voter, "userId" | "name">) => p.userId ?? `ext:${p.name.trim().toLowerCase()}`;

/** Votan todos menos los invitados (externos sin voz de decisión). */
export const canVote = (p: Pick<Voter, "role">) => p.role !== "INVITADO";

export function tally(d: Pick<Decision, "votes" | "majority" | "quorumPct">, participants: Voter[]) {
  const voters = participants.filter(canVote);
  const vote = (p: Voter) => d.votes[voterKey(p)] as Vote | undefined;
  const eligible = voters.filter((p) => vote(p) !== "CONFLICTO");
  // Presente = marcado como asistente, o ya votó (si votó, estaba).
  const present = eligible.filter((p) => p.attendance === "ASISTIO" || vote(p));
  const count = (v: Vote) => present.filter((p) => vote(p) === v).length;
  const favor = count("FAVOR");
  const contra = count("CONTRA");
  const abstencion = count("ABSTENCION");
  const pending = present.length - favor - contra - abstencion;
  const E = eligible.length;
  const P = present.length;
  const quorumOk = E > 0 && P * 100 >= E * d.quorumPct;
  const approved =
    d.majority === "SIMPLE" ? favor > contra
    : d.majority === "ABSOLUTA" ? favor * 2 > P
    : d.majority === "DOS_TERCIOS" ? P > 0 && favor * 3 >= P * 2
    : P > 0 && favor === P;
  const result: Result = !E ? "SIN_VOTANTES" : !quorumOk ? "SIN_QUORUM" : pending ? "EN_VOTACION" : approved ? "APROBADA" : "RECHAZADA";
  return { eligible: E, present: P, favor, contra, abstencion, pending, conflicts: voters.length - E, quorumOk, result };
}

export const decisionResult = (d: Decision, participants: Voter[]): Result => (d.voting ? tally(d, participants).result : d.status);

/** Resultados que impiden dar la decisión por cerrada. */
export const OPEN_RESULTS: Result[] = ["PENDIENTE", "EN_VOTACION", "SIN_QUORUM", "SIN_VOTANTES"];

/* ---------- validación de lo que llega del cliente ---------- */

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const key = <T extends object>(rec: T, v: unknown, fallback: keyof T) => (typeof v === "string" && Object.hasOwn(rec, v) ? (v as keyof T) : fallback);

export function parseDecisions(raw: unknown): Decision[] {
  return (Array.isArray(raw) ? raw : []).filter(isObj).slice(0, 60).flatMap((d) => {
    const topic = str(d.topic, 300);
    if (!topic) return [];
    const votes: Record<string, Vote> = {};
    if (isObj(d.votes)) {
      for (const [k, v] of Object.entries(d.votes).slice(0, 200)) {
        if (k.length <= 200 && typeof v === "string" && Object.hasOwn(VOTE, v)) votes[k] = v as Vote;
      }
    }
    const q = Number(d.quorumPct);
    return [{
      id: str(d.id, 40) || Math.random().toString(36).slice(2, 10),
      topic,
      proposal: str(d.proposal, 3000),
      agendaId: str(d.agendaId, 40) || null,
      voting: d.voting === true,
      majority: key(MAJORITY, d.majority, "SIMPLE"),
      quorumPct: Number.isFinite(q) ? Math.min(100, Math.max(0, Math.round(q))) : 50,
      status: key(DIRECT_STATUS, d.status, "PENDIENTE"),
      votes,
    }];
  });
}
