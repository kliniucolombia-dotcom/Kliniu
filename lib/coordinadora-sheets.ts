// Copia cada aviso de Coordinadora a una hoja de Google (script: docs/coordinadora-sheets.gs).
// Sin COORDINADORA_SHEETS_URL no hace nada.
// ponytail: sin reintentos; si Google falla, la fila se corrige con el siguiente aviso de esa guía.
export async function sendToSheet(row: { guia: string; pedido: string; estado: string; novedad: string; fecha: string }) {
  const url = process.env.COORDINADORA_SHEETS_URL;
  if (!url) return;
  const response = await fetch(url, { method: "POST", body: JSON.stringify(row), signal: AbortSignal.timeout(60_000) });
  // Apps Script responde 200 incluso cuando falla: solo "ok" confirma que escribió.
  const text = await response.text();
  if (text !== "ok") throw new Error(`Google Sheets respondió ${response.status}`);
}
