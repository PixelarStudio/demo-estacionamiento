import type { Caja, Ticket } from './tipos';
import type { Medio } from './formato';

/** Efectivo que debería haber: saldo inicial + entradas en efectivo − salidas en efectivo. */
export function esperadoEfectivo(c: Pick<Caja, 'saldoInicial' | 'movimientos'>) {
  return c.movimientos
    .filter((m) => m.medio === 'efectivo')
    .reduce((a, m) => a + (m.tipo === 'cobro' || m.tipo === 'ingreso' ? m.monto : -m.monto), c.saldoInicial);
}

export function totalesPorMedio(c: Pick<Caja, 'movimientos'>) {
  const t: Partial<Record<Medio, number>> = {};
  for (const m of c.movimientos) if (m.tipo === 'cobro') t[m.medio] = (t[m.medio] ?? 0) + m.monto;
  return t;
}

export const egresos = (c: Pick<Caja, 'movimientos'>) =>
  c.movimientos.filter((m) => m.tipo === 'gasto' || m.tipo === 'retiro').reduce((a, m) => a + m.monto, 0);

export const vencido = (t: Ticket, ahora: number) => t.estado === 'pagado' && !!t.salidaLimiteEn && ahora > t.salidaLimiteEn;
