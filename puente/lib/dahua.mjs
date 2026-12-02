// Interpreta el texto de los eventos de las cámaras Dahua ITC (lectura de patentes).
// Formato: una línea `clave=valor` por campo, p. ej.
//   Events[0].EventBaseInfo.Code=TrafficJunction
//   Events[0].TrafficCar.PlateNumber=AB123CD
// El nombre del campo de la patente varía según modelo y firmware, por eso se prueban varios.

/** Eventos de Dahua que traen una lectura de patente */
export const CODIGOS_PATENTE = new Set(['TrafficJunction', 'TrafficParking', 'TrafficParkingSpaceParking', 'ANPR', 'TrafficManualSnap']);

const CAMPOS_PATENTE = ['TrafficCar.PlateNumber', 'Object.Text', 'PlateNumber', 'Vehicle.PlateNumber', 'TrafficCar.Plate'];
const CAMPOS_CONFIANZA = ['Object.Confidence', 'TrafficCar.PlateConfidence', 'TrafficCar.Confidence'];
// Lo que algunas cámaras mandan cuando "ven" un auto pero no pueden leer la chapa
const SIN_LECTURA = /^(|unknown|none|null|nonplate|no ?plate|unlicensed|-+|\?+|无牌)$/i;

export function esHeartbeat(texto) {
  return /^\s*heartbeat\s*$/i.test(texto);
}

/** Convierte el texto de un evento en una lista de lecturas (normalmente una). */
export function leerEventos(texto) {
  const porIndice = new Map();
  for (const linea of texto.split(/\r?\n/)) {
    const m = /^Events\[(\d+)\]\.(.+?)=(.*)$/.exec(linea.trim());
    if (!m) continue;
    const i = Number(m[1]);
    if (!porIndice.has(i)) porIndice.set(i, {});
    porIndice.get(i)[m[2]] = m[3].trim();
  }
  // Algunas versiones mandan el evento sin el prefijo Events[n]
  if (porIndice.size === 0 && /(^|\n)Code=/.test(texto)) {
    const plano = {};
    for (const linea of texto.split(/\r?\n/)) {
      const i = linea.indexOf('=');
      if (i > 0) plano[linea.slice(0, i).trim()] = linea.slice(i + 1).trim();
    }
    porIndice.set(0, plano);
  }

  const lecturas = [];
  for (const campos of porIndice.values()) {
    const codigo = campos['EventBaseInfo.Code'] ?? campos.Code ?? '';
    if (!CODIGOS_PATENTE.has(codigo)) continue;
    const accion = campos['EventBaseInfo.Action'] ?? campos.Action ?? 'Pulse';
    if (accion === 'Stop') continue; // los eventos con inicio/fin se toman una sola vez
    const crudo = CAMPOS_PATENTE.map((c) => campos[c]).find((v) => v !== undefined) ?? '';
    const patente = SIN_LECTURA.test(crudo.trim()) ? '' : crudo.trim();
    const conf = CAMPOS_CONFIANZA.map((c) => Number(campos[c])).find((n) => Number.isFinite(n) && n > 0);
    lecturas.push({
      codigo,
      patente,
      // La confianza viene como 0-100 en la mayoría de los firmwares
      confianza: conf === undefined ? undefined : Math.min(1, conf > 1 ? conf / 100 : conf),
      idCamara: campos.EventID ?? campos['EventBaseInfo.EventID'] ?? campos.GroupID ?? campos['TrafficCar.GroupID'] ?? null,
    });
  }
  return lecturas;
}
