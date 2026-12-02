/**
 * Isla global del panel: hojas (cobro, búsqueda, caja, menú), avisos e impresión.
 * Está en el layout, así cualquier pantalla puede abrir el cobro de un ticket.
 */
import { useEffect, useRef, useState, type SubmitEvent } from 'react';
import { createPortal } from 'react-dom';
import { useStore } from '@nanostores/react';
import { actions } from 'astro:actions';
import { esperadoEfectivo } from '../lib/caja';
import { dur, fmtPesos, type Medio } from '../lib/formato';
import { normalizarPatente } from '../lib/patente';
import { calcularCobro } from '../lib/tarifa';
import { TEXTO_REVISAR, type MotivoRevisar, type Panel } from '../lib/tipos';
import { DetalleTicket } from './DetalleTicket';
import { $avisos, $hoja, $imprimir, $panel, abrirTicket, avisar, ejecutar, imprimir, useAhora, usePanel, type Documento, type Hoja as TipoHoja } from './store';
import { TicketAbono, TicketCierre, TicketCobro, TicketIngreso } from './tickets/Impresos';
import { CobrarCuota, FormAbonado } from './Abonos';
import { Ficha } from './Ficha';
import { FormSinCargo, IngresosPorConfirmar, TicketsParaEntregar } from './SinCargo';
import { Aviso, B, Chip, Opciones, Patente, card, inputCls } from './ui/base';
import { EncabezadoHoja, Hoja } from './ui/Hoja';
import { Icono, type NombreIcono } from './ui/Icono';
import { alternarTema, esOscuro } from './tema';

export default function Overlays({ inicial }: { inicial: Panel }) {
  const panel = usePanel(inicial);
  const ahora = useAhora(inicial.ahora);
  const hoja = useStore($hoja);
  const cerrar = () => $hoja.set(null);

  // Botones estáticos del layout (Astro) abren hojas con un evento
  useEffect(() => {
    const abrir = (e: Event) => $hoja.set((e as CustomEvent<TipoHoja>).detail);
    window.addEventListener('abrir-hoja', abrir);
    return () => window.removeEventListener('abrir-hoja', abrir);
  }, []);

  // Lector de código de barras USB (opcional): "tipea" la patente del ticket muy rápido y un Enter.
  // Desde cualquier pantalla (sin un campo de texto activo) abre ese ticket para cobrarlo.
  useEffect(() => {
    let buffer = '';
    let ultima = 0;
    const tecla = (e: KeyboardEvent) => {
      const el = document.activeElement as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)) return;
      const ahoraMs = performance.now();
      if (ahoraMs - ultima > 80) buffer = ''; // una persona tipea más lento que un lector
      ultima = ahoraMs;
      if (e.key === 'Enter') {
        const leido = normalizarPatente(buffer);
        buffer = '';
        if (leido.length < 5) return;
        e.preventDefault();
        const p = $panel.get() ?? panel;
        const t = p.enPlaya.find((x) => x.patente === leido || String(x.id) === leido);
        if (t) abrirTicket(t.id);
        else avisar(`${leido}: no hay un ticket abierto con esa patente.`, 'warn');
        return;
      }
      if (e.key.length === 1) buffer += e.key;
    };
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, [panel]);

  // Si el ticket abierto ya no está en la playa (lo cerró otra persona), se cierra la hoja
  const ticketAbierto = hoja?.tipo === 'ticket' ? panel.enPlaya.find((t) => t.id === hoja.id) : undefined;
  useEffect(() => {
    if (hoja?.tipo === 'ticket' && !ticketAbierto) $hoja.set(null);
  }, [hoja, ticketAbierto]);

  return (
    <>
      <Hoja abierta={!!hoja} onCerrar={cerrar}>
        {hoja?.tipo === 'ticket' && ticketAbierto && <DetalleTicket key={ticketAbierto.id} t={ticketAbierto} panel={panel} ahora={ahora} onCerrar={cerrar} />}
        {hoja?.tipo === 'buscar' && <BuscarCobro panel={panel} ahora={ahora} onCerrar={cerrar} />}
        {hoja?.tipo === 'mas' && <MenuMas panel={panel} onCerrar={cerrar} />}
        {hoja?.tipo === 'anular' && <Anular id={hoja.id} onCerrar={cerrar} />}
        {hoja?.tipo === 'revisar' && <MarcarRevisar id={hoja.id} patente={hoja.patente} onCerrar={cerrar} />}
        {hoja?.tipo === 'movimiento' && <Movimiento mov={hoja.mov} onCerrar={cerrar} />}
        {hoja?.tipo === 'cerrarCaja' && <CerrarCaja panel={panel} onCerrar={cerrar} />}
        {hoja?.tipo === 'reiniciar' && <Reiniciar onCerrar={cerrar} />}
        {hoja?.tipo === 'abonado' && <FormAbonado key={hoja.id ?? 'nuevo'} panel={panel} id={hoja.id} onCerrar={cerrar} />}
        {hoja?.tipo === 'cuota' && <CobrarCuota key={hoja.id} panel={panel} id={hoja.id} ahora={ahora} onCerrar={cerrar} />}
        {hoja?.tipo === 'ficha' && <Ficha key={`${hoja.ticketId ?? ''}-${hoja.abonadoId ?? ''}`} panel={panel} ticketId={hoja.ticketId} abonadoId={hoja.abonadoId} onCerrar={cerrar} />}
        {hoja?.tipo === 'sinCargo' && <FormSinCargo key={`${hoja.patente}-${hoja.lecturaId ?? hoja.ticketId ?? 'm'}`} panel={panel} hoja={hoja} ahora={ahora} onCerrar={cerrar} />}
        {hoja?.tipo === 'comprobante' && (
          <div>
            <EncabezadoHoja titulo={hoja.titulo} sub={hoja.sub} onCerrar={cerrar} />
            <div className="rounded-xl overflow-hidden border border-line mx-auto w-fit max-w-full">
              <VistaDocumento doc={hoja.doc} panel={panel} />
            </div>
            <div className="grid grid-cols-2 gap-2 mt-4">
              <button type="button" onClick={cerrar} className={B.soft}>Listo</button>
              <button type="button" onClick={() => imprimir(hoja.doc)} className={B.primary}><Icono n="printer" />Imprimir</button>
            </div>
          </div>
        )}
      </Hoja>
      {panel.config.camaraConfirma || panel.pendientes.length ? <IngresosPorConfirmar panel={panel} ahora={ahora} /> : <TicketsParaEntregar panel={panel} ahora={ahora} />}
      <Avisos />
      <Impresion panel={panel} />
    </>
  );
}

