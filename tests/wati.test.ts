import assert from "node:assert/strict";
import test from "node:test";

import { digitsTail, matchesAdvisorPhone, needsAdvisorReminder, replyRequestsAdvisor } from "../lib/wati-escalation";
import { classifyExitIntent } from "../lib/wati-followup";
import { institutionalQuoteReply, isInstitutionalQuoteRequest } from "../lib/wati-campaign";
import { isClaimMessage } from "../lib/wati-upselling";
import { buildOrderSummary, isOrderDispute, summaryAlreadyShown } from "../lib/wati-order-guard";

test("replyRequestsAdvisor detecta handoff explícito", () => {
  assert.equal(replyRequestsAdvisor("Listo, un asesor continuará por este mismo chat."), true);
  assert.equal(replyRequestsAdvisor("Te contactará un asesor muy pronto."), true);
  assert.equal(replyRequestsAdvisor("Un asesor revisará tu caso."), true);
});

test("replyRequestsAdvisor no dispara con menciones normales", () => {
  assert.equal(replyRequestsAdvisor("Un asesor confirmará el despacho."), false);
  assert.equal(replyRequestsAdvisor("El envío es gratis en Bogotá."), false);
  assert.equal(replyRequestsAdvisor("Gracias por tu compra."), false);
});

test("digitsTail toma los últimos dígitos sin importar el prefijo", () => {
  assert.equal(digitsTail("+57 310 575 0449"), "3105750449");
  assert.equal(digitsTail("573105750449"), "3105750449");
});

test("isInstitutionalQuoteRequest detecta el lead de campaña B2B", () => {
  assert.equal(isInstitutionalQuoteRequest("Quiero cotizar los dispensadores que fabrican e importan."), true);
  assert.equal(isInstitutionalQuoteRequest("precio de dispensadores al por mayor"), true);
  assert.equal(isInstitutionalQuoteRequest("Quiero información de dispensadores de papel"), false);
  assert.equal(isInstitutionalQuoteRequest("hola, precio del dispensador de jabón"), false);
  assert.equal(isInstitutionalQuoteRequest("Q precio tiene"), false);
  assert.equal(isInstitutionalQuoteRequest("Hola"), false);
});

test("institutionalQuoteReply saluda por nombre si lo hay", () => {
  assert.match(institutionalQuoteReply("Jorge"), /^¡Claro, Jorge! 😊/);
  assert.match(institutionalQuoteReply(null), /^¡Claro! 😊/);
});

test("matchesAdvisorPhone compara por cola de 10 dígitos", () => {
  const advisors = ["573105750449", "+57 311 208 8806", null];
  assert.equal(matchesAdvisorPhone("573105750449", advisors), true);
  assert.equal(matchesAdvisorPhone("+57 311 208 8806", advisors), true);
  assert.equal(matchesAdvisorPhone("573001112233", advisors), false);
  assert.equal(matchesAdvisorPhone("123", advisors), false);
});

test("isClaimMessage no confunde la pregunta por tiempo de entrega con un reclamo", () => {
  assert.equal(isClaimMessage("Cuánto se demoraría?"), false);
  assert.equal(isClaimMessage("cuanto se demora el envío a Medellín"), false);
  assert.equal(isClaimMessage("mi pedido está demorado"), true);
  assert.equal(isClaimMessage("el pedido se demoró y no me llegó"), true);
});

test("classifyExitIntent reconoce rechazos suaves tras un remarketing", () => {
  assert.equal(classifyExitIntent("No señora gracias", true), "DECLINED");
  assert.equal(classifyExitIntent("hola buen día muchas gracias.. solo preguntava", true), "DECLINED");
  assert.equal(classifyExitIntent("ya me lo regalaron", true), "DECLINED");
  assert.equal(classifyExitIntent("No señora gracias", false), null);
  assert.equal(classifyExitIntent("y q vale ese", true), null);
});

test("needsAdvisorReminder solo avisa tras 1 h sin asesor y en horario laboral", () => {
  const now = new Date("2026-10-06T15:00:00Z"); // martes 10:00 en Bogotá
  const ago = (min: number) => new Date(now.getTime() - min * 60000);
  assert.equal(needsAdvisorReminder({ role: "USER", createdAt: ago(90) }, now), true);
  assert.equal(needsAdvisorReminder({ role: "ASSISTANT", createdAt: ago(90) }, now), true);
  assert.equal(needsAdvisorReminder({ role: "AGENT", createdAt: ago(90) }, now), false);
  assert.equal(needsAdvisorReminder({ role: "USER", createdAt: ago(30) }, now), false);
  assert.equal(needsAdvisorReminder({ role: "USER", createdAt: ago(60 * 72) }, now), false);
  assert.equal(needsAdvisorReminder(undefined, now), false);
  const night = new Date("2026-10-06T07:00:00Z"); // 02:00 en Bogotá
  assert.equal(needsAdvisorReminder({ role: "USER", createdAt: new Date(night.getTime() - 90 * 60000) }, night), false);
  const sunday = new Date("2026-10-04T15:00:00Z");
  assert.equal(needsAdvisorReminder({ role: "USER", createdAt: new Date(sunday.getTime() - 90 * 60000) }, sunday), false);
});

test("resumen de pedido: se exige haberlo mostrado con producto y dirección", () => {
  const preview = { lines: [{ name: "Dispensador De Toalla Institucional", unitPrice: 56800, quantity: 2 }], subtotal: 113600, shippingCost: 12000 };
  const data = { customerName: "Lucia Moreno", addressLine1: "Calle 22 c sur 16 c 15 este", city: "Villavicencio" };
  const summary = buildOrderSummary(preview, data);
  assert.match(summary, /Total \$125\.600/);
  assert.equal(summaryAlreadyShown("", preview, data), false);
  assert.equal(summaryAlreadyShown(summary, preview, data), true);
  const otro = { ...preview, lines: [{ name: "Dispensador De Toallas Luxury", unitPrice: 109900, quantity: 2 }] };
  assert.equal(summaryAlreadyShown(summary, otro, data), false);
});

test("isOrderDispute solo con pedido o total cotizado", () => {
  assert.equal(isOrderDispute("Pero dice56. 800", true), true);
  assert.equal(isOrderDispute("Pero dice 56.800", true), true);
  assert.equal(isOrderDispute("Porque dices 231 mil", true), true);
  assert.equal(isOrderDispute("no es ese, quiero el otro", false), false);
});
