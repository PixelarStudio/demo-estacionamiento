import { useCallback, useEffect, useState } from 'react';
import { actions } from 'astro:actions';
import { desdeIsoDia, dur, durCorta, fecha, fmtPesos, hhmm, inicioDia, isoDia, MEDIOS } from '../../lib/formato';
import { normalizarPatente } from '../../lib/patente';
import type { MovPlaya, Historial as TipoHistorial, Panel, TipoMovPlaya } from '../../lib/tipos';
import { $hoja, ejecutar, usePanel } from '../store';
import { B, Chip, Patente, card, inputCls, type Tono } from '../ui/base';
import { Barras } from '../ui/Barras';
import { Icono } from '../ui/Icono';

const DIA = 86_400_000;
type Rango = 'hoy' | 'ayer' | '7' | '30' | '';

function rango(k: Rango, ahora: number): [string, string] | null {
  const hoy = inicioDia(ahora) + 12 * 3_600_000; // mediodía: evita bordes de día
  const r = { hoy: [hoy, hoy], ayer: [hoy - DIA, hoy - DIA], '7': [hoy - 6 * DIA, hoy], '30': [hoy - 29 * DIA, hoy] } as const;
  return k ? [isoDia(r[k][0]), isoDia(r[k][1])] : null;
}

/** Facturación por hora (un día) o por día (varios), según la hora de pago. */
function serie(d: TipoHistorial, desde: string, hasta: string) {
  if (desde === hasta) {
    const hs = d.tickets.filter((t) => t.pagadoEn).map((t) => Number(hhmm(t.pagadoEn!).slice(0, 2)));
    const ini = Math.min(...hs), fin = Math.max(...hs);
    return Array.from({ length: fin - ini + 1 }, (_, i) => {
      const h = ini + i;
      const del = d.tickets.filter((t) => t.pagadoEn && Number(hhmm(t.pagadoEn).slice(0, 2)) === h);
      return { etiqueta: String(h).padStart(2, '0'), valor: del.reduce((s, t) => s + (t.monto ?? 0), 0), cantidad: del.length };
    });
  }
  const out = [];
  for (let m = desdeIsoDia(desde) + 12 * 3_600_000; isoDia(m) <= hasta; m += DIA) {
    const dia = isoDia(m);
    const del = d.tickets.filter((t) => t.pagadoEn && isoDia(t.pagadoEn) === dia);
    out.push({ etiqueta: `${dia.slice(8)}/${dia.slice(5, 7)}`, valor: del.reduce((s, t) => s + (t.monto ?? 0), 0), cantidad: del.length });
  }
  return out;
}

const TIPO_MOV: Record<TipoMovPlaya, { texto: string; tono: Tono }> = {
  ticket: { texto: 'Ticket', tono: 'neutral' },
  abonado: { texto: 'Abonado', tono: 'ok' },
  sin_cargo: { texto: 'Sin cargo', tono: 'brand' },
  anulado: { texto: 'Anulado', tono: 'danger' },
  revisar: { texto: 'Para revisar', tono: 'warn' },
  por_confirmar: { texto: 'Por confirmar', tono: 'warn' },
  descartada: { texto: 'Lectura descartada', tono: 'neutral' },
  sin_confirmar: { texto: 'Salió sin confirmar', tono: 'danger' },
};

type FiltroMov = 'todos' | 'tickets' | 'abonados' | 'sin_cargo' | 'revisar';
const enFiltro: Record<FiltroMov, (m: MovPlaya) => boolean> = {
  todos: () => true,
  tickets: (m) => m.tipo === 'ticket',
  abonados: (m) => m.tipo === 'abonado',
  sin_cargo: (m) => m.tipo === 'sin_cargo',
  revisar: (m) => m.tipo === 'revisar' || m.tipo === 'anulado' || m.tipo === 'descartada' || m.tipo === 'sin_confirmar' || m.tipo === 'por_confirmar',
};

const Camara = ({ si }: { si: boolean }) => (si ? <Icono n="camera" className="w-3.5 h-3.5 inline -mt-0.5 text-muted" aria-label="cámara" /> : null);
const cuando = (ms: number) => `${fecha(ms).slice(0, 5)} ${hhmm(ms)}`;