export function VistaDocumento({ doc, panel }: { doc: Documento; panel: Panel }) {
  if (doc.tipo === 'ingreso') return <TicketIngreso t={doc.ticket} c={panel.config} demo={panel.demo} />;
  if (doc.tipo === 'cobro') return <TicketCobro t={doc.ticket} c={panel.config} />;
  if (doc.tipo === 'abono') return <TicketAbono p={doc.pago} c={panel.config} />;
  return <TicketCierre caja={doc.caja} />;
}

/* ---------- Impresión (80 mm) ---------- */
function Impresion({ panel }: { panel: Panel }) {
  const trabajo = useStore($imprimir);
  const [destino, setDestino] = useState<HTMLElement | null>(null);
  useEffect(() => setDestino(document.getElementById('area-impresion')), []);
  useEffect(() => {
    if (!trabajo) return;
    // Espera a que el ticket esté pintado antes de abrir el diálogo de impresión
    const id = requestAnimationFrame(() => setTimeout(() => window.print(), 30));
    return () => cancelAnimationFrame(id);
  }, [trabajo]);
  if (!destino || !trabajo) return null;
  return createPortal(<VistaDocumento key={trabajo.n} doc={trabajo.doc} panel={panel} />, destino);
}

/* ---------- Avisos ---------- */
function Avisos() {
  const avisos = useStore($avisos);
  const TONO: Record<string, [string, NombreIcono]> = { ok: ['bg-ok', 'check'], warn: ['bg-warn', 'alert'], error: ['bg-danger', 'alert'] };
  return (
    <div aria-live="polite" className="fixed inset-x-0 z-[60] flex flex-col items-center gap-2 pointer-events-none" style={{ top: 'calc(env(safe-area-inset-top, 0px) + 12px)' }}>
      {avisos.map((a) => (
        <div key={a.id} className={`aparece flex items-center gap-2 px-4 py-3 rounded-xl shadow-lg text-white text-sm font-medium max-w-[92vw] ${TONO[a.tono][0]}`}>
          <Icono n={TONO[a.tono][1]} className="w-4 h-4" />
          <span>{a.texto}</span>
        </div>
      ))}
    </div>
  );
}

