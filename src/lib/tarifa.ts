/**
 * Regla de cobro del estacionamiento.
 * Verificada 8/8 contra los cobros reales del sistema anterior (ver tarifa.test.ts).
 *
 * 1. Se cuentan minutos completos (los segundos se descartan).
 * 2. Hasta el primer corte (60 min) se cobra la "bandera": la primera hora entera.
 * 3. Después, fracciones (30 min). Si lo que sobra de la última fracción es <= tolerancia, no se cobra.
 * 4. Nunca se cobra más que el tope de estadía (5 h x precio). Cada día completo vale una estadía.
 */
import { fmtPesos } from './formato';

export interface ReglasCobro {
  primerCorteMin: number;
  fraccionMin: number;
  toleranciaMin: number;
  estadiaHoras: number;
}

export interface ResultadoCobro {
  minutos: number;
  horas: number;
  monto: number;
  estadia: boolean;
  detalle: string[];
}

const MIN_DIA = 1440;

export function calcularCobro(ingresoMs: number, salidaMs: number, precioHora: number, reglas: ReglasCobro): ResultadoCobro {
  const minutos = Math.max(0, Math.floor((salidaMs - ingresoMs) / 60000));
  const { primerCorteMin, fraccionMin, toleranciaMin, estadiaHoras } = reglas;
  const tope = estadiaHoras > 0 ? estadiaHoras * precioHora : Infinity;
  const dias = Math.floor(minutos / MIN_DIA);
  const resto = minutos - dias * MIN_DIA;
  const detalle: string[] = [];
  let horas = 0;

  if (!(dias > 0 && resto === 0)) {
    horas = primerCorteMin / 60;
    detalle.push(`Primera hora (bandera): ${fmtPesos(horas * precioHora)}`);
    const extra = resto - primerCorteMin;
    if (extra > 0 && fraccionMin > 0) {
      let n = Math.floor(extra / fraccionMin);
      const sobra = extra - n * fraccionMin;
      if (sobra > toleranciaMin) n++;
      else if (sobra > 0) detalle.push(`${sobra} min dentro de la tolerancia de ${toleranciaMin} min: sin cargo`);
      horas += (n * fraccionMin) / 60;
      if (n) detalle.push(`${n} ${n > 1 ? 'fracciones' : 'fracción'} de ${fraccionMin} min: ${fmtPesos(((n * fraccionMin) / 60) * precioHora)}`);
    }
  }

  let montoResto = horas * precioHora;
  let estadia = false;
  if (montoResto > tope) {
    montoResto = tope;
    estadia = true;
    detalle.push(`Se aplica el tope de estadía (${estadiaHoras} h): ${fmtPesos(tope)}`);
  }
  if (dias) detalle.unshift(`${dias} día${dias > 1 ? 's' : ''} completo${dias > 1 ? 's' : ''} × estadía ${fmtPesos(tope)}`);

  return { minutos, horas, monto: Math.round(dias * tope + montoResto), estadia, detalle };
}