/** Histórico de movimientos de la playa: cada vehículo que entró, con su identificación y su tipo. */
function MovimientosPlaya({ movs }: { movs: MovPlaya[] }) {
  const [filtro, setFiltro] = useState<FiltroMov>('todos');
  const [q, setQ] = useState('');
  const n = normalizarPatente(q);
  const lista = movs.filter(enFiltro[filtro]).filter((m) => !n || m.patente.includes(n) || m.clave.replace('-', '').includes(n));
  const cuenta = (f: FiltroMov) => movs.filter(enFiltro[f]).length;
  const detalle = (m: MovPlaya) => [m.quien, m.autorizo && `Autorizó ${m.autorizo}`, m.nota].filter(Boolean).join(' · ');

  // Sin cargo por usuario que lo autorizó: entradas sin cobrar en el período (control del dueño)
  const porUsuario = new Map<string, { entradas: number; patentes: Set<string> }>();
  for (const m of movs) {
    if (m.tipo !== 'sin_cargo') continue;
    const k = m.autorizo ?? 'Sin dato';
    const v = porUsuario.get(k) ?? { entradas: 0, patentes: new Set<string>() };
    v.entradas++;
    v.patentes.add(m.patente);
    porUsuario.set(k, v);
  }

  return (
    <section className={`${card} min-w-0`} aria-labelledby="t-movs">
      <div className="px-5 pt-4 pb-3 flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="flex-1">
          <h2 id="t-movs" className="font-display font-semibold">Movimientos de la playa</h2>
          <p className="text-xs text-muted">Todo vehículo que entró: con ticket, abonados, sin cargo y lecturas de cámara.</p>
        </div>
        <input value={q} onChange={(e) => setQ(e.target.value)} className={`${inputCls} py-2 sm:max-w-[200px] font-plate uppercase tracking-wider`} placeholder="Patente o N°" aria-label="Buscar patente o número" />
      </div>
      <div className="px-5 pb-3">
        <div className="ld-filtros" role="tablist" aria-label="Tipo de movimiento">
          {([['todos', 'Todos'], ['tickets', 'Con ticket'], ['abonados', 'Abonados'], ['sin_cargo', 'Sin cargo'], ['revisar', 'A revisar']] as [FiltroMov, string][]).map(([k, l]) => (
            <button type="button" key={k} role="tab" aria-selected={filtro === k} onClick={() => setFiltro(k)} className={filtro === k ? 'on' : ''}>
              {l}<b>{cuenta(k)}</b>
            </button>
          ))}
        </div>
      </div>
      {porUsuario.size > 0 && (
        <div className="mx-5 mb-3 rounded-xl bg-brandsoft px-4 py-3 text-sm">
          <div className="font-semibold text-brand mb-1">Entradas sin cobrar ("No paga") según quién las autorizó</div>
          <div className="flex flex-wrap gap-x-5 gap-y-1">
            {[...porUsuario].sort((a, b) => b[1].entradas - a[1].entradas).map(([u, v]) => (
              <button type="button" key={u} onClick={() => setFiltro('sin_cargo')} className="text-left hover:underline">
                <b>{u}</b>: <span className="num">{v.entradas}</span> entrada{v.entradas === 1 ? '' : 's'} · <span className="num">{v.patentes.size}</span> patente{v.patentes.size === 1 ? '' : 's'}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Celular y tablet: lista que entra en la pantalla (la tabla ancha agranda la página en pantallas táctiles) */}
      <div className="lg:hidden divide-y divide-line border-t border-line">
        {lista.length ? lista.map((m) => (
          <div key={m.clave} className="px-4 py-3 flex flex-col gap-1.5 text-sm">
            <div className="flex items-center gap-2">
              <Patente p={m.patente} size="sm" />
              <Chip tono={TIPO_MOV[m.tipo].tono}>{TIPO_MOV[m.tipo].texto}</Chip>
              <span className="ml-auto font-semibold num">{m.monto != null ? fmtPesos(m.monto) : '—'}</span>
            </div>
            <div className="text-xs text-muted num">
              {m.clave} · <Camara si={m.origenEntrada === 'camara'} /> {cuando(m.entradaEn)} → {m.salidaEn ? hhmm(m.salidaEn) : m.adentro ? 'adentro' : '—'}
              {m.minutos != null && ` · ${durCorta(m.minutos)}`}
            </div>
            {(detalle(m) || m.registro) && (
              <div className="text-xs text-muted">{[detalle(m), m.registro && `Registró ${m.registro}`].filter(Boolean).join(' · ')}</div>
            )}
          </div>
        )) : <div className="px-4 py-4 text-muted text-sm">Sin movimientos en el período.</div>}
      </div>

      <div className="hidden lg:block overflow-x-auto border-t border-line">
        <table className="w-full text-sm num min-w-[900px]">
          <thead>
            <tr className="text-left text-muted border-b border-line">
              <th className="px-5 py-2 font-medium">N°</th>
              <th className="font-medium">Patente</th>
              <th className="font-medium">Tipo</th>
              <th className="font-medium">Entrada</th>
              <th className="font-medium">Salida</th>
              <th className="font-medium">Tiempo</th>
              <th className="font-medium text-right">Importe</th>
              <th className="font-medium pl-5">Registró</th>
              <th className="font-medium">Detalle</th>
              <th className="px-3"><span className="sr-only">Fotos</span></th>
            </tr>
          </thead>
          <tbody>
            {lista.length ? lista.map((m) => (
              <tr key={m.clave} className="border-b border-line last:border-0 align-middle">
                <td className="px-5 py-2.5 text-muted whitespace-nowrap">{m.clave}</td>
                <td><Patente p={m.patente} size="sm" /></td>
                <td className="whitespace-nowrap"><Chip tono={TIPO_MOV[m.tipo].tono}>{TIPO_MOV[m.tipo].texto}</Chip></td>
                <td className="whitespace-nowrap"><Camara si={m.origenEntrada === 'camara'} /> {cuando(m.entradaEn)}</td>
                <td className="whitespace-nowrap">{m.salidaEn ? <><Camara si={m.origenSalida === 'camara'} /> {hhmm(m.salidaEn)}</> : m.adentro ? <span className="text-ok font-semibold">adentro</span> : '—'}</td>
                <td>{m.minutos != null ? durCorta(m.minutos) : '—'}</td>
                <td className="text-right font-semibold whitespace-nowrap">{m.monto != null ? fmtPesos(m.monto) : '—'}{m.medio && <div className="text-xs text-muted font-normal capitalize">{m.medio}</div>}</td>
                <td className="pl-5 text-muted">{m.registro ?? (m.origenEntrada === 'camara' ? 'Cámara' : '—')}{m.cobradoPor && m.cobradoPor !== m.registro && <div className="text-xs">Cobró {m.cobradoPor}</div>}</td>
                <td className="text-xs text-muted max-w-[260px]">{detalle(m) || '—'}</td>
                <td className="px-3 whitespace-nowrap">
                  {m.fotoEntrada && <a href={m.fotoEntrada} target="_blank" rel="noopener noreferrer" className="text-muted hover:text-ink" title="Foto de entrada"><Icono n="in" className="w-4 h-4 inline" /></a>}
                  {m.fotoSalida && <a href={m.fotoSalida} target="_blank" rel="noopener noreferrer" className="text-muted hover:text-ink ml-1" title="Foto de salida"><Icono n="out" className="w-4 h-4 inline" /></a>}
                </td>
              </tr>
            )) : (
              <tr><td colSpan={10} className="px-5 py-4 text-muted">Sin movimientos en el período.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export default function Historial({ inicial }: { inicial: Panel }) {
  const panel = usePanel(inicial);
  const [k, setK] = useState<Rango>('hoy');
  const [desde, setDesde] = useState(() => rango('hoy', inicial.ahora)![0]);
  const [hasta, setHasta] = useState(() => rango('hoy', inicial.ahora)![1]);
  const [datos, setDatos] = useState<TipoHistorial | null>(null);
  const [cargando, setCargando] = useState(false);

  const consultar = useCallback(async (d: string, h: string) => {
    if (!d || !h) return;
    setCargando(true);
    const r = await ejecutar(actions.historial({ desde: d, hasta: h }));
    setCargando(false);
    if (r) setDatos(r);
  }, []);

  useEffect(() => {
    consultar(desde, hasta);
  }, [desde, hasta, consultar]);

  function elegir(nuevo: Rango) {
    setK(nuevo);
    const r = rango(nuevo, panel.ahora);
    if (r) {
      setDesde(r[0]);
      setHasta(r[1]);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className={`${card} p-4 flex flex-col gap-3 lg:flex-row lg:items-end`}>
        <div className="flex gap-1 p-1 rounded-xl bg-surface2 border border-line overflow-x-auto" role="tablist" aria-label="Período">
          {([['hoy', 'Hoy'], ['ayer', 'Ayer'], ['7', '7 días'], ['30', '30 días']] as [Rango, string][]).map(([v, l]) => (
            <button type="button" key={v} role="tab" aria-selected={k === v} onClick={() => elegir(v)} className={`px-3 py-2 rounded-lg text-sm font-semibold whitespace-nowrap ${k === v ? 'bg-surface text-ink shadow-sm' : 'text-muted'}`}>{l}</button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-2 flex-1 lg:max-w-md">
          <label className="flex flex-col gap-1"><span className="text-xs text-muted">Desde</span>
            <input type="date" value={desde} max={hasta} onChange={(e) => { setK(''); setDesde(e.target.value); }} className={`${inputCls} py-2`} />
          </label>
          <label className="flex flex-col gap-1"><span className="text-xs text-muted">Hasta</span>
            <input type="date" value={hasta} min={desde} onChange={(e) => { setK(''); setHasta(e.target.value); }} className={`${inputCls} py-2`} />
          </label>
        </div>
        {cargando && <span className="text-sm text-muted lg:pb-3" aria-live="polite">Cargando…</span>}
      </div>

      {datos && (
        <>
          <section className={`${card} p-5`} aria-labelledby="t-fact">
            <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
              <div>
                <div className="label" id="t-fact">Facturación</div>
                <div className="font-display text-3xl sm:text-4xl font-semibold num">{fmtPesos(datos.total + datos.abonos)}</div>
              </div>
              <dl className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
                <div><dt className="text-muted text-xs">Por tickets</dt><dd className="font-semibold num">{fmtPesos(datos.total)}</dd></div>
                <div><dt className="text-muted text-xs">Cuotas de abonados</dt><dd className="font-semibold num">{fmtPesos(datos.abonos)}<span className="text-muted font-normal"> · {datos.cantAbonos}</span></dd></div>
                <div><dt className="text-muted text-xs">Tickets</dt><dd className="font-semibold num">{datos.tickets.length}{datos.tickets.length ? <span className="text-muted font-normal"> · prom. {fmtPesos(datos.total / datos.tickets.length)}</span> : ''}</dd></div>
                <div><dt className="text-muted text-xs">Estadía promedio</dt><dd className="font-semibold num">{datos.promedioMin ? dur(datos.promedioMin) : '—'}</dd></div>
                <div><dt className="text-muted text-xs">Gastos</dt><dd className="font-semibold num">{fmtPesos(datos.gastos)}<span className="text-muted font-normal"> · {datos.cantGastos}</span></dd></div>
              </dl>
            </div>
            {datos.tickets.length > 0 && <div className="mt-4"><Barras datos={serie(datos, desde, hasta)} unidad={desde === hasta ? ' h' : ''} /></div>}
            {datos.total > 0 && (
              <div className="mt-4">
                <div className="flex gap-0.5 h-2.5 rounded-full overflow-hidden bg-surface2">
                  {(Object.keys(MEDIOS) as (keyof typeof MEDIOS)[]).filter((m) => (datos.porMedio[m] ?? 0) > 0).map((m) => <span key={m} style={{ flexGrow: datos.porMedio[m] ?? 0, background: `var(--m-${m})` }} />)}
                </div>
                <div className="flex flex-wrap gap-x-5 gap-y-1 mt-2 text-xs text-muted">
                  {(Object.keys(MEDIOS) as (keyof typeof MEDIOS)[]).map((m) => (
                    <span key={m} className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: `var(--m-${m})` }} />{MEDIOS[m]} <b className="text-ink num">{fmtPesos(datos.porMedio[m] ?? 0)}</b> {Math.round(((datos.porMedio[m] ?? 0) / datos.total) * 100)}%</span>
                  ))}
                </div>
              </div>
            )}
          </section>
          <MovimientosPlaya movs={datos.movimientos} />
          <div className="grid gap-4 lg:grid-cols-2 items-start">
            <section className={card}>
              <div className="px-5 pt-4 pb-2"><h2 className="font-display font-semibold">Cierres de caja</h2></div>
              <div className="divide-y divide-line">
                {datos.cajas.length ? (
                  datos.cajas.map((c) => (
                    <div key={c.id} className="px-5 py-3 flex items-center gap-3 text-sm">
                      <div className="flex-1 min-w-0">
                        <div className="font-medium">Caja #{c.id} · {c.cierre && fecha(c.cierre.en)}</div>
                        <div className="text-xs text-muted">{hhmm(c.abiertaEn)}–{c.cierre && hhmm(c.cierre.en)} · {c.cierre?.por}</div>
                      </div>
                      {c.cierre?.diferencia ? <Chip tono="danger" icono="alert">dif. {fmtPesos(c.cierre.diferencia)}</Chip> : <Chip tono="ok" icono="check">cuadra</Chip>}
                      <button type="button" onClick={() => $hoja.set({ tipo: 'comprobante', titulo: 'Cierre de caja', sub: `Caja #${c.id}`, doc: { tipo: 'cierre', caja: c } })} className={`${B.ghost} px-2`} aria-label={`Ver comprobante de la caja ${c.id}`}>
                        <Icono n="printer" className="w-4 h-4" />
                      </button>
                    </div>
                  ))
                ) : (
                  <div className="px-5 py-4 text-sm text-muted">Sin cierres en el período.</div>
                )}
              </div>
            </section>
          </div>
        </>
      )}
    </div>
  );
}
