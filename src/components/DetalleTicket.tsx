import { useState, type SubmitEvent } from 'react';
import { actions } from 'astro:actions';
import { vencido } from '../lib/caja';
import { dur, durCorta, fmtPesos, hhmm, hhmmss, type Medio } from '../lib/formato';
import { normalizarPatente, patenteValida } from '../lib/patente';
import { calcularCobro } from '../lib/tarifa';
import type { Panel, Ticket } from '../lib/tipos';
import { $hoja, $seleccion, avisar, ejecutar, imprimir } from './store';
import { Aviso, B, Chip, Opciones, Patente, inputCls } from './ui/base';
import { Icono } from './ui/Icono';
import { CuentaSalida, Medidor } from './ui/Medidor';
import { FotoSimulada } from './tickets/Impresos';

const MEDIOS: { v: Medio; titulo: string; icono: 'cash' | 'card' | 'transfer' }[] = [
  { v: 'efectivo', titulo: 'Efectivo', icono: 'cash' },
  { v: 'tarjeta', titulo: 'Tarjeta', icono: 'card' },
  { v: 'transferencia', titulo: 'Transf.', icono: 'transfer' },
];

/**
 * Corregir la patente: destacado (con la foto y lo que leyó la cámara) si es un ticket sin patente
 * o con lectura dudosa; si no, un link discreto para un error de carga.
 */
function CorregirPatente({ t, demo }: { t: Ticket; demo: boolean }) {
  const [abierto, setAbierto] = useState(t.patenteARevisar);
  const [patente, setPatente] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [sinFoto, setSinFoto] = useState(false);
  const valida = patenteValida(normalizarPatente(patente));

  async function guardar(e: SubmitEvent) {
    e.preventDefault();
    setEnviando(true);
    const r = await ejecutar(actions.corregirPatente({ ticketId: t.id, patente }));
    setEnviando(false);
    if (!r) return;
    if (r.convertido) {
      avisar(`${normalizarPatente(patente)} es ${r.convertido}: el ticket N° ${t.id} se anuló y sigue sin cargo desde la misma hora`);
      $hoja.set(null);
    } else avisar(`Patente corregida: ${normalizarPatente(patente)}`);
    setPatente('');
    setAbierto(false);
  }

  if (!abierto)
    return (
      <button type="button" onClick={() => setAbierto(true)} className="text-sm text-muted underline mb-3">
        Corregir patente
      </button>
    );
  return (
    <form onSubmit={guardar} className={`rounded-2xl p-4 mb-4 ${t.patenteARevisar ? 'bg-warnsoft' : 'bg-surface2'}`}>
      {t.patenteARevisar && (
        <div className="flex items-start gap-2 text-warn font-semibold mb-2">
          <Icono n="alert" className="w-5 h-5 shrink-0" />
          <span>
            Revisar patente{t.patenteLeida ? `: la cámara leyó "${t.patenteLeida}"` : ': la cámara no la pudo leer o el auto no tiene'}
          </span>
        </div>
      )}
      {t.fotoUrl && !sinFoto && (
        <a href={t.fotoUrl} target="_blank" rel="noopener noreferrer" className="block mb-3" aria-label="Ver la foto de la cámara en grande">
          <img src={t.fotoUrl} alt={`Foto de la cámara del ticket N° ${t.id}`} className="w-full max-h-48 object-contain rounded-xl bg-black" onError={() => setSinFoto(true)} />
        </a>
      )}
      {!t.fotoUrl && demo && t.patenteARevisar && t.origen === 'camara' && (
        <figure className="mb-3 rounded-xl overflow-hidden border border-line bg-white">
          <FotoSimulada patente={t.patenteLeida ?? ''} en={t.ingresoEn} />
          <figcaption className="text-xs text-muted px-2 py-1">Foto simulada de la demo: con la cámara real se ve la foto de la lectura.</figcaption>
        </figure>
      )}
      {t.fotoUrl && sinFoto && <p className="text-xs text-muted mb-2">La foto todavía no llegó desde la cabina (tarda unos segundos) o ya no está disponible.</p>}
      <label className="flex flex-col gap-1.5">
        <span className="text-sm font-medium">Patente correcta</span>
        <div className="flex gap-2">
          <input value={patente} onChange={(e) => setPatente(e.target.value)} className={`${inputCls} flex-1 font-plate uppercase tracking-wider`} placeholder="AB123CD" autoCapitalize="characters" autoComplete="off" maxLength={12} required />
          <button disabled={enviando || !valida} className={B.primary}>Corregir</button>
        </div>
      </label>
      <p className="text-xs text-muted mt-2">Queda registrado quién la corrigió. Si es un abonado o un sin cargo, el ticket se anula solo.</p>
      {!t.patenteARevisar && <button type="button" onClick={() => setAbierto(false)} className="text-sm text-muted underline mt-2">Cancelar</button>}
    </form>
  );
}