/* ---------- Buscar para cobrar ---------- */
function BuscarCobro({ panel, ahora, onCerrar }: { panel: Panel; ahora: number; onCerrar: () => void }) {
  const [q, setQ] = useState('');
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => ref.current?.focus(), []);
  const n = normalizarPatente(q);
  const lista = panel.enPlaya.filter((t) => !n || normalizarPatente(`${t.patente}${t.id}`).includes(n));
  return (
    <div>
      <EncabezadoHoja titulo="Cobrar" sub="Escribí la patente o el N° de ticket" onCerrar={onCerrar} />
      <div className="relative mb-3">
        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted"><Icono n="search" /></span>
        <input
          ref={ref}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          // Enter (o el lector de código de barras) con un único resultado: abre ese ticket
          onKeyDown={(e) => e.key === 'Enter' && lista.length === 1 && abrirTicket(lista[0].id)}
          className={`${inputCls} pl-10 font-plate uppercase tracking-wider text-lg`} placeholder="AB123CD" autoCapitalize="characters" autoComplete="off" aria-label="Patente o número de ticket" />
      </div>
      <div className="flex flex-col gap-2 max-h-[50dvh] overflow-y-auto">
        {lista.length ? (
          lista.map((t) => {
            const r = calcularCobro(t.ingresoEn, ahora, t.precioHora, panel.config);
            return (
              <button type="button" key={t.id} onClick={() => abrirTicket(t.id)} className={`${card} px-4 py-3 flex items-center gap-3 text-left hover:border-brand`}>
                <Patente p={t.patente} size="sm" />
                <span className="flex-1 text-sm text-muted num">{dur(r.minutos)}</span>
                {t.estado === 'pagado' ? <Chip tono="ok">Pagado</Chip> : <b className="num">{fmtPesos(r.monto)}</b>}
              </button>
            );
          })
        ) : (
          <div className="text-sm text-muted py-4 text-center">No hay vehículos con esa patente en la playa.</div>
        )}
      </div>
    </div>
  );
}

/* ---------- Menú "Más" (celular) ---------- */
function MenuMas({ panel, onCerrar }: { panel: Panel; onCerrar: () => void }) {
  const admin = panel.usuario.rol === 'admin';
  const [oscuro, setOscuro] = useState(esOscuro());
  const items: [string, string, NombreIcono][] = [['/abonados', 'Abonados', 'id'], ['/camaras', 'Cámaras', 'camera'], ...(admin ? ([['/historial', 'Historial', 'chart'], ['/ajustes', 'Ajustes', 'settings']] as [string, string, NombreIcono][]) : [])];
  return (
    <div>
      <EncabezadoHoja titulo="Más opciones" sub={`${panel.usuario.nombre} · ${admin ? 'Administrador' : 'Operador'}`} onCerrar={onCerrar} />
      <div className={`grid ${items.length === 4 ? 'grid-cols-2' : 'grid-cols-3'} gap-2 mb-4`}>
        {items.map(([href, l, ic]) => (
          <a key={href} href={href} className={`${card} p-4 flex flex-col items-center gap-2 text-sm font-medium hover:border-brand`}>
            <Icono n={ic} className="w-6 h-6 text-brand" />{l}
          </a>
        ))}
      </div>
      <div className="grid gap-2">
        <button type="button" onClick={() => setOscuro(alternarTema())} className={`${B.soft} justify-start`}>
          <Icono n={oscuro ? 'sun' : 'moon'} />{oscuro ? 'Usar tema claro' : 'Usar tema oscuro'}
        </button>
        <form method="post" action="/logout">
          <button className={`${B.soft} justify-start text-danger w-full`}><Icono n="logout" />Cerrar sesión</button>
        </form>
      </div>
    </div>
  );
}

/* ---------- Anular ---------- */
function Anular({ id, onCerrar }: { id: number; onCerrar: () => void }) {
  const [motivo, setMotivo] = useState('');
  const [enviando, setEnviando] = useState(false);
  async function enviar(e: SubmitEvent) {
    e.preventDefault();
    setEnviando(true);
    const r = await ejecutar(actions.anular({ ticketId: id, motivo }));
    setEnviando(false);
    if (!r) return;
    avisar('Ticket anulado', 'warn');
    onCerrar();
  }
  return (
    <form onSubmit={enviar} className="flex flex-col gap-4">
      <EncabezadoHoja titulo={`Anular ticket N° ${id}`} sub="El motivo queda registrado con tu usuario." onCerrar={onCerrar} />
      <label className="flex flex-col gap-1.5">
        <span className="text-sm font-medium">Motivo</span>
        <input value={motivo} onChange={(e) => setMotivo(e.target.value)} className={inputCls} placeholder="Ej.: patente mal cargada" required minLength={3} maxLength={200} autoFocus />
      </label>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={onCerrar} className={B.soft}>Cancelar</button>
        <button disabled={enviando} className={B.danger}>Anular ticket</button>
      </div>
    </form>
  );
}

