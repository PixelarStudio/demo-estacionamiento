/**
 * Formatos de fecha, hora y dinero. Todo en hora de Argentina, sin importar
 * dónde corra el servidor (Vercel corre en UTC).
 */
export const ZONA = 'America/Argentina/Buenos_Aires';

const pesos = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 });
export const fmtPesos = (n: number) => '$' + pesos.format(Math.round(n));

const fHM = new Intl.DateTimeFormat('es-AR', { timeZone: ZONA, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const fHMS = new Intl.DateTimeFormat('es-AR', { timeZone: ZONA, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
const fFecha = new Intl.DateTimeFormat('es-AR', { timeZone: ZONA, day: '2-digit', month: '2-digit', year: 'numeric' });
const fLarga = new Intl.DateTimeFormat('es-AR', { timeZone: ZONA, weekday: 'long', day: 'numeric', month: 'long' });
const fPartes = new Intl.DateTimeFormat('en-US', { timeZone: ZONA, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });

export const hhmm = (ms: number) => fHM.format(ms);
export const hhmmss = (ms: number) => fHMS.format(ms);
export const fecha = (ms: number) => fFecha.format(ms);
export const fechaLarga = (ms: number) => fLarga.format(ms);

const pad = (n: number) => String(n).padStart(2, '0');
export const dur = (min: number) => (min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${pad(min % 60)} min`);
export const durCorta = (min: number) => `${Math.floor(min / 60)}:${pad(min % 60)}`;

/** Partes de calendario en la zona del negocio. */
function partes(ms: number) {
  const p = Object.fromEntries(fPartes.formatToParts(ms).map((x) => [x.type, x.value]));
  return { y: +p.year, m: +p.month, d: +p.day, h: +p.hour, min: +p.minute, s: +p.second };
}

/** Diferencia (ms) entre la hora local del negocio y UTC en ese instante. */
function offsetMs(ms: number) {
  const p = partes(ms);
  return Date.UTC(p.y, p.m - 1, p.d, p.h, p.min, p.s) - Math.floor(ms / 1000) * 1000;
}

/** Medianoche (hora del negocio) del día que contiene `ms`. */
export function inicioDia(ms: number) {
  const p = partes(ms);
  const utc = Date.UTC(p.y, p.m - 1, p.d);
  return utc - offsetMs(utc);
}

/** 'YYYY-MM-DD' en hora del negocio. */
export function isoDia(ms: number) {
  const p = partes(ms);
  return `${p.y}-${pad(p.m)}-${pad(p.d)}`;
}

/** Convierte 'YYYY-MM-DD' (hora del negocio) al instante de su medianoche. */
export function desdeIsoDia(iso: string) {
  const [y, m, d] = iso.split('-').map(Number);
  const utc = Date.UTC(y, m - 1, d);
  return utc - offsetMs(utc);
}

export const MEDIOS = { efectivo: 'Efectivo', tarjeta: 'Tarjeta', transferencia: 'Transferencia' } as const;
export type Medio = keyof typeof MEDIOS;
