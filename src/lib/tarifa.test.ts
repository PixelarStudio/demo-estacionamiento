import { describe, expect, it } from 'vitest';
import { calcularCobro } from './tarifa';
import { formatearPatente, normalizarPatente, patenteAlAzar, patenteValida } from './patente';
import { desdeIsoDia, hhmm, inicioDia, isoDia } from './formato';

const REGLAS = { primerCorteMin: 60, fraccionMin: 30, toleranciaMin: 9, estadiaHoras: 5 };
const aMs = (s: string) => {
  const [h, m, x] = s.split(':').map(Number);
  return ((h * 60 + m) * 60 + x) * 1000;
};

describe('regla de cobro', () => {
  // Movimientos reales de la caja del sistema anterior ($3000/h)
  it.each([
    ['AAA123', '16:50:09', '16:50:38', 3000],
    ['I481ZR', '07:50:31', '16:39:51', 15000],
    ['HJK250', '13:37:49', '16:38:25', 9000],
    ['AD680Z', '16:25:08', '16:34:47', 3000],
    ['AD524U', '15:41:12', '16:31:15', 3000],
    ['AA429E', '15:21:37', '16:30:42', 3000],
    ['C384QC', '14:02:32', '16:18:21', 7500],
    ['AD443U', '15:37:11', '16:05:12', 3000],
  ] as const)('%s: %s → %s = $%i', (_p, e, s, esperado) => {
    expect(calcularCobro(aMs(e), aMs(s), 3000, REGLAS).monto).toBe(esperado);
  });

  it('la tolerancia vale también después del primer corte', () => {
    expect(calcularCobro(0, 99 * 60_000, 3000, REGLAS).monto).toBe(4500); // 1 h + 1 fracción
    expect(calcularCobro(0, 100 * 60_000, 3000, REGLAS).monto).toBe(6000); // 1 h + 2 fracciones
  });

  it('cada día completo cobra una estadía', () => {
    expect(calcularCobro(0, 24 * 60 * 60_000, 3000, REGLAS).monto).toBe(15000);
    expect(calcularCobro(0, (24 * 60 + 30) * 60_000, 3000, REGLAS).monto).toBe(18000);
  });
});

describe('patentes', () => {
  it('normaliza y valida', () => {
    expect(normalizarPatente('ab-123 cd')).toBe('AB123CD');
    expect(['AB123CD', 'ABC123', 'A123BCD'].every(patenteValida)).toBe(true);
    expect(['12AB', 'ABCD12', ''].some(patenteValida)).toBe(false);
    expect(formatearPatente('AB123CD')).toBe('AB 123 CD');
  });
  it('las patentes al azar nunca forman abreviaturas groseras', () => {
    for (let i = 0; i < 3000; i++) {
      const p = patenteAlAzar();
      expect(patenteValida(p)).toBe(true);
      expect(p.replace(/\d/g, '')).not.toMatch(/OGT|CUL|PTO|PUT/);
    }
  });
});

describe('fechas en hora de Argentina', () => {
  it('el día empieza a la medianoche de Buenos Aires aunque el servidor esté en UTC', () => {
    const t = Date.UTC(2026, 10, 28, 2, 30); // 23:30 del 27/11 en Argentina
    expect(isoDia(t)).toBe('2026-11-27');
    expect(hhmm(inicioDia(t))).toBe('00:00');
    expect(desdeIsoDia('2026-11-27')).toBe(Date.UTC(2026, 10, 27, 3, 0));
  });
});