export function DetalleTicket({ t, panel, ahora, onCerrar }: { t: Ticket; panel: Panel; ahora: number; onCerrar: () => void }) {
  const [medio, setMedio] = useState<Medio>('efectivo');
  const [enviando, setEnviando] = useState(false);
  const esAdmin = panel.usuario.rol === 'admin';
  const precio = panel.tarifas.find((x) => x.id === t.tarifaId)?.precioHora ?? t.precioHora;

  const cabecera = (
    <div className="flex items-start gap-3 mb-4">
      <div className="flex-1 min-w-0 flex flex-col gap-2">
        <Patente p={t.patente} size="lg" />
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted">
          Ticket N° {t.id} · {t.tarifa} {fmtPesos(precio)}/h
          {t.origen === 'camara' && <Chip tono="brand" icono="camera">cámara</Chip>}
        </div>
      </div>
      <button type="button" onClick={onCerrar} className={`${B.ghost} -mr-2 -mt-1`} aria-label="Cerrar">
        <Icono n="x" />
      </button>
    </div>
  );

  async function cobrar(saleYa: boolean) {
    setEnviando(true);
    const r = await ejecutar(actions.cobrar({ ticketId: t.id, medio, saleYa }));
    setEnviando(false);
    if (!r) return;
    avisar(`Cobrado ${fmtPesos(r.ticket.monto ?? 0)} · ${r.ticket.patente}${saleYa ? '' : ' · esperando salida'}`);
    $seleccion.set(saleYa ? null : t.id);
    $hoja.set({ tipo: 'comprobante', titulo: 'Cobro registrado', sub: `${fmtPesos(r.ticket.monto ?? 0)} · ${r.ticket.medio}`, doc: { tipo: 'cobro', ticket: r.ticket } });
    // En la PC de la cabina el comprobante sale directo por la térmica (como el ticket de ingreso)
    if (window.matchMedia('(min-width: 1024px)').matches) imprimir({ tipo: 'cobro', ticket: r.ticket });
  }

  async function salida() {
    setEnviando(true);
    const r = await ejecutar(actions.confirmarSalida({ ticketId: t.id }));
    setEnviando(false);
    if (!r) return;
    avisar(`Salida de ${t.patente} registrada`);
    $seleccion.set(null);
    $hoja.set(null);
  }

  if (t.estado === 'pagado') {
    const venc = vencido(t, ahora);
    const seg = Math.max(0, Math.round(((t.salidaLimiteEn ?? 0) - ahora) / 1000));
    return (
      <div>
        {cabecera}
        <CorregirPatente key={`${t.id}-${t.patente}`} t={t} demo={panel.demo} />
        <div className={`rounded-2xl p-4 mb-4 ${venc ? 'bg-dangersoft text-danger' : 'bg-oksoft text-ok'}`}>
          <div className="flex items-center gap-2 font-semibold">
            <Icono n={venc ? 'alert' : 'walk'} />
            <span className="flex-1">{venc ? 'Superó el tiempo para salir' : 'Pagó a pie, esperando que salga'}</span>
            {!venc && <span className="font-display text-2xl num">{Math.floor(seg / 60)}:{String(seg % 60).padStart(2, '0')}</span>}
          </div>
          <div className="text-sm mt-1 mb-3 num">
            {venc
              ? `Límite ${hhmm(t.salidaLimiteEn!)}. Pasaron ${dur(Math.floor((ahora - (t.pagadoEn ?? ahora)) / 60_000))} desde el pago.`
              : `Tiene hasta las ${hhmm(t.salidaLimiteEn!)}.`}
          </div>
          <CuentaSalida t={t} ahora={ahora} ventanaMin={panel.config.ventanaSalidaMin} />
        </div>
        <dl className="grid grid-cols-2 gap-3 text-sm mb-5">
          <div><dt className="text-muted">Pagó</dt><dd className="font-semibold num">{fmtPesos(t.monto ?? 0)} · {t.medio}</dd></div>
          <div><dt className="text-muted">Hora de pago</dt><dd className="font-semibold num">{t.pagadoEn ? hhmmss(t.pagadoEn) : '—'}</dd></div>
        </dl>
        <div className="grid gap-2">
          <button type="button" disabled={enviando} onClick={salida} className={`${B.ok} py-3.5`}><Icono n="out" />Confirmar salida</button>
          <button type="button" onClick={() => imprimir({ tipo: 'cobro', ticket: t })} className={B.soft}><Icono n="printer" />Reimprimir comprobante</button>
        </div>
      </div>
    );
  }

  const r = calcularCobro(t.ingresoEn, ahora, precio, panel.config);
  return (
    <div>
      {cabecera}
      <CorregirPatente key={`${t.id}-${t.patente}`} t={t} demo={panel.demo} />
      <div className="grid grid-cols-3 rounded-2xl bg-surface2 divide-x divide-line text-center mb-4">
        <div className="p-3"><div className="text-xs text-muted">Ingreso</div><div className="font-semibold num">{hhmm(t.ingresoEn)}</div></div>
        <div className="p-3"><div className="text-xs text-muted">Ahora</div><div className="font-semibold num">{hhmm(ahora)}</div></div>
        <div className="p-3"><div className="text-xs text-muted">Tiempo</div><div className="font-semibold num">{durCorta(r.minutos)}</div></div>
      </div>
      <div className="mb-4"><Medidor t={{ ...t, precioHora: precio }} ahora={ahora} reglas={panel.config} grande /></div>
      <ul className="text-sm text-muted flex flex-col gap-1 mb-2">
        {r.detalle.map((d) => (
          <li key={d} className="flex gap-2"><Icono n="check" className="w-4 h-4 text-ok mt-0.5" /><span>{d}</span></li>
        ))}
      </ul>
      <div className="flex items-end justify-between border-t border-line pt-4 mt-3 mb-5">
        <div>
          <div className="label">Total a cobrar</div>
          <div className="text-xs text-muted num">{r.horas.toFixed(1).replace('.', ',')} h cobradas</div>
        </div>
        <div className="font-display text-4xl font-semibold num">{fmtPesos(r.monto)}</div>
      </div>
      {panel.caja ? (
        <>
          <div className="label mb-2">Medio de pago</div>
          <div className="mb-4"><Opciones nombre={`medio-${t.id}`} valor={medio} onChange={setMedio} opciones={MEDIOS} /></div>
          <div className="grid gap-2">
            <button type="button" disabled={enviando} onClick={() => cobrar(true)} className={`${B.ok} py-4 text-lg`}>
              <Icono n="check" />Cobrar {fmtPesos(r.monto)} y dar salida
            </button>
            <button type="button" disabled={enviando} onClick={() => cobrar(false)} className={B.soft}>
              <Icono n="walk" />Cobro a pie · sale en {panel.config.ventanaSalidaMin} min
            </button>
            <div className={`grid ${esAdmin ? 'grid-cols-2' : ''} gap-2`}>
              <button type="button" onClick={() => imprimir({ tipo: 'ingreso', ticket: t })} className={`${B.ghost} border border-line`}>
                <Icono n="printer" className="w-4 h-4" />Reimprimir
              </button>
              {esAdmin && (
                <button type="button" onClick={() => $hoja.set({ tipo: 'anular', id: t.id })} className={`${B.ghost} border border-line text-danger`}>
                  <Icono n="x" className="w-4 h-4" />Anular
                </button>
              )}
            </div>
          </div>
        </>
      ) : (
        <Aviso tono="warn" icono="lock" accion={<a href="/caja" className="font-semibold underline">Ir a caja</a>}>
          Para cobrar hay que abrir la caja.
        </Aviso>
      )}
      <button type="button" onClick={() => $hoja.set({ tipo: 'sinCargo', patente: t.patente, ticketId: t.id })} className={`${B.soft} w-full mt-2`}>
        <Icono n="id" className="w-4 h-4" />No paga: pasa a sin cargo
      </button>
      {/* El operador no anula: lo deja para que el dueño lo confirme. El dueño usa "Anular" directamente. */}
      {!esAdmin && (
        <button type="button" onClick={() => $hoja.set({ tipo: 'revisar', id: t.id, patente: t.patente })} className={`${B.ghost} border border-line text-danger w-full mt-2`}>
          <Icono n="alert" className="w-4 h-4" />Se fue sin pagar o lectura errónea
        </button>
      )}
    </div>
  );
}
