import { useRef, useState, type SubmitEvent } from 'react';
import { actions } from 'astro:actions';
import { fmtPesos, hhmm } from '../../lib/formato';
import { ocupados } from '../../lib/abonos';
import { esMercosur, normalizarPatente, patenteValida } from '../../lib/patente';
import type { Panel } from '../../lib/tipos';
import { $hoja, avisar, ejecutar, imprimir, useAhora, usePanel } from '../store';
import { B, Opciones, Patente, card } from '../ui/base';
import { Icono } from '../ui/Icono';

export default function Ingreso({ inicial }: { inicial: Panel }) {
  const panel = usePanel(inicial);
  const ahora = useAhora(inicial.ahora);
  const [patente, setPatente] = useState('');
  const [tarifaId, setTarifaId] = useState<number>(panel.tarifas[0]?.id ?? 0);
  const [conTicket, setConTicket] = useState(true);
  const [enviando, setEnviando] = useState(false);
  const ref = useRef<HTMLInputElement>(null);

  const p = normalizarPatente(patente);
  const valida = patenteValida(p);
  const pendiente = panel.pendientes.find((l) => l.patente === p);
  const duplicada = panel.enPlaya.some((t) => t.patente === p) || panel.abonadosEnPlaya.some((e) => e.patente === p) || !!pendiente;
  // Abonado o sin cargo vigente (un sin cargo terminado entra como cualquier auto)
  const abonado = valida ? panel.abonados.find((a) => a.activo && a.estado !== 'fin' && a.patentes.includes(p)) : undefined;
  const exento = abonado?.tipo === 'exento';
  // Si está vencido y el negocio cobra a los vencidos, entra con ticket común
  const entraConTicket = !abonado || (abonado.estado === 'vencido' && panel.config.abonoVencidoCobra);
  const estado = !p
    ? { cls: 'text-muted', txt: 'Formatos: AB 123 CD (Mercosur) o ABC 123 (anterior)', icono: null }
    : duplicada
      ? { cls: 'text-danger font-medium', txt: pendiente ? 'La cámara ya la leyó: elegí "Ticket" o "Sin cargo" en el aviso' : 'Esta patente ya está en la playa', icono: 'alert' as const }
      : exento
        ? { cls: 'text-brand font-medium', txt: `Sin cargo: ${abonado.nombre}${abonado.motivo ? ` · ${abonado.motivo}` : ''} · sin ticket`, icono: 'id' as const }
      : abonado
        ? {
            cls: abonado.estado === 'al_dia' ? 'text-ok font-medium' : abonado.estado === 'gracia' ? 'text-warn font-medium' : 'text-danger font-medium',
            txt: `Abonado: ${abonado.nombre} · ${abonado.estado === 'al_dia' ? 'al día' : abonado.estado === 'gracia' ? 'cuota en gracia' : 'cuota VENCIDA'}${entraConTicket ? ' · entra con ticket común' : ' · sin ticket'}`,
            icono: abonado.estado === 'al_dia' ? ('id' as const) : ('alert' as const),
          }
        : valida
          ? { cls: 'text-ok font-medium', txt: esMercosur(p) ? 'Patente Mercosur' : 'Patente formato anterior', icono: 'check' as const }
          : { cls: 'text-muted', txt: 'Seguí escribiendo…', icono: null };

  async function enviar(e: SubmitEvent) {
    e.preventDefault();
    if (!valida || duplicada) {
      avisar(duplicada ? `${p} ya está en la playa` : `"${p}" no es una patente válida. Usá AB123CD o ABC123.`, 'error');
      return;
    }
    setEnviando(true);
    const r = await ejecutar(actions.ingresar({ patente: p, tarifaId }));
    setEnviando(false);
    if (!r) return;
    setPatente('');
    if (r.sobreCapacidad) setTimeout(() => avisar(`Atención: la playa superó su capacidad (${panel.config.capacidad} lugares)`, 'warn'), 3900);
    if (!r.ticket) {
      // Abonado o sin cargo: queda registrado, sin ticket ni cobro
      const ab = r.abono!;
      avisar(
        `${ab.estadia.tipo === 'exento' ? 'Sin cargo' : 'Abonado'} ${ab.estadia.nombre} · ${ab.estadia.patente} ingresó${r.avisoAbono ? ` · ${r.avisoAbono}` : ''}`,
        ab.estado === 'al_dia' || ab.estado === 'exento' ? 'ok' : 'warn',
      );
      ref.current?.focus();
      return;
    }
    avisar(`Ingreso registrado: ${r.ticket.patente} · Ticket N° ${r.ticket.id}${r.avisoAbono ? ` · ${r.avisoAbono}` : ''}`, r.avisoAbono ? 'warn' : 'ok');
    if (conTicket) {
      $hoja.set({ tipo: 'comprobante', titulo: 'Ticket de ingreso', sub: `N° ${r.ticket.id} · ${r.ticket.patente}`, doc: { tipo: 'ingreso', ticket: r.ticket } });
      // En la PC de la cabina sale directo por la térmica; en el celular queda el botón "Imprimir"
      if (window.matchMedia('(min-width: 1024px)').matches) imprimir({ tipo: 'ingreso', ticket: r.ticket });
    } else ref.current?.focus();
  }

  /** Auto sin patente (o con la chapa ilegible): ticket con N° propio; la patente se corrige después. */
  async function sinPatente() {
    setEnviando(true);
    const r = await ejecutar(actions.ingresarSinPatente({ tarifaId }));
    setEnviando(false);
    if (!r) return;
    avisar(`Ingreso SIN PATENTE · Ticket N° ${r.ticket.id}. Se cobra por número; la patente se puede corregir después.`, 'warn');
    if (conTicket) {
      $hoja.set({ tipo: 'comprobante', titulo: 'Ticket de ingreso', sub: `N° ${r.ticket.id} · sin patente`, doc: { tipo: 'ingreso', ticket: r.ticket } });
      if (window.matchMedia('(min-width: 1024px)').matches) imprimir({ tipo: 'ingreso', ticket: r.ticket });
    }
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_380px] items-start max-w-5xl mx-auto">
      <form onSubmit={enviar} className={`${card} p-5 sm:p-6 flex flex-col gap-5`} noValidate>
        <div>
          <label htmlFor="patente" className="label">Patente</label>
          <div className="mt-2 rounded-2xl border-[3px] border-ink bg-white overflow-hidden focus-within:ring-4 focus-within:ring-brand/40">
            <div className="text-center text-white text-[10px] font-semibold tracking-[.2em] py-1" style={{ background: 'var(--plate-blue)' }} aria-hidden="true">REPÚBLICA ARGENTINA</div>
            <input
              id="patente"
              ref={ref}
              value={p}
              onChange={(e) => setPatente(e.target.value)}
              className="w-full text-center font-plate font-bold text-[40px] sm:text-5xl tracking-[.15em] uppercase py-3 bg-white text-[#111] placeholder:text-[#c5ccd6] focus:outline-none"
              placeholder="AB123CD"
              autoCapitalize="characters"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              maxLength={9}
              enterKeyHint="done"
              autoFocus
              aria-describedby="patente-ayuda"
            />
          </div>
          <div id="patente-ayuda" className={`mt-2 text-sm flex items-center gap-1.5 ${estado.cls}`} aria-live="polite">
            {estado.icono && <Icono n={estado.icono} className="w-4 h-4" />}
            {estado.txt}
          </div>
        </div>
        {panel.tarifas.length > 1 && (
          <div>
            <div className="label mb-2">Tarifa</div>
            <Opciones nombre="tarifa" valor={tarifaId} onChange={setTarifaId} opciones={panel.tarifas.map((t) => ({ v: t.id, titulo: t.codigo, sub: `${fmtPesos(t.precioHora)}/h` }))} />
          </div>
        )}
        <label className="flex items-center gap-3 text-sm">
          <input type="checkbox" checked={conTicket} onChange={(e) => setConTicket(e.target.checked)} className="w-5 h-5 accent-[var(--brand)]" />
          Imprimir ticket al confirmar
        </label>
        <div className="flex items-center gap-3 rounded-xl bg-surface2 px-4 py-3 text-sm">
          <Icono n={entraConTicket ? 'receipt' : 'id'} className="w-5 h-5 text-muted" />
          <div className="flex-1">{entraConTicket ? <>Ticket <b className="num">N° {panel.proximoTicket}</b></> : <>{exento ? 'Sin cargo' : 'Abonado'} · <b>sin ticket</b></>}</div>
          <Icono n="clock" className="w-5 h-5 text-muted" />
          <b className="num">{hhmm(ahora)}</b>
        </div>
        <button disabled={enviando} className={`${B.primary} w-full py-4 text-lg`}><Icono n="check" />Confirmar ingreso</button>
        {entraConTicket && (
          <button
            type="button"
            disabled={enviando || !valida || duplicada}
            onClick={() => $hoja.set({ tipo: 'sinCargo', patente: p })}
            className={`${B.ghost} w-full -mt-2`}
          >
            <Icono n="id" className="w-4 h-4" />No paga: entra sin cargo
          </button>
        )}
        <button type="button" disabled={enviando} onClick={sinPatente} className={`${B.ghost} w-full -mt-2 text-muted`}>
          <Icono n="receipt" className="w-4 h-4" />Auto sin patente o ilegible: ticket por número
        </button>
      </form>
      <section className={card}>
        <div className="px-5 pt-4 pb-2 flex items-center">
          <h2 className="font-display font-semibold flex-1">Últimos ingresos</h2>
          <span className="text-sm text-muted num">{ocupados(panel)}/{panel.config.capacidad}</span>
        </div>
        <div className="divide-y divide-line">
          {panel.ultimosIngresos.map((t) => (
            <div key={t.id} className="px-5 py-3 flex items-center gap-3">
              <Patente p={t.patente} size="sm" />
              <div className="flex-1 text-sm text-muted">N° {t.id}{t.origen === 'camara' ? ' · cámara' : ''}</div>
              <div className="text-sm num">{hhmm(t.ingresoEn)}</div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
