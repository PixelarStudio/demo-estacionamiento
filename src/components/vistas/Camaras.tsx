import { useState } from 'react';
import { actions } from 'astro:actions';
import { hhmmss } from '../../lib/formato';
import { normalizarPatente } from '../../lib/patente';
import type { Panel } from '../../lib/tipos';
import { $hoja, avisar, ejecutar, imprimir, usePanel } from '../store';
import { Aviso, B, Patente, card, inputCls } from '../ui/base';
import { Icono } from '../ui/Icono';

export default function Camaras({ inicial }: { inicial: Panel }) {
  const panel = usePanel(inicial);
  const [patIn, setPatIn] = useState('');
  const [patOut, setPatOut] = useState('');
  const [enviando, setEnviando] = useState(false);
  const ultimo = (cam: 'entrada' | 'salida') => panel.eventos.find((e) => e.camara === cam);

  async function simular(camara: 'entrada' | 'salida') {
    const patente = camara === 'entrada' ? normalizarPatente(patIn) : patOut || panel.enPlaya[0]?.patente;
    setEnviando(true);
    const r = await ejecutar(actions.simularCamara({ camara, patente: patente || undefined }));
    setEnviando(false);
    if (!r) return;
    const e = r.evento;
    avisar(`Cámara de ${camara}: ${e.patente} · ${e.mensaje}`, e.alerta ? 'warn' : 'ok');
    if (camara === 'entrada') {
      setPatIn('');
      const t = r.panel.enPlaya.find((x) => x.id === e.ticketId);
      if (t && !e.alerta && e.mensaje.startsWith('Ingreso')) {
        $hoja.set({ tipo: 'comprobante', titulo: 'Ticket impreso automáticamente', sub: `N° ${t.id} · ${t.patente}`, doc: { tipo: 'ingreso', ticket: t } });
        if (window.matchMedia('(min-width: 1024px)').matches) imprimir({ tipo: 'ingreso', ticket: t });
      }
    } else setPatOut('');
  }

  const [filtro, setFiltro] = useState<'todas' | 'alertas' | 'entrada' | 'salida'>('todas');
  const eventos = panel.eventos.filter((e) => filtro === 'todas' || (filtro === 'alertas' ? e.alerta : e.camara === filtro));
  const conteo = (cam: 'entrada' | 'salida') => ({ total: panel.eventos.filter((e) => e.camara === cam).length, alertas: panel.eventos.filter((e) => e.camara === cam && e.alerta).length });

  const carril = (cam: 'entrada' | 'salida') => {
    const e = ultimo(cam);
    const n = conteo(cam);
    return (
      <div className="p-4 sm:p-5 flex items-center gap-4">
        <span className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${cam === 'entrada' ? 'bg-brandsoft text-brand' : 'bg-oksoft text-ok'}`}><Icono n={cam === 'entrada' ? 'in' : 'out'} /></span>
        <div className="flex-1 min-w-0">
          <div className="flex flex-wrap items-center gap-x-2">
            <span className="label">Cámara {cam}{panel.demo ? ' · simulada' : ''}</span>
            <span className="text-xs text-muted num">{n.total} lectura{n.total === 1 ? '' : 's'}{n.alertas ? ` · ${n.alertas} alerta${n.alertas > 1 ? 's' : ''}` : ''}</span>
          </div>
          {e ? (
            <>
              <div className="flex items-center gap-2 mt-1.5">{e.patente ? <Patente p={e.patente} /> : <span className="font-semibold">Sin lectura</span>}<span className="text-sm text-muted num">{hhmmss(e.recibidoEn)}</span></div>
              <div className={`text-sm mt-1 truncate ${e.alerta ? 'text-danger font-medium' : 'text-muted'}`}>{e.mensaje}</div>
            </>
          ) : (
            <div className="text-sm text-muted mt-1.5">Sin lecturas todavía.</div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-4">
      {panel.demo ? (
        <Aviso tono="brand" icono="camera">
          <b>Simulación de las cámaras que leen patentes.</b> En la instalación real, la cámara de la entrada y la de la salida leen la patente y la mandan al sistema solas. Acá se prueba esa dinámica a mano.
        </Aviso>
      ) : (
        null
      )}
      <div className="grid gap-4 md:grid-cols-2">
        <div className={`${card} overflow-hidden`}>
          {carril('entrada')}
          {panel.demo && (
            <div className="px-4 pb-4 sm:px-5 sm:pb-5 flex flex-col gap-3 border-t border-line pt-4">
              <input value={patIn} onChange={(e) => setPatIn(normalizarPatente(e.target.value))} className={`${inputCls} font-plate uppercase tracking-wider`} placeholder="Patente leída (vacío = al azar)" autoCapitalize="characters" autoComplete="off" aria-label="Patente leída por la cámara de entrada" maxLength={9} />
              <button type="button" disabled={enviando} onClick={() => simular('entrada')} className={`${B.primary} w-full`}><Icono n="in" />Simular auto entrando</button>
            </div>
          )}
        </div>
        <div className={`${card} overflow-hidden`}>
          {carril('salida')}
          {panel.demo && (
            <div className="px-4 pb-4 sm:px-5 sm:pb-5 flex flex-col gap-3 border-t border-line pt-4">
              <select value={patOut} onChange={(e) => setPatOut(e.target.value)} className={`${inputCls} font-plate`} aria-label="Vehículo que sale">
                <option value="">Elegí el vehículo que sale…</option>
                {panel.enPlaya.map((t) => (
                  <option key={t.id} value={t.patente}>{t.patente} — {t.estado === 'pagado' ? 'pagado' : 'sin pagar'}</option>
                ))}
                <option value="ZZZ999">ZZZ999 — no registrada</option>
              </select>
              <button type="button" disabled={enviando || !patOut} onClick={() => simular('salida')} className={`${B.ok} w-full`}><Icono n="out" />Simular auto saliendo</button>
            </div>
          )}
        </div>
      </div>
      <section className={card}>
        <div className="px-5 pt-4 pb-3 flex flex-wrap items-center gap-3">
          <h2 className="font-display font-semibold flex-1">Lecturas</h2>
          <div className="ld-filtros" role="tablist" aria-label="Filtrar lecturas">
            {([['todas', 'Todas'], ['alertas', 'Alertas'], ['entrada', 'Entrada'], ['salida', 'Salida']] as const).map(([k, l]) => (
              <button type="button" role="tab" key={k} aria-selected={filtro === k} onClick={() => setFiltro(k)} className={filtro === k ? 'on' : ''}>
                {k === 'alertas' && <i className="punto bg-danger" aria-hidden="true" />}{l}<b>{k === 'todas' ? panel.eventos.length : k === 'alertas' ? panel.eventos.filter((e) => e.alerta).length : panel.eventos.filter((e) => e.camara === k).length}</b>
              </button>
            ))}
          </div>
        </div>
        <div className="divide-y divide-line border-t border-line">
          {eventos.length ? (
            eventos.map((e) => (
              <div key={e.id} className={`px-5 py-2.5 flex flex-wrap sm:flex-nowrap items-center gap-x-3 gap-y-1 text-sm ${e.alerta ? 'bg-dangersoft/60' : ''}`}>
                <span className="num text-muted w-16">{hhmmss(e.recibidoEn)}</span>
                <span className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${e.camara === 'entrada' ? 'bg-brandsoft text-brand' : 'bg-oksoft text-ok'}`} title={`Cámara ${e.camara}`}><Icono n={e.camara === 'entrada' ? 'in' : 'out'} className="w-3.5 h-3.5" /></span>
                {e.patente ? <Patente p={e.patente} size="sm" /> : <span className="text-xs font-semibold">Sin lectura</span>}
                <span className={`basis-full sm:basis-auto flex-1 min-w-0 ${e.alerta ? 'text-danger font-semibold' : 'text-muted'}`}>
                  {e.alerta && <Icono n="alert" className="w-4 h-4 inline -mt-0.5 mr-1" />}{e.mensaje}
                </span>
              </div>
            ))
          ) : (
            <div className="px-5 py-4 text-sm text-muted">{filtro === 'todas' ? 'Sin lecturas.' : 'Nada en este filtro.'}</div>
          )}
        </div>
      </section>
    </div>
  );
}
