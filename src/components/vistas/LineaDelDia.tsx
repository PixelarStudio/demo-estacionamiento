import { useMemo, useState, type MouseEvent } from 'react';
import { vencido } from '../../lib/caja';
import { dur, fmtPesos, hhmm } from '../../lib/formato';
import { formatearPatente } from '../../lib/patente';
import { calcularCobro } from '../../lib/tarifa';
import { MIN, escalones, proximoAumento } from '../../lib/tramos';
import type { Panel, Ticket } from '../../lib/tipos';
import { $hoja } from '../store';
import { Patente, card } from '../ui/base';
import { Icono } from '../ui/Icono';

/**
 * Línea del día: cada vehículo en playa es una barra desde su ingreso hasta ahora.
 * Los tramos de la barra son las fracciones ya cobradas (salen de la misma regla de cobro);
 * el rombo marca cuándo sube el importe y cuánto. Arriba, un casillero por lugar, tocable.
 */

const VENTANA_MAX = 14 * 60 * MIN; // si un auto lleva más, su barra empieza cortada en el borde
type Filtro = 'todos' | 'sin' | 'pag' | 'sube';
type Est = 'sin' | 'pag' | 'exc';

const estadoDe = (t: Ticket, ahora: number): Est => (vencido(t, ahora) ? 'exc' : t.estado === 'pagado' ? 'pag' : 'sin');

const abrir = (id: number) => $hoja.set({ tipo: 'ticket', id });

