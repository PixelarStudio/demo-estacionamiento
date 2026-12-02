import { useState, type ReactNode } from 'react';
import { actions } from 'astro:actions';
import { ocupados } from '../../lib/abonos';
import { vencido, esperadoEfectivo } from '../../lib/caja';
import { dur, fmtPesos, hhmm } from '../../lib/formato';
import { TEXTO_REVISAR, type Panel, type Sugerencia } from '../../lib/tipos';
import { $hoja, avisar, ejecutar, useAhora, usePanel } from '../store';
import { Aviso, B, Patente, card } from '../ui/base';
import { Icono, type NombreIcono } from '../ui/Icono';
import { Carriles } from './Carriles';
import { LineaDelDia } from './LineaDelDia';

const abrir = (id: number) => $hoja.set({ tipo: 'ticket', id });

/** La cabina confirma (o descarta) que la salida leída es la de ese auto. */
function ResolverSugerencia({ s }: { s: Sugerencia }) {
  const [enviando, setEnviando] = useState(false);
  async function decidir(decision: 'confirmar' | 'descartar') {
    setEnviando(true);
    const r = await ejecutar(actions.resolverSugerencia({ eventoId: s.eventoId, decision }));
    setEnviando(false);
    if (r) avisar(r.mensaje, decision === 'confirmar' && s.estado !== 'en_playa' ? 'ok' : 'warn');
  }
  return (
    <span className="flex flex-wrap gap-x-3 gap-y-1">
      {s.fotoUrl && <a href={s.fotoUrl} target="_blank" rel="noopener noreferrer" className="font-semibold underline">Foto</a>}
      <button type="button" disabled={enviando} onClick={() => decidir('confirmar')} className="font-semibold underline">Sí, es {s.patente}</button>
      <button type="button" disabled={enviando} onClick={() => decidir('descartar')} className="font-semibold underline">No es</button>
    </span>
  );
}

/** El dueño decide sobre un ticket marcado "se fue sin pagar" / "lectura errónea". */
function ResolverRevision({ id }: { id: number }) {
  const [enviando, setEnviando] = useState(false);
  async function decidir(decision: 'confirmar' | 'reabrir') {
    setEnviando(true);
    const r = await ejecutar(actions.resolverRevision({ ticketId: id, decision }));
    setEnviando(false);
    if (r) avisar(decision === 'confirmar' ? `Ticket N° ${id} anulado` : `Ticket N° ${id} volvió a la playa`, decision === 'confirmar' ? 'warn' : 'ok');
  }
  return (
    <span className="flex flex-wrap gap-x-3 gap-y-1">
      <button type="button" disabled={enviando} onClick={() => decidir('confirmar')} className="font-semibold underline">Confirmar</button>
      <button type="button" disabled={enviando} onClick={() => decidir('reabrir')} className="font-semibold underline">Volver a la playa</button>
    </span>
  );
}

