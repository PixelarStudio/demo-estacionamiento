import { fmtPesos, hhmm } from '../../lib/formato';
import type { ReglasCobro } from '../../lib/tarifa';
import { medidor } from '../../lib/tramos';
import type { Ticket } from '../../lib/tipos';

/**
 * Medidor de tramos: la bandera (más ancha, dura más) y una celda por fracción hasta el tope.
 * Lleno = ya cobrado · la celda siguiente se va llenando hasta que sube el importe.
 */
export function Medidor({ t, ahora, reglas, grande = false }: { t: Ticket; ahora: number; reglas: ReglasCobro; grande?: boolean }) {
  const m = medidor(t, ahora, reglas);
  const celdas = Array.from({ length: m.total }, (_, i) => {
    const largo = i === 0 ? reglas.primerCorteMin : reglas.fraccionMin;
    const relleno = i < m.llenos ? 1 : i === m.llenos ? m.progreso : 0;
    return { largo, relleno };
  });
  return (
    <div className={`medidor ${m.tope ? 'tope' : ''} ${grande ? 'grande' : ''}`}>
      <div className="celdas" role="img" aria-label={m.tope ? 'Llegó al tope de estadía' : `${m.llenos} de ${m.total} tramos cobrados${m.prox ? `; sube en ${m.prox.en} min` : ''}`}>
        {celdas.map((c, i) => (
          <span key={i} style={{ flexGrow: c.largo }} className={i < m.llenos ? 'lleno' : ''}>
            {i === m.llenos && c.relleno > 0 && <i style={{ width: `${c.relleno * 100}%` }} />}
          </span>
        ))}
      </div>
      {grande && (
        <div className="flex justify-between text-xs text-muted mt-1.5 num">
          <span>Bandera {fmtPesos(reglas.primerCorteMin / 60 * t.precioHora)}</span>
          {m.prox ? <span className="text-warn font-semibold">Sube a {fmtPesos(m.prox.monto)} a las {hhmm(m.prox.a)}</span> : <span>{m.tope ? 'Llegó al tope' : ''}</span>}
          <span>Tope {fmtPesos(m.montoTope)}</span>
        </div>
      )}
    </div>
  );
}

/** Barra que se vacía mientras corre el tiempo para salir después de pagar a pie. */
export function CuentaSalida({ t, ahora, ventanaMin }: { t: Ticket; ahora: number; ventanaMin: number }) {
  const limite = t.salidaLimiteEn ?? ahora;
  const resta = Math.max(0, limite - ahora);
  const pct = Math.min(100, (resta / (ventanaMin * 60_000)) * 100);
  const venc = ahora > limite;
  return (
    <div className={`cuenta ${venc ? 'venc' : ''}`} role="timer" aria-label={venc ? 'Superó el tiempo para salir' : `Le quedan ${Math.ceil(resta / 60_000)} minutos para salir`}>
      <i style={{ width: `${venc ? 100 : pct}%` }} />
    </div>
  );
}