export function LineaDelDia({ panel, ahora }: { panel: Panel; ahora: number }) {
  const { config, enPlaya } = panel;
  const [filtro, setFiltro] = useState<Filtro>('todos');
  const [hov, setHov] = useState<number | null>(null);
  const [tip, setTip] = useState<{ id: number; x: number; y: number } | null>(null);

  const porIngreso = useMemo(() => [...enPlaya].sort((a, b) => a.ingresoEn - b.ingresoEn), [enPlaya]);
  const minuto = Math.floor(ahora / MIN);

  // Escala: desde la hora redonda antes del primer ingreso (máx. 14 h atrás) hasta 45 min después de ahora
  const t0 = Math.floor(Math.max(Math.min(ahora, ...porIngreso.map((t) => t.ingresoEn)) - 20 * MIN, ahora - VENTANA_MAX) / (60 * MIN)) * 60 * MIN;
  const t1 = ahora + 45 * MIN;
  const X = (t: number) => (Math.min(Math.max(t, t0), t1) - t0) / (t1 - t0) * 100;
  const horas: number[] = [];
  for (let t = t0 + 60 * MIN; t < t1; t += 60 * MIN) horas.push(t);

  // Los tramos solo cambian por minuto: no se recalculan cada segundo
  const tramos = useMemo(() => {
    const m = new Map<number, number[]>();
    for (const t of porIngreso) {
      const fin = t.estado === 'pagado' && t.pagadoEn ? t.pagadoEn : minuto * MIN;
      m.set(t.id, escalones(t, Math.max(t.ingresoEn, t0), fin, config));
    }
    return m;
  }, [porIngreso, minuto, t0, config]);

  const prox = new Map(porIngreso.map((t) => [t.id, proximoAumento(t, ahora, config, 40)] as const));
  const sube = (t: Ticket) => (prox.get(t.id)?.en ?? 99) <= 10;
  const est = new Map(porIngreso.map((t) => [t.id, estadoDe(t, ahora)] as const));
  const conteo = {
    todos: porIngreso.length,
    sin: porIngreso.filter((t) => t.estado !== 'pagado').length,
    pag: porIngreso.filter((t) => t.estado === 'pagado').length,
    sube: porIngreso.filter(sube).length,
  };
  const coincide = (t: Ticket) => filtro === 'todos' || (filtro === 'sin' ? t.estado !== 'pagado' : filtro === 'pag' ? t.estado === 'pagado' : sube(t));
  const lista = porIngreso.filter(coincide);

  // Cuánto suma la playa en la próxima hora si nadie sale (con la regla real)
  let proyeccion = 0;
  let suben = 0;
  for (const t of porIngreso) {
    if (t.estado === 'pagado') continue;
    const d = calcularCobro(t.ingresoEn, ahora + 60 * MIN, t.precioHora, config).monto - calcularCobro(t.ingresoEn, ahora, t.precioHora, config).monto;
    if (d > 0) (proyeccion += d), suben++;
  }

  const cap = config.capacidad;
  // Abonados y sin cargo adentro también ocupan lugar (si no, "libres" no coincide con la cabecera)
  const sinTicket = panel.abonadosEnPlaya;
  const ocup = porIngreso.length + sinTicket.length + panel.pendientes.length;
  const libres = Math.max(0, cap - ocup);
  const conMouse = typeof window !== 'undefined' && window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  const mover = (id: number) => (e: MouseEvent) => {
    setHov(id);
    if (conMouse) setTip({ id, x: e.clientX, y: e.clientY });
  };
  const salir = () => (setHov(null), setTip(null));

  const tipTicket = tip ? porIngreso.find((t) => t.id === tip.id) : undefined;

  return (
    <section className={`${card} ld`} aria-labelledby="ld-t">
      <div className="ld-head">
        <div className="ld-ocupacion">
          <div className="label" id="ld-t">En playa ahora</div>
          <div className="font-display num text-3xl font-semibold leading-tight">
            {ocup}<span className="text-muted text-xl"> / {cap}</span>
            <span className="text-sm text-ok font-semibold ml-2">{libres} libre{libres === 1 ? '' : 's'}</span>
          </div>
          <div className="ld-ayuda">Tocá un vehículo para ver el detalle o cobrarlo.</div>

          {/* Celular: fichas grandes con patente, importe y estado */}
          <div className="ld-fichas" role="group" aria-label="Vehículos en playa">
            {porIngreso.map((t) => {
              const e = est.get(t.id)!;
              const c = calcularCobro(t.ingresoEn, t.estado === 'pagado' && t.pagadoEn ? t.pagadoEn : ahora, t.precioHora, config);
              const p = prox.get(t.id);
              const seg = Math.max(0, Math.round(((t.salidaLimiteEn ?? ahora) - ahora) / 1000));
              const estado =
                e === 'pag' ? `sale en ${Math.floor(seg / 60)}:${String(seg % 60).padStart(2, '0')}`
                : e === 'exc' ? 'excedió la salida'
                : c.estadia ? 'tope'
                : p && p.en <= 10 ? `sube en ${p.en}'`
                : dur(c.minutos);
              return (
                <button type="button" key={t.id} onClick={() => abrir(t.id)}
                  className={`ld-ficha ${c.estadia && e === 'sin' ? 'tope' : e} ${p && p.en <= 10 ? 'sube' : ''} ${coincide(t) ? '' : 'dim'}`}
                  aria-label={`${formatearPatente(t.patente)}, ${fmtPesos(t.estado === 'pagado' ? (t.monto ?? c.monto) : c.monto)}, ${estado}`}>
                  <Patente p={t.patente} size="sm" />
                  <span className="m num">{fmtPesos(t.estado === 'pagado' ? (t.monto ?? c.monto) : c.monto)}</span>
                  <span className="e">{estado}</span>
                </button>
              );
            })}
            {libres > 0 && <span className="ld-ficha libre">+{libres}<small>libres</small></span>}
          </div>

          <div className="ld-lugares" role="group" aria-label="Lugares de la playa">
            {Array.from({ length: Math.max(cap, ocup) }, (_, i) => {
              const t = porIngreso[i];
              const e0 = sinTicket[i - porIngreso.length];
              if (!t && e0)
                return (
                  <a key={`a${e0.id}`} href="/abonados" className="ld-slot abo" title={`${e0.patente} · ${e0.tipo === 'exento' ? 'sin cargo' : 'abonado'} ${e0.nombre}`} aria-label={`${formatearPatente(e0.patente)}, ${e0.tipo === 'exento' ? 'sin cargo' : 'abonado'}`}>
                    <Icono n="id" /><span className="sp">{e0.patente}</span>
                  </a>
                );
              if (!t) return <span key={`l${i}`} className="ld-slot libre" aria-hidden="true" />;
              const e = est.get(t.id)!;
              const tope = e === 'sin' && calcularCobro(t.ingresoEn, ahora, t.precioHora, config).estadia;
              return (
                <button type="button" key={t.id} onClick={() => abrir(t.id)} onMouseMove={mover(t.id)} onMouseLeave={salir}
                  className={`ld-slot ${tope ? 'tope' : e} ${hov === t.id ? 'hl' : ''} ${coincide(t) ? '' : 'dim'}`} aria-label={`${formatearPatente(t.patente)}, ticket ${t.id}`}>
                  <Icono n="car" /><span className="sp">{t.patente}</span>
                </button>
              );
            })}
            {libres > 0 && <span className="ld-libres" style={{ gridColumn: `span ${ocup % 7 ? 7 - (ocup % 7) : 7}` }}>+{libres} libres</span>}
          </div>
          <div className="ld-leyenda">
            <span><i className="bg-brand" />Sin pagar {conteo.sin}</span>
            <span><i className="bg-ok" />Pagó, por salir {porIngreso.filter((t) => est.get(t.id) === 'pag').length}</span>
            <span><i className="bg-danger" />Excedió la salida {porIngreso.filter((t) => est.get(t.id) === 'exc').length}</span>
            {sinTicket.length > 0 && <span><i className="abo" />Abonados y sin cargo {sinTicket.length}</span>}
            <span><i className="libre" />Libres {libres}</span>
          </div>
        </div>
        <div className="ld-insight">
          <div className="label">Próxima hora</div>
          <div className="font-display num text-2xl font-semibold mt-0.5">+{fmtPesos(proyeccion)}</div>
          <div className="text-xs text-muted">{suben ? `si nadie sale, ${suben} vehículo${suben > 1 ? 's suben' : ' sube'} de importe` : 'ningún importe sube en la próxima hora'}</div>
        </div>
        <div className="flex-1" />
        <div className="ld-filtros" role="tablist" aria-label="Filtrar vehículos">
          {([['todos', 'Todos', ''], ['sin', 'Sin pagar', 'bg-brand'], ['pag', 'Pagados', 'bg-ok'], ['sube', 'Suben pronto', 'bg-warn']] as [Filtro, string, string][]).map(([k, l, punto]) => (
            <button type="button" role="tab" key={k} aria-selected={filtro === k} onClick={() => setFiltro(k)} className={filtro === k ? 'on' : ''}>
              {punto && <i className={`punto ${punto}`} aria-hidden="true" />}{l}<b>{conteo[k]}</b>
            </button>
          ))}
        </div>
      </div>

      {porIngreso.length === 0 ? (
        <div className="px-5 py-8 text-sm text-muted">La playa está vacía.</div>
      ) : (
        <div className="ld-tl">
          <div className="ld-eje" aria-hidden="true">
            <span />
            <span className="ld-track">
              {horas.filter((t) => Math.abs(X(t) - X(ahora)) > 5).map((t) => <span key={t} className="ld-hora" style={{ left: `${X(t)}%` }}>{hhmm(t)}</span>)}
              <span className="ld-ahora-tag" style={{ left: `${X(ahora)}%` }}>{hhmm(ahora)}</span>
            </span>
            <span />
          </div>
          <div className="relative">
            {lista.length === 0 && <div className="px-5 py-6 text-sm text-muted">No hay vehículos en este filtro.</div>}
            {lista.map((t) => {
              const e = est.get(t.id)!;
              const fin = t.estado === 'pagado' && t.pagadoEn ? t.pagadoEn : ahora;
              const c = calcularCobro(t.ingresoEn, fin, t.precioHora, config);
              const p = prox.get(t.id);
              const cortes = [Math.max(t.ingresoEn, t0), ...(tramos.get(t.id) ?? [])];
              const monto = t.estado === 'pagado' ? (t.monto ?? c.monto) : c.monto;
              let sub;
              if (e === 'pag') {
                const s = Math.max(0, Math.round(((t.salidaLimiteEn ?? ahora) - ahora) / 1000));
                sub = <span className="s ok"><Icono n="walk" className="w-3 h-3 inline -mt-0.5" /> Pagó · sale en {Math.floor(s / 60)}:{String(s % 60).padStart(2, '0')}</span>;
              } else if (e === 'exc') sub = <span className="s danger">Excedió {Math.max(1, Math.floor((ahora - (t.salidaLimiteEn ?? ahora)) / MIN))} min</span>;
              else if (c.estadia) sub = <span className="s">Tope de estadía</span>;
              else if (p && p.en <= 10) sub = <span className="s warn">Sube en {p.en} min</span>;
              else sub = <span className="s">{dur(c.minutos)}</span>;
              return (
                <button type="button" key={t.id} onClick={() => abrir(t.id)} onMouseMove={mover(t.id)} onMouseLeave={salir}
                  className={`ld-fila ${hov === t.id ? 'hl' : ''}`} aria-label={`${formatearPatente(t.patente)}, ${fmtPesos(monto)}`}>
                  <span className="pl"><Patente p={t.patente} size="sm" /></span>
                  <span className="ld-track">
                    {horas.map((h) => <span key={h} className="ld-grilla" style={{ left: `${X(h)}%` }} />)}
                    <span className={`ld-barra ${e} ${c.estadia && t.estado !== 'pagado' ? 'tope' : ''}`} style={{ left: `${X(cortes[0])}%`, width: `${X(fin) - X(cortes[0])}%` }}>
                      {cortes.map((ini, i) => <i key={ini} style={{ flexGrow: Math.max((cortes[i + 1] ?? fin) - ini, 30_000) }} />)}
                    </span>
                    {t.estado === 'pagado' && t.pagadoEn && t.salidaLimiteEn && (
                      <span className={`ld-ventana ${e === 'exc' ? 'exc' : ''}`} style={{ left: `${X(t.pagadoEn)}%`, width: `${X(e === 'exc' ? ahora : t.salidaLimiteEn) - X(t.pagadoEn)}%` }} />
                    )}
                    {p && p.en <= 30 && <span className="ld-prox" style={{ left: `${X(ahora + p.en * MIN)}%` }}><span>+{fmtPesos(p.suma)}</span></span>}
                    {t.origen === 'camara' && t.ingresoEn >= t0 && <span className="ld-cam" style={{ left: `${X(t.ingresoEn)}%` }} title="Ingresó por cámara"><Icono n="camera" /></span>}
                  </span>
                  <span className="ld-monto"><span className="v num">{fmtPesos(monto)}</span>{sub}</span>
                </button>
              );
            })}
            <div className="ld-fila ld-capa" aria-hidden="true"><span /><span className="ld-track"><span className="ld-ahora" style={{ left: `${X(ahora)}%` }} /></span><span /></div>
          </div>
        </div>
      )}

      <div className="ld-pie">
        <span><span className="ld-muestra"><i /><i /><i /></span>Cada tramo es una fracción cobrada; el último es la que corre ahora</span>
        <span><span className="ld-rombo" />Cuándo sube y cuánto</span>
        <span><span className="ld-muestra rayas" />Pagó · tiempo para salir</span>
      </div>

      {tip && tipTicket && (() => {
        const t = tipTicket;
        const c = calcularCobro(t.ingresoEn, t.estado === 'pagado' && t.pagadoEn ? t.pagadoEn : ahora, t.precioHora, config);
        const p = prox.get(t.id);
        return (
          <div className="ld-tip" style={{ left: Math.min(tip.x + 16, window.innerWidth - 260), top: Math.min(tip.y + 16, window.innerHeight - 170) }} role="tooltip">
            <div className="font-semibold mb-1">{formatearPatente(t.patente)} · Ticket N° {t.id}</div>
            <div className="r"><span className="k">Ingreso</span><span>{hhmm(t.ingresoEn)}{t.origen === 'camara' ? ' · cámara' : ''}</span></div>
            <div className="r"><span className="k">Tiempo</span><span>{dur(calcularCobro(t.ingresoEn, ahora, t.precioHora, config).minutos)}</span></div>
            <div className="r"><span className="k">{t.estado === 'pagado' ? 'Pagó' : 'Debe ahora'}</span><span>{fmtPesos(t.estado === 'pagado' ? (t.monto ?? c.monto) : c.monto)}</span></div>
            {p && <div className="r"><span className="k">A las {hhmm(ahora + p.en * MIN)}</span><span className="text-accent">{fmtPesos(p.monto)}</span></div>}
            {c.estadia && t.estado !== 'pagado' && <div className="r"><span className="k">Llegó al tope</span><span>no sube más</span></div>}
            <div className="mt-1.5 text-navmuted">Tocá para ver el cobro</div>
          </div>
        );
      })()}
    </section>
  );
}
