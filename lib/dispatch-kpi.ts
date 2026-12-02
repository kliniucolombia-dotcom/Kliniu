import { prisma } from "@/lib/prisma";
import { isRecord } from "@/lib/operations-validation";

/** Firman solo Esteban Arcila (jefe de bodega) y Cristian Beltrán (jefe de operaciones). */
const SIGNERS = ["esteban.arcila@kliniu.com", "jefeoperaciones@kliniu.com"];
export const canSignDispatch = (user: { email: string }) => SIGNERS.includes(user.email);

const db = () => {
  if (!prisma) throw new Error("DATABASE_NOT_CONFIGURED");
  return prisma;
};

const count = (v: unknown) => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0 || n > 100000) throw new Error("INVALID");
  return n;
};
const text = (v: unknown) => (typeof v === "string" ? v.trim().slice(0, 500) : "");

export function parseDispatchInput(raw: unknown) {
  if (!isRecord(raw) || typeof raw.day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(raw.day)) throw new Error("INVALID");
  const pendingPrevious = count(raw.pendingPrevious);
  if (pendingPrevious === null) throw new Error("INVALID");
  const lines = (Array.isArray(raw.lines) ? raw.lines.slice(0, 50) : [])
    .filter(isRecord)
    .map((l) => ({ errors: count(l.errors), cause: text(l.cause), notes: text(l.notes) }))
    .filter((l) => l.errors !== null || l.cause || l.notes);
  return { day: raw.day, pendingPrevious, received: count(raw.received), dispatched: count(raw.dispatched), lines };
}

export const listDispatchKpis = () => db().dispatchKpi.findMany({ orderBy: { day: "desc" }, take: 500 });
export const getDispatchKpi = (id: string) => db().dispatchKpi.findUnique({ where: { id } });
export const createDispatchKpi = (data: ReturnType<typeof parseDispatchInput>, createdByName: string) =>
  db().dispatchKpi.create({ data: { ...data, createdByName } });
/** Editar siempre quita la firma. */
export const updateDispatchKpi = (id: string, data: ReturnType<typeof parseDispatchInput>) =>
  db().dispatchKpi.update({ where: { id }, data: { ...data, signatureData: null, signedByName: null, signedAt: null } });
export const deleteDispatchKpi = (id: string) => db().dispatchKpi.delete({ where: { id, signedAt: null } });

/** Firma solo la versión que el revisor vio (updatedAt). */
export function signDispatchKpi(id: string, signedByName: string, signatureData: unknown, seenUpdatedAt: unknown) {
  const seen = new Date(String(seenUpdatedAt));
  if (Number.isNaN(seen.getTime()) || typeof signatureData !== "string" || !signatureData.startsWith("data:image/png;base64,") || signatureData.length > 300_000) {
    throw new Error("INVALID");
  }
  return db().dispatchKpi.update({ where: { id, signedAt: null, updatedAt: seen }, data: { signatureData, signedByName, signedAt: new Date() } });
}
