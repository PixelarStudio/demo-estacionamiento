/** Patentes de Argentina: Mercosur (AB123CD / A123BCD) y formato anterior (ABC123). */

export const normalizarPatente = (s: unknown) => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');

const MERCOSUR = [/^[A-Z]{2}\d{3}[A-Z]{2}$/, /^[A-Z]\d{3}[A-Z]{3}$/];
const ANTERIOR = [/^[A-Z]{3}\d{3}$/, /^\d{3}[A-Z]{3}$/];

export const esMercosur = (p: string) => MERCOSUR.some((r) => r.test(p));
export const patenteValida = (p: string) => esMercosur(p) || ANTERIOR.some((r) => r.test(p));

/**
 * Ticket sin patente (no se pudo leer, o el auto no tiene): se identifica con "SP" + N° de ticket.
 * Nunca choca con una patente real (no tiene formato válido) y el lector de código de barras lo encuentra igual.
 */
export const codigoSinPatente = (ticketId: number) => `SP${ticketId}`;
export const esSinPatente = (p: string) => /^SP\d+$/.test(p);

/** Lo que mandó la cámara, sin normalizar del todo: conserva "?" donde no pudo leer un carácter. */
export const lecturaCruda = (s: unknown) => String(s ?? '').toUpperCase().replace(/[^A-Z0-9?]/g, '');

// Caracteres que una cámara confunde entre sí (O/0, B/8, I/1, S/5, Z/2, G/6, T/7)
const CONFUSIONES: Record<string, string> = { '0': 'O', Q: 'O', D: 'O', '8': 'B', '1': 'I', L: 'I', '5': 'S', '2': 'Z', '6': 'G', '7': 'T' };
const canon = (c: string) => CONFUSIONES[c] ?? c;

/**
 * ¿La lectura de la cámara puede ser esta patente? Mismo largo; cada carácter igual, confundible
 * o ilegible ("?"), y como mucho un carácter distinto de verdad (y nunca si ya hay dos ilegibles).
 */
export function pareceLaMisma(leida: string, real: string) {
  if (!leida || leida === real || leida.length !== real.length) return false;
  let distintos = 0;
  let ilegibles = 0;
  for (let i = 0; i < real.length; i++) {
    const a = leida[i];
    const b = real[i];
    if (a === b || canon(a) === canon(b)) continue;
    if (a === '?') ilegibles++;
    else distintos++;
  }
  return distintos + ilegibles <= 2 && distintos <= 1;
}

/** Con espacios para leer mejor: AB 123 CD · A123 BCD · ABC 123 */
export function formatearPatente(p: string) {
  if (/^[A-Z]{2}\d{3}[A-Z]{2}$/.test(p)) return `${p.slice(0, 2)} ${p.slice(2, 5)} ${p.slice(5)}`;
  if (/^[A-Z]\d{3}[A-Z]{3}$/.test(p)) return `${p.slice(0, 4)} ${p.slice(4)}`;
  if (/^[A-Z]{3}\d{3}$/.test(p)) return `${p.slice(0, 3)} ${p.slice(3)}`;
  return p;
}

/** Combinaciones que no deben aparecer en patentes generadas para la demo. */
const EVITAR = ['OGT', 'CUL', 'PTO', 'PUT', 'PJA', 'PIJ', 'CLO', 'VRG', 'MRD', 'CGD', 'CAC', 'FOC', 'ORT', 'TTA', 'CHT', 'KKA', 'PIS', 'SEX', 'GIL', 'BOL'];

export function patenteAlAzar(rnd: () => number = Math.random) {
  const L = () => String.fromCharCode(65 + Math.floor(rnd() * 26));
  const D = () => Math.floor(rnd() * 10);
  for (;;) {
    const p = rnd() < 0.7 ? `A${L()}${D()}${D()}${D()}${L()}${L()}` : `${L()}${L()}${L()}${D()}${D()}${D()}`;
    const letras = p.replace(/\d/g, '');
    if (!EVITAR.some((x) => letras.includes(x))) return p;
  }
}