/* ---------- Se fue sin pagar / lectura errónea (operador) ---------- */
function MarcarRevisar({ id, patente, onCerrar }: { id: number; patente: string; onCerrar: () => void }) {
  const [motivo, setMotivo] = useState<MotivoRevisar>('sin_pagar');
  const [nota, setNota] = useState('');
  const [enviando, setEnviando] = useState(false);
  async function enviar(e: SubmitEvent) {
    e.preventDefault();
    setEnviando(true);
    const r = await ejecutar(actions.marcarRevisar({ ticketId: id, motivo, nota: nota.trim() || undefined }));
    setEnviando(false);
    if (!r) return;
    avisar(`${patente} quedó para que lo revise el dueño`, 'warn');
    onCerrar();
  }
  return (
    <form onSubmit={enviar} className="flex flex-col gap-4">
      <EncabezadoHoja titulo={`Ticket N° ${id} · ${patente}`} sub="Sale de la playa y queda para que lo revise el dueño." onCerrar={onCerrar} />
      <Opciones
        nombre={`revisar-${id}`}
        valor={motivo}
        onChange={setMotivo}
        columnas={2}
        opciones={[
          { v: 'sin_pagar', titulo: TEXTO_REVISAR.sin_pagar },
          { v: 'lectura_erronea', titulo: TEXTO_REVISAR.lectura_erronea },
        ]}
      />
      <label className="flex flex-col gap-1.5">
        <span className="text-sm font-medium">Nota <span className="text-muted font-normal">(opcional)</span></span>
        <input value={nota} onChange={(e) => setNota(e.target.value)} className={inputCls} maxLength={200}
          placeholder={motivo === 'sin_pagar' ? 'Ej.: salió mientras atendía otro auto' : 'Ej.: la cámara leyó AB123CO, era AB123CD'} />
      </label>
      <p className="text-xs text-muted">No se anula: el dueño lo confirma o lo devuelve a la playa. Queda registrado que lo marcaste vos.</p>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={onCerrar} className={B.soft}>Cancelar</button>
        <button disabled={enviando} className={B.danger}>Dejar para revisar</button>
      </div>
    </form>
  );
}

/* ---------- Movimientos de caja ---------- */
function Movimiento({ mov, onCerrar }: { mov: 'gasto' | 'retiro' | 'ingreso'; onCerrar: () => void }) {
  const [concepto, setConcepto] = useState('');
  const [monto, setMonto] = useState('');
  const [medio, setMedio] = useState<Medio>('efectivo');
  const [enviando, setEnviando] = useState(false);
  const titulo = { gasto: 'Registrar gasto', retiro: 'Registrar retiro', ingreso: 'Ingreso extra' }[mov];
  const sub = {
    retiro: 'Dinero que se saca de la caja (por ejemplo, para el dueño).',
    gasto: 'Compras o pagos hechos con plata de la caja.',
    ingreso: 'Dinero que entra a la caja y no es un cobro.',
  }[mov];
  async function enviar(e: SubmitEvent) {
    e.preventDefault();
    setEnviando(true);
    const r = await ejecutar(actions.movimiento({ tipo: mov, concepto, monto: Math.round(Number(monto)), medio }));
    setEnviando(false);
    if (!r) return;
    avisar('Movimiento registrado');
    onCerrar();
  }
  return (
    <form onSubmit={enviar} className="flex flex-col gap-4">
      <EncabezadoHoja titulo={titulo} sub={sub} onCerrar={onCerrar} />
      <label className="flex flex-col gap-1.5">
        <span className="text-sm font-medium">Concepto</span>
        <input value={concepto} onChange={(e) => setConcepto(e.target.value)} className={inputCls} placeholder={mov === 'gasto' ? 'Ej.: artículos de limpieza' : 'Descripción'} required minLength={2} maxLength={120} autoFocus />
      </label>
      <label className="flex flex-col gap-1.5">
        <span className="text-sm font-medium">Monto</span>
        <input value={monto} onChange={(e) => setMonto(e.target.value)} type="number" inputMode="numeric" min={1} step={1} className={`${inputCls} text-xl num`} required />
      </label>
      <div>
        <div className="text-sm font-medium mb-1.5">Medio</div>
        <Opciones nombre="medio-mov" valor={medio} onChange={setMedio} columnas={2} opciones={[{ v: 'efectivo', titulo: 'Efectivo' }, { v: 'transferencia', titulo: 'Transferencia' }]} />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={onCerrar} className={B.soft}>Cancelar</button>
        <button disabled={enviando} className={B.primary}><Icono n="check" />Guardar</button>
      </div>
    </form>
  );
}

