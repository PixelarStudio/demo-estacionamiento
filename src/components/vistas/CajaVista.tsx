import { useState, type SubmitEvent } from 'react';
import { actions } from 'astro:actions';
import { egresos, esperadoEfectivo, totalesPorMedio } from '../../lib/caja';
import { fecha, fmtPesos, hhmm, MEDIOS } from '../../lib/formato';
import type { Movimiento, Panel } from '../../lib/tipos';
import { $hoja, avisar, ejecutar, usePanel } from '../store';
import { B, Chip, card, inputCls } from '../ui/base';
import { Icono, type NombreIcono } from '../ui/Icono';

export default function CajaVista({ inicial }: { inicial: Panel }) {
  const panel = usePanel(inicial);
  const c = panel.caja;
  return c ? <CajaAbierta panel={panel} /> : <CajaCerrada panel={panel} />;
}

function CajaCerrada({ panel }: { panel: Panel }) {
  const [saldo, setSaldo] = useState('0');
  const [enviando, setEnviando] = useState(false);
  const u = panel.ultimoCierre;
  async function abrir(e: SubmitEvent) {
    e.preventDefault();
    setEnviando(true);
    const r = await ejecutar(actions.abrirCaja({ saldoInicial: Math.round(Number(saldo) || 0) }));
    setEnviando(false);
    if (r) avisar('Caja abierta');
  }
  return (
    <div className="grid gap-5 lg:grid-cols-2 max-w-4xl mx-auto items-start">
      <form onSubmit={abrir} className={`${card} p-6 flex flex-col gap-4`}>
        <div className="w-12 h-12 rounded-2xl bg-warnsoft text-warn flex items-center justify-center"><Icono n="lock" className="w-6 h-6" /></div>
        <div>
          <h2 className="font-display text-xl font-semibold">La caja está cerrada</h2>
          <p className="text-sm text-muted mt-1">Contá el efectivo con el que arranca el turno y abrí la caja para empezar a cobrar.</p>
        </div>
        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-medium">Saldo inicial en efectivo</span>
          <input value={saldo} onChange={(e) => setSaldo(e.target.value)} type="number" inputMode="numeric" min={0} step={1} className={`${inputCls} text-2xl font-display num`} required />
        </label>
        <button disabled={enviando} className={`${B.ok} w-full py-3.5`}><Icono n="wallet" />Abrir caja</button>
      </form>
      {u?.cierre && (
        <section className={`${card} p-6`}>
          <div className="label mb-3">Último cierre</div>
          <div className="font-display text-lg font-semibold">Caja #{u.id}</div>
          <div className="text-sm text-muted mb-4">{fecha(u.cierre.en)} {hhmm(u.cierre.en)} · {u.cierre.por}</div>
          <dl className="grid grid-cols-2 gap-3 text-sm">
            <div><dt className="text-muted">Efectivo esperado</dt><dd className="font-semibold num">{fmtPesos(u.cierre.esperado)}</dd></div>
            <div><dt className="text-muted">Contado</dt><dd className="font-semibold num">{fmtPesos(u.cierre.contado)}</dd></div>
            <div><dt className="text-muted">Diferencia</dt><dd className={`font-semibold num ${u.cierre.diferencia ? 'text-danger' : 'text-ok'}`}>{fmtPesos(u.cierre.diferencia)}</dd></div>
          </dl>
          <button type="button" onClick={() => $hoja.set({ tipo: 'comprobante', titulo: 'Cierre de caja', sub: `Caja #${u.id}`, doc: { tipo: 'cierre', caja: u } })} className={`${B.soft} mt-4`}>
            <Icono n="printer" />Ver comprobante
          </button>
        </section>
      )}
    </div>
  );
}

