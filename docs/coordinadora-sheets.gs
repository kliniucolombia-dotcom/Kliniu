// Seguimiento de guías Coordinadora. Pegar en la hoja: Extensiones → Apps Script.
// Publicar: Implementar → Nueva implementación → Aplicación web
//   Ejecutar como: Yo · Quién tiene acceso: Cualquier usuario
// La URL que termina en /exec va en la variable COORDINADORA_SHEETS_URL. No compartirla.

// Además llena la columna ESTADO ENVIO de los archivos del mes: pegar sus enlaces
// en la columna A de la pestaña "Archivos" (uno por fila). El archivo debe ser
// una hoja de Google, no un Excel.

const HOJA = "Guías";
const EN_RUTA = ["En terminal de origen", "En transporte", "En terminal de destino", "En reparto", "En punto Droop"];
const TITULOS = ["Guía", "Pedido", "Estado", "Novedad", "Última actualización"];

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000); // Coordinadora puede mandar varios avisos a la vez
  try {
    const d = JSON.parse(e.postData.contents);
    const libro = SpreadsheetApp.getActiveSpreadsheet();
    let hoja = libro.getSheetByName(HOJA);
    if (!hoja) {
      hoja = libro.insertSheet(HOJA);
      hoja.appendRow(TITULOS);
      hoja.setFrozenRows(1);
    }

    const filas = hoja.getDataRange().getValues();
    let i = filas.findIndex((f, n) => n > 0 && String(f[0]) === d.guia);
    const anterior = i > 0 ? filas[i] : [];
    if (i < 0) i = filas.length;

    // El apóstrofo guarda todo como texto (la guía no pierde dígitos y nada se vuelve fórmula).
    const texto = (v) => (v ? "'" + v : "");
    hoja.getRange(i + 1, 1, 1, TITULOS.length).setValues([[
      texto(d.guia),
      texto(d.pedido || anterior[1]),
      texto(d.estado),
      texto(d.novedad || anterior[3]), // la última novedad se conserva
      texto(d.fecha),
    ]]);
  } finally {
    lock.releaseLock();
  }
  // Fuera del bloqueo: solo cambia celdas sueltas y es la parte lenta.
  const d = JSON.parse(e.postData.contents);
  actualizarArchivos(SpreadsheetApp.getActiveSpreadsheet(), d);
  return ContentService.createTextOutput("ok");
}

function estadoEnvio(d) {
  if (d.estado === "Entregada") return "ENTREGADO";
  if (d.estado === "Devolución") return "DEVOLUCIÓN";
  if (d.estado === "Cambio de destino") return "CAMBIO DE DESTINO";
  if (d.estado === "Cerrada por incidencia") return "REVISAR"; // cerrada sin guía auxiliar
  if (d.novedad) return "NOVEDAD";
  return EN_RUTA.indexOf(d.estado) >= 0 ? "EN RUTA" : "";
}

// Busca la guía en la columna B de cada pestaña y escribe el estado en la columna C.
function actualizarArchivos(libro, d) {
  const estado = estadoEnvio(d);
  const config = libro.getSheetByName("Archivos");
  if (!estado || !config) return;

  config.getDataRange().getValues()
    .map((f) => String(f[0]).trim())
    .filter((v) => v.indexOf("https://") === 0)
    .forEach((url) => {
      try {
        SpreadsheetApp.openByUrl(url)
          .createTextFinder(d.guia).matchEntireCell(true).findAll()
          .forEach((celda) => marcar(celda, estado));
      } catch (error) {
        console.error(url, error); // un archivo malo no frena los demás
      }
    });
}

function marcar(celda, estado) {
  if (celda.getColumn() !== 2) return; // la guía va en la columna B
  const hoja = celda.getSheet();
  // Solo pestañas con los títulos GUIA (B) y ESTADO ENVIO (C) arriba.
  const titulos = hoja.getRange(1, 2, 3, 2).getValues();
  const esDeEnvios =
    titulos.some((f) => /^GU[IÍ]A$/i.test(String(f[0]).trim())) &&
    titulos.some((f) => /ESTADO/i.test(String(f[1])));
  if (!esDeEnvios) return;

  const destino = hoja.getRange(celda.getRow(), 3);
  if (destino.getFormula()) return; // no pisar fórmulas
  const actual = String(destino.getValue()).trim().toUpperCase();
  const final = ["ENTREGADO", "DEVOLUCIÓN", "CAMBIO DE DESTINO"].indexOf(actual) >= 0;
  if (final && estado === "EN RUTA") return; // aviso atrasado
  destino.setValue(estado);
}
