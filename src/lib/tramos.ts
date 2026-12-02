/**
 * Cálculos visuales sobre la regla de cobro: cuándo sube el importe, cuántos tramos lleva un ticket
 * y cuánto falta para el próximo. Todo sale de calcularCobro, así la pantalla nunca contradice al cobro.
 */
import { calcularCobro, type ReglasCobro } from './tarifa';
import type { Ticket } from './tipos';

export const MIN = 60_000;

/** Momentos en que sube el importe dentro de [desde, hasta] (resolución de 1 minuto). */
export function escalones(t: Pick<Ticket, 'ingresoEn' | 'precioHora'>, desde: number, hasta: number, reglas: ReglasCobro) {
  const out: number[] = [];
  let prev = calcularCobro(t.ingresoEn, desde, t.precioHora, reglas).monto;
  for (let m = desde + MIN; m <= hasta; m += MIN) {
    const v = calcularCobro(t.ingresoEn, m, t.precioHora, reglas).monto;
    if (v > prev) out.push(m);
    prev = v;
  }
  return out;
}

/** Próximo aumento (null si está pagado o ya llegó al tope). Busca hasta `limiteMin` minutos adelante. */
export function proximoAumento(t: Pick<Ticket, 'ingresoEn' | 'precioHora' | 'estado'>, ahora: number, reglas: ReglasCobro, limiteMin = 120) {
  if (t.estado === 'pagado') return null;
  const actual = calcularCobro(t.ingresoEn, ahora, t.precioHora, reglas);
  if (actual.estadia) return null;
  for (let k = 1; k <= limiteMin; k++) {
    const v = calcularCobro(t.ingresoEn, ahora + k * MIN, t.precioHora, reglas).monto;
    if (v > actual.monto) return { en: k, a: ahora + k * MIN, monto: v, suma: v - actual.monto };
  }
  return null;
}

/**
 * Medidor de tramos: la bandera + cada fracción hasta el tope de estadía.
 * `llenos` = tramos ya cobrados; `progreso` (0–1) = cuánto avanzó hacia el próximo aumento.
 */
export function medidor(t: Pick<Ticket, 'ingresoEn' | 'precioHora' | 'estado'>, ahora: number, reglas: ReglasCobro) {
  const { primerCorteMin, fraccionMin, estadiaHoras } = reglas;
  const c = calcularCobro(t.ingresoEn, ahora, t.precioHora, reglas);
  const fracciones = estadiaHoras > 0 && fraccionMin > 0 ? Math.max(0, Math.ceil((estadiaHoras * 60 - primerCorteMin) / fraccionMin)) : 0;
  const total = 1 + fracciones;
  const cobradas = fraccionMin > 0 ? Math.max(0, Math.round(((c.monto / t.precioHora) * 60 - primerCorteMin) / fraccionMin)) : 0;
  const llenos = c.estadia ? total : Math.min(total, 1 + cobradas);
  const prox = c.estadia ? null : proximoAumento(t, ahora, reglas, fraccionMin + primerCorteMin);
  // El primer aumento llega pasada la bandera + la tolerancia; los siguientes, cada fracción
  const largo = llenos <= 1 ? primerCorteMin + reglas.toleranciaMin + 1 : fraccionMin;
  const progreso = prox ? Math.min(1, Math.max(0, 1 - prox.en / largo)) : 1;
  return { total, llenos, progreso, prox, tope: c.estadia, monto: c.monto, minutos: c.minutos, montoTope: estadiaHoras * t.precioHora };
}