function CajaAbierta({ panel }: { panel: Panel }) {
  const c = panel.caja!;
  const tot = totalesPorMedio(c);
  const cobrado = Object.values(tot).reduce((a, b) => a + (b ?? 0), 0);
  // Tickets y cuotas por separado: si no, una cuota mensual infla el "promedio por ticket"
  const tks = c.movimientos.filter((m) => m.tipo === 'cobro' && m.abonadoId == null);
  const cuotas = c.movimientos.filter((m) => m.tipo === 'cobro' && m.abonadoId != null);
  const cantTickets = tks.length;
  const montoTickets = tks.reduce((a, m) => a + m.monto, 0);
  const icMedio: Record<string, NombreIcono> = { efectivo: 'cash', tarjeta: 'card', transferencia: 'transfer' };
  return (
    <div className="flex flex-col gap-4">
      <section className={`${card} p-5 sm:p-6 grid gap-5 md:grid-cols-[1fr_auto] md:items-center`}>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Chip tono="ok" icono="check">Abierta</Chip>
            <span className="text-sm text-muted">Caja #{c.id} · desde {hhmm(c.abiertaEn)} · {c.abiertaPor}</span>
          </div>
          <div className="label mt-4">Efectivo que debería haber</div>
          <div className="font-display text-4xl sm:text-5xl font-semibold num">{fmtPesos(esperadoEfectivo(c))}</div>
          <div className="text-sm text-muted mt-1 num">Saldo inicial {fmtPesos(c.saldoInicial)} + cobros en efectivo − gastos y retiros</div>
        </div>
        <button type="button" onClick={() => $hoja.set({ tipo: 'cerrarCaja' })} className={`${B.primary} md:px-6 md:py-4`}><Icono n="lock" />Cerrar caja</button>
      </section>
      <section className={`${card} p-5`} aria-labelledby="t-cobrado">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <div className="label w-full" id="t-cobrado">Cobrado en esta caja</div>
          <div className="font-display text-3xl font-semibold num">{fmtPesos(cobrado)}</div>
          <div className="text-sm text-muted">
            {cantTickets} ticket{cantTickets === 1 ? '' : 's'}
            {cantTickets ? ` · promedio ${fmtPesos(montoTickets / cantTickets)}` : ''}
            {cuotas.length ? ` · ${cuotas.length} cuota${cuotas.length === 1 ? '' : 's'} de abonado ${fmtPesos(cuotas.reduce((a, m) => a + m.monto, 0))}` : ''}
          </div>
        </div>
        {/* Barra dividida por medio de pago: cada tramo con su rótulo abajo (el color nunca va solo) */}
        <div className="flex gap-0.5 h-3 rounded-full overflow-hidden bg-surface2 mt-4" role="img" aria-label={(Object.keys(MEDIOS) as (keyof typeof MEDIOS)[]).map((m) => `${MEDIOS[m]} ${fmtPesos(tot[m] ?? 0)}`).join(', ')}>
          {(Object.keys(MEDIOS) as (keyof typeof MEDIOS)[]).filter((m) => (tot[m] ?? 0) > 0).map((m) => (
            <span key={m} style={{ flexGrow: tot[m] ?? 0, background: `var(--m-${m})` }} />
          ))}
        </div>
        <div className="grid grid-cols-3 gap-3 mt-3">
          {(Object.keys(MEDIOS) as (keyof typeof MEDIOS)[]).map((m) => (
            <div key={m} className="min-w-0">
              <div className="flex items-center gap-1.5 text-xs text-muted"><span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: `var(--m-${m})` }} /><Icono n={icMedio[m]} className="w-3.5 h-3.5" />{MEDIOS[m]}</div>
              <div className="font-display text-lg sm:text-xl font-semibold num mt-0.5 truncate">{fmtPesos(tot[m] ?? 0)}</div>
              <div className="text-xs text-muted num">{cobrado ? `${Math.round(((tot[m] ?? 0) / cobrado) * 100)}%` : '—'}</div>
            </div>
          ))}
        </div>
      </section>
      <div className="grid grid-cols-3 gap-2">
        <button type="button" onClick={() => $hoja.set({ tipo: 'movimiento', mov: 'gasto' })} className={`${B.soft} flex-col sm:flex-row py-3`}><Icono n="minus" />Gasto</button>
        <button type="button" onClick={() => $hoja.set({ tipo: 'movimiento', mov: 'retiro' })} className={`${B.soft} flex-col sm:flex-row py-3`}><Icono n="out" />Retiro</button>
        <button type="button" onClick={() => $hoja.set({ tipo: 'movimiento', mov: 'ingreso' })} className={`${B.soft} flex-col sm:flex-row py-3 text-center`}><Icono n="plus" />Ingreso extra</button>
      </div>
      <section className={card}>
        <div className="px-5 pt-4 pb-2 flex flex-wrap items-center gap-2">
          <h2 className="font-display font-semibold flex-1">Movimientos</h2>
          <span className="text-sm text-muted">Gastos y retiros: <b className="num text-ink">{fmtPesos(egresos(c))}</b></span>
        </div>
        <div className="divide-y divide-line">
          {c.movimientos.length ? c.movimientos.map((m) => <FilaMov key={m.id} m={m} />) : <div className="px-5 py-6 text-sm text-muted">Todavía no hay movimientos en esta caja.</div>}
        </div>
      </section>
    </div>
  );
}

function FilaMov({ m }: { m: Movimiento }) {
  const neg = m.tipo === 'gasto' || m.tipo === 'retiro';
  const ic: Record<Movimiento['tipo'], NombreIcono> = { cobro: 'wallet', gasto: 'minus', retiro: 'out', ingreso: 'plus' };
  // Solo los cobros tienen un auto o un abonado detrás: esos se pueden tocar para ver la ficha
  const ficha = m.ticketId != null ? { ticketId: m.ticketId } : m.abonadoId != null ? { abonadoId: m.abonadoId } : null;
  const contenido = (
    <>
      <span className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${neg ? 'bg-dangersoft text-danger' : 'bg-oksoft text-ok'}`}><Icono n={m.abonadoId != null ? 'id' : ic[m.tipo]} className="w-4 h-4" /></span>
      <div className="flex-1 min-w-0">
        <div className="font-medium truncate">{m.concepto}</div>
        <div className="text-xs text-muted truncate">{hhmm(m.creadoEn)} · {m.medio} · {m.por}</div>
      </div>
      <span className={`font-semibold num ${neg ? 'text-danger' : 'text-ok'}`}>{neg ? '−' : '+'}{fmtPesos(m.monto)}</span>
    </>
  );
  if (!ficha) return <div className="px-5 py-3 flex items-center gap-3 text-sm">{contenido}</div>;
  return (
    <button type="button" onClick={() => $hoja.set({ tipo: 'ficha', ...ficha })} className="w-full px-5 py-3 flex items-center gap-3 text-sm text-left hover:bg-surface2 focus-visible:bg-surface2 transition-colors" aria-label={`Ver ficha: ${m.concepto}`}>
      {contenido}
      <Icono n="arrowR"className="w-4 h-4 text-muted shrink-0" />
    </button>
  );
}