export default function Inicio({ inicial }: { inicial: Panel }) {
  const panel = usePanel(inicial);
  const ahora = useAhora(inicial.ahora);
  const { config, enPlaya, caja, hoy } = panel;
  const ocup = ocupados(panel);
  const vencidosAdentro = panel.abonadosEnPlaya.filter((e) => e.conCuotaVencida);

  // Solo lo que pide una acción: lo demás ya se ve en la línea del día
  const alertas: { tono: 'warn' | 'danger'; icono: NombreIcono; texto: string; accion?: ReactNode }[] = [];
  if (!caja) alertas.push({ tono: 'warn', icono: 'lock', texto: 'La caja está cerrada. Abrila para poder cobrar.', accion: <a href="/caja" className="font-semibold underline">Abrir caja</a> });
  for (const t of enPlaya.filter((t) => vencido(t, ahora)))
    alertas.push({ tono: 'danger', icono: 'alert', texto: `${t.patente} pagó a las ${hhmm(t.pagadoEn!)} y no salió en los ${config.ventanaSalidaMin} min.`, accion: <button type="button" onClick={() => abrir(t.id)} className="font-semibold underline">Revisar</button> });
  for (const e of vencidosAdentro)
    alertas.push({ tono: 'warn', icono: 'id', texto: `Abonado ${e.nombre} (${e.patente}) entró con la cuota vencida.`, accion: <button type="button" onClick={() => $hoja.set({ tipo: 'cuota', id: e.abonadoId })} className="font-semibold underline">Cobrar</button> });
  // Patente no legible o auto sin patente: corregirla con la foto
  for (const t of enPlaya.filter((t) => t.patenteARevisar))
    alertas.push({
      tono: 'warn',
      icono: 'camera',
      texto: `Ticket N° ${t.id} sin patente${t.patenteLeida ? ` (la cámara leyó "${t.patenteLeida}")` : ''} · entró ${hhmm(t.ingresoEn)}. Revisar con la foto y corregir.`,
      accion: <button type="button" onClick={() => abrir(t.id)} className="font-semibold underline">Revisar</button>,
    });
  // Salida con patente parecida a la de un auto de la playa
  for (const s of panel.sugerencias)
    alertas.push({
      tono: 'danger',
      icono: 'camera',
      texto: `Salida ${hhmm(s.recibidoEn)}: la cámara leyó "${s.leida}". ¿Es ${s.patente} (ticket N° ${s.ticketId}${s.estado === 'pagado' ? ', pagado' : s.estado === 'en_playa' ? ', sin pagar' : ''})?`,
      accion: <ResolverSugerencia s={s} />,
    });
  // Tickets que el operador sacó de la playa: solo el dueño decide si se anulan o vuelven a la playa
  const admin = panel.usuario.rol === 'admin';
  for (const r of panel.paraRevisar)
    alertas.push({
      tono: 'warn',
      icono: 'alert',
      texto: `${r.patente} · ${TEXTO_REVISAR[r.motivo]}${r.motivo === 'sin_pagar' ? ` (debía ${fmtPesos(r.debia)})` : ''}${r.nota ? ` · "${r.nota}"` : ''} · marcó ${r.por} a las ${hhmm(r.en)}.${admin ? '' : ' Espera la decisión del dueño.'}`,
      accion: admin ? <ResolverRevision id={r.ticketId} /> : undefined,
    });
  if (ocup >= config.capacidad) alertas.push({ tono: 'danger', icono: 'alert', texto: 'La playa está completa.' });
  for (const e of panel.eventos.slice(0, 3).filter((e) => e.alerta && ahora - e.recibidoEn < 3_600_000))
    alertas.push({ tono: 'danger', icono: 'camera', texto: `Cámara de ${e.camara}: ${e.patente || 'sin lectura'} · ${e.mensaje}`, accion: <a href="/camaras" className="font-semibold underline">Ver</a> });

  const icAct = { in: ['in', 'text-brand bg-brandsoft'], pay: ['cash', 'text-ok bg-oksoft'], out: ['out', 'text-muted bg-surface2'] } as const;
  const efectivo = caja ? caja.movimientos.filter((m) => m.tipo === 'cobro' && m.medio === 'efectivo').reduce((s, m) => s + m.monto, 0) : 0;
  const metricas: [string, ReactNode, string][] = [
    ['Recaudado hoy', fmtPesos(hoy.recaudado), `${hoy.cobros} cobro${hoy.cobros === 1 ? '' : 's'}${hoy.recaudado && caja ? ` · ${Math.round((efectivo / hoy.recaudado) * 100)}% efectivo` : ''}`],
    ['Ingresos hoy', hoy.ingresos, `${ocup} siguen en playa`],
    ['Estadía promedio', hoy.promedioMin ? dur(hoy.promedioMin) : '—', 'de los que ya salieron'],
    ['Efectivo en caja', caja ? fmtPesos(esperadoEfectivo(caja)) : '—', caja ? `caja #${caja.id} · desde ${hhmm(caja.abiertaEn)}` : 'caja cerrada'],
  ];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex-1 min-w-0">
          <div className="font-display text-2xl sm:text-[26px] font-semibold">Hola, {panel.usuario.nombre.split(' ')[0]}</div>
          <div className="text-sm text-muted">{ocup ? `${ocup} vehículo${ocup > 1 ? 's' : ''} en la playa` : 'La playa está vacía'}</div>
        </div>
        <div className="hidden sm:flex gap-2">
          <button type="button" onClick={() => $hoja.set({ tipo: 'buscar' })} className={B.soft}><Icono n="search" />Cobrar</button>
          <a href="/ingreso" className={B.primary}><Icono n="plus" />Nuevo ingreso</a>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:hidden gap-2">
        <a href="/ingreso" className={`${B.primary} py-4`}><Icono n="plus" />Ingreso</a>
        <button type="button" onClick={() => $hoja.set({ tipo: 'buscar' })} className={`${B.ok} py-4`}><Icono n="wallet" />Cobrar</button>
      </div>

      {alertas.length > 0 && (
        <div className="flex flex-col gap-2">
          {alertas.map((a, i) => <Aviso key={i} tono={a.tono} icono={a.icono} accion={a.accion}>{a.texto}</Aviso>)}
        </div>
      )}

      {/* En el celular, lo principal (la playa) va antes que las cámaras */}
      <div className="order-1 sm:order-none"><Carriles panel={panel} ahora={ahora} /></div>
      <LineaDelDia panel={panel} ahora={ahora} />

      <div className="order-2 sm:order-none grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <section className={`${card} grid grid-cols-2`} aria-label="Números del día">
          {metricas.map(([l, v, s], i) => (
            <div key={l} className={`p-4 sm:p-5 min-w-0 ${i % 2 === 0 ? 'border-r border-line' : ''} ${i < 2 ? 'border-b border-line' : ''}`}>
              <div className="label">{l}</div>
              <div className="font-display text-xl sm:text-2xl font-semibold num mt-1 truncate">{v}</div>
              <div className="text-xs text-muted truncate">{s}</div>
            </div>
          ))}
        </section>
        <section className={card}>
          <div className="px-5 pt-4 pb-2"><h2 className="font-display font-semibold">Actividad reciente</h2></div>
          <div className="pb-2">
            {panel.actividad.length ? (
              panel.actividad.slice(0, 6).map((a, i) => {
                const contenido = (
                  <>
                    <span className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${icAct[a.tipo][1]}`}><Icono n={icAct[a.tipo][0]} className="w-3.5 h-3.5" /></span>
                    <Patente p={a.patente} size="sm" />
                    <span className="flex-1 min-w-0 truncate text-muted">{a.texto}</span>
                    <span className="num text-muted">{hhmm(a.en)}</span>
                  </>
                );
                return a.abierto ? (
                  <button type="button" key={i} onClick={() => abrir(a.ticketId)} className="w-full px-5 py-2 flex items-center gap-3 text-left text-sm hover:bg-surface2">{contenido}</button>
                ) : (
                  <div key={i} className="px-5 py-2 flex items-center gap-3 text-sm">{contenido}</div>
                );
              })
            ) : (
              <div className="px-5 py-4 text-sm text-muted">Todavía no hubo movimiento hoy.</div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
