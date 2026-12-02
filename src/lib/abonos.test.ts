import { describe, expect, it } from 'vitest';
import { estadoAbono, periodoPago, sumarDias, sumarMeses } from './abonos';

describe('fechas de la cuota', () => {
  it('suma días y meses respetando el fin de mes', () => {
    expect(sumarDias('2026-12-31', 1)).toBe('2027-01-01');
    expect(sumarMeses('2026-01-31', 1)).toBe('2026-02-28');
    expect(sumarMeses('2028-01-31', 1)).toBe('2028-02-29');
    expect(sumarMeses('2026-11-15', 3)).toBe('2027-02-15');
  });

  it('estado según vencimiento y días de gracia', () => {
    const a = (vigenteHasta: string | null, activo = true) => ({ vigenteHasta, activo });
    expect(estadoAbono(a('2026-12-10'), '2026-12-10', 5)).toBe('al_dia');
    expect(estadoAbono(a('2026-12-10'), '2026-12-15', 5)).toBe('gracia');
    expect(estadoAbono(a('2026-12-10'), '2026-12-16', 5)).toBe('vencido');
    expect(estadoAbono(a(null), '2026-12-01', 5)).toBe('vencido');
    expect(estadoAbono(a('2027-01-01', false), '2026-12-01', 5)).toBe('baja');
  });

  it('el pago sigue corrido si está al día o en gracia, y arranca hoy si está vencido', () => {
    // Al día: vence el 04/12 → paga 1 mes → del 05/12 al 04/01
    expect(periodoPago('2026-12-04', '2026-12-01', 5, 1)).toEqual({ desde: '2026-12-05', hasta: '2027-01-04' });
    // En gracia (venció hace 2 días): sigue corrido, no regala los días
    expect(periodoPago('2026-11-28', '2026-11-30', 5, 1)).toEqual({ desde: '2026-11-29', hasta: '2026-12-28' });
    // Vencido hace 20 días: arranca hoy
    expect(periodoPago('2026-11-10', '2026-11-30', 5, 1)).toEqual({ desde: '2026-11-30', hasta: '2026-12-29' });
    // Nunca pagó, 3 meses
    expect(periodoPago(null, '2026-12-01', 5, 3)).toEqual({ desde: '2026-12-01', hasta: '2027-02-28' });
  });
});
