/**
 * Reglas de los abonados mensuales. Funciones puras (sin base de datos): las usan el servidor y las pantallas.
 * Las fechas de la cuota son días calendario 'YYYY-MM-DD' en hora de Argentina.
 */
import type { EstadoAbono, Panel, TipoAbonado } from './tipos';

export const ESTADO_ABONO: Record<EstadoAbono, { texto: string; tono: 'ok' | 'warn' | 'danger' | 'neutral' | 'brand' }> = {
  al_dia: { texto: 'Al día', tono: 'ok' },
  gracia: { texto: 'En gracia', tono: 'warn' },
  vencido: { texto: 'Vencido', tono: 'danger' },
  baja: { texto: 'De baja', tono: 'neutral' },
  exento: { texto: 'Sin cargo', tono: 'brand' },
  fin: { texto: 'Sin cargo terminado', tono: 'neutral' },
};

/** Motivos sugeridos para un vehículo sin cargo (se puede escribir otro). */
export const MOTIVOS_SIN_CARGO = ['Dueño', 'Familia', 'Contratista', 'Proveedor', 'Cortesía'] as const;

const aUtc = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
};
const deUtc = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export const sumarDias = (iso: string, dias: number) => deUtc(aUtc(iso) + dias * 86_400_000);

/** Suma meses respetando el fin de mes: 31/01 + 1 mes = 28/02 (o 29). */
export function sumarMeses(iso: string, meses: number) {
  const [y, m, d] = iso.split('-').map(Number);
  const destino = new Date(Date.UTC(y, m - 1 + meses, 1));
  const ultimo = new Date(Date.UTC(destino.getUTCFullYear(), destino.getUTCMonth() + 1, 0)).getUTCDate();
  return deUtc(Date.UTC(destino.getUTCFullYear(), destino.getUTCMonth(), Math.min(d, ultimo)));
}

/** Días entre dos fechas ISO (b − a). */
export const diasEntre = (a: string, b: string) => Math.round((aUtc(b) - aUtc(a)) / 86_400_000);

export function estadoAbono(
  a: { activo: boolean; vigenteHasta: string | null; tipo?: TipoAbonado; exentoHasta?: string | null },
  hoy: string,
  graciaDias: number,
): EstadoAbono {
  if (!a.activo) return 'baja';
  if (a.tipo === 'exento') return a.exentoHasta && hoy > a.exentoHasta ? 'fin' : 'exento';
  if (!a.vigenteHasta) return 'vencido';
  if (hoy <= a.vigenteHasta) return 'al_dia';
  if (hoy <= sumarDias(a.vigenteHasta, graciaDias)) return 'gracia';
  return 'vencido';
}

/**
 * Período que cubre un pago de `meses` cuotas.
 * - Si está al día o en gracia, sigue desde el día siguiente al vencimiento (los meses quedan corridos).
 * - Si está vencido (o nunca pagó), arranca hoy.
 * `hasta` es el último día cubierto: del 05/12 por 1 mes → hasta el 04/01.
 */
export function periodoPago(vigenteHasta: string | null, hoy: string, graciaDias: number, meses: number) {
  const continua = !!vigenteHasta && hoy <= sumarDias(vigenteHasta, graciaDias);
  const desde = continua ? sumarDias(vigenteHasta!, 1) : hoy;
  return { desde, hasta: sumarDias(sumarMeses(desde, meses), -1) };
}

/** 'YYYY-MM-DD' → 'DD/MM/YYYY' */
export const fmtDia = (iso: string) => iso.split('-').reverse().join('/');

/** Lugares ocupados: tickets activos + abonados y sin cargo adentro + ingresos por confirmar. */
export const ocupados = (p: Pick<Panel, 'enPlaya' | 'abonadosEnPlaya' | 'pendientes'>) => p.enPlaya.length + p.abonadosEnPlaya.length + p.pendientes.length;

/** "Hasta" de un sin cargo según el alcance elegido. null = siempre. */
export function hastaSinCargo(alcance: 'hoy' | 'hasta' | 'siempre', hoy: string, hasta?: string | null): string | null {
  if (alcance === 'siempre') return null;
  if (alcance === 'hoy') return hoy;
  return hasta && hasta >= hoy ? hasta : hoy;
}