/* ---------- Cierre de caja ---------- */
function CerrarCaja({ panel, onCerrar }: { panel: Panel; onCerrar: () => void }) {
  const caja = panel.caja;
  const esperado = caja ? esperadoEfectivo(caja) : 0;
  const [contado, setContado] = useState(String(esperado));
  const [enviando, setEnviando] = useState(false);
  if (!caja) return <EncabezadoHoja titulo="No hay caja abierta" onCerrar={onCerrar} />;
  const pendientes = panel.enPlaya.filter((t) => t.estado === 'pagado').length;
  const dif = Math.round(Number(contado || 0)) - esperado;
  async function enviar(e: SubmitEvent) {
    e.preventDefault();
    setEnviando(true);
    const r = await ejecutar(actions.cerrarCaja({ contado: Math.round(Number(contado)) }));
    setEnviando(false);
    if (!r) return;
    const d = r.caja.cierre?.diferencia ?? 0;
    avisar(`Caja cerrada · diferencia ${fmtPesos(d)}`, d ? 'warn' : 'ok');
    $hoja.set({ tipo: 'comprobante', titulo: 'Caja cerrada', sub: `Caja #${r.caja.id}`, doc: { tipo: 'cierre', caja: r.caja } });
  }
  return (
    <form onSubmit={enviar} className="flex flex-col gap-4">
      <EncabezadoHoja titulo={`Cerrar caja #${caja.id}`} sub="Contá el efectivo y anotá cuánto hay." onCerrar={onCerrar} />
      {pendientes > 0 && (
        <Aviso tono="warn" icono="alert">
          Hay {pendientes} vehículo{pendientes > 1 ? 's' : ''} pagado{pendientes > 1 ? 's' : ''} que todavía no salió.
        </Aviso>
      )}
      <div className="rounded-2xl bg-surface2 p-4 flex items-center justify-between">
        <span className="text-sm text-muted">Efectivo esperado</span>
        <b className="font-display text-2xl num">{fmtPesos(esperado)}</b>
      </div>
      <label className="flex flex-col gap-1.5">
        <span className="text-sm font-medium">Efectivo contado</span>
        <input value={contado} onChange={(e) => setContado(e.target.value)} type="number" inputMode="numeric" min={0} step={1} className={`${inputCls} text-2xl font-display num`} required autoFocus />
      </label>
      <div className={`text-sm font-semibold ${dif ? 'text-danger' : 'text-ok'}`} aria-live="polite">
        {dif ? `${dif > 0 ? 'Sobran' : 'Faltan'} ${fmtPesos(Math.abs(dif))}` : 'Sin diferencia'}
      </div>
      <p className="text-xs text-muted">Al cerrar se retira todo el efectivo y la caja queda en cero para el próximo turno.</p>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={onCerrar} className={B.soft}>Cancelar</button>
        <button disabled={enviando} className={B.primary}><Icono n="lock" />Cerrar caja</button>
      </div>
    </form>
  );
}

/* ---------- Reiniciar demo ---------- */
function Reiniciar({ onCerrar }: { onCerrar: () => void }) {
  const [enviando, setEnviando] = useState(false);
  async function confirmar() {
    setEnviando(true);
    const r = await ejecutar(actions.reiniciarDemo());
    setEnviando(false);
    if (!r) return;
    avisar('Demo reiniciada');
    onCerrar();
  }
  return (
    <div>
      <EncabezadoHoja titulo="¿Reiniciar la demo?" sub="Se borran los tickets, cajas y cambios, y vuelven los datos de ejemplo." onCerrar={onCerrar} />
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={onCerrar} className={B.soft}>Cancelar</button>
        <button type="button" disabled={enviando} onClick={confirmar} className={B.danger}><Icono n="refresh" />Reiniciar</button>
      </div>
    </div>
  );
}
