/**
 * Ingresos por confirmar y vehículos sin cargo.
 * - IngresosPorConfirmar: aviso fijo en todas las pantallas cuando la cámara lee una patente que el
 *   sistema no conoce. Un clic: "Ticket" (se emite con la hora de la cámara) o "Sin cargo".
 * - FormSinCargo: quién es, por qué no paga y hasta cuándo (solo esta vez, hasta una fecha o siempre).
 */
import { useEffect, useRef, useState, type SubmitEvent } from 'react';
import { actions } from 'astro:actions';
import { fmtDia, hastaSinCargo, MOTIVOS_SIN_CARGO, sumarDias } from '../lib/abonos';
import { hhmm, isoDia } from '../lib/formato';
import type { AlcanceSinCargo, DatosSinCargo, LecturaPendiente, Panel } from '../lib/tipos';
import { $hoja, avisar, ejecutar, imprimir } from './store';
import { Aviso, B, Opciones, Patente, card, inputCls } from './ui/base';
import { EncabezadoHoja } from './ui/Hoja';
import { Icono } from './ui/Icono';

const esPC = () => window.matchMedia('(min-width: 1024px)').matches;

/** Pitido corto cuando llega un ingreso nuevo (si el navegador lo permite). */
function pitar() {
  try {
    const ctx = new AudioContext();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.value = 880;
    g.gain.setValueAtTime(0.15, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
    o.connect(g).connect(ctx.destination);
    o.start();
    o.stop(ctx.currentTime + 0.35);
    o.onended = () => ctx.close();
  } catch {
    // Sin audio: el aviso en pantalla alcanza
  }
}

const hace = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return s < 60 ? `hace ${s} s` : `hace ${Math.floor(s / 60)} min`;
};

export function IngresosPorConfirmar({ panel, ahora }: { panel: Panel; ahora: number }) {
  const lista = panel.pendientes;
  const vistos = useRef<Set<number> | null>(null);

  useEffect(() => {
    const ids = new Set(lista.map((l) => l.id));
    // En la primera carga no suena; después, cada patente nueva hace un pitido
    if (vistos.current && lista.some((l) => !vistos.current!.has(l.id))) pitar();
    vistos.current = ids;
  }, [lista]);

  if (!lista.length) return null;
  const visibles = lista.slice(0, 3);
  return (
    <section
      aria-label="Ingresos por confirmar"
      aria-live="polite"
      className="fixed z-[45] right-3 left-3 md:left-auto md:right-5 md:w-[400px] flex flex-col gap-2"
      style={{ bottom: 'calc(env(safe-area-inset-bottom, 0px) + 84px)' }}
    >
      {visibles.map((l) => <TarjetaPendiente key={l.id} l={l} panel={panel} ahora={ahora} />)}
      {lista.length > visibles.length && (
        <div className={`${card} px-4 py-2 text-sm text-muted text-center shadow-lg`}>y {lista.length - visibles.length} más esperando…</div>
      )}
    </section>
  );
}

function TarjetaPendiente({ l, panel, ahora }: { l: LecturaPendiente; panel: Panel; ahora: number }) {
  const [tarifaId, setTarifaId] = useState(panel.tarifas[0]?.id);
  const [enviando, setEnviando] = useState(false);
  const [descartar, setDescartar] = useState(false);

  async function ticket() {
    setEnviando(true);
    const r = await ejecutar(actions.resolverIngreso({ id: l.id, decision: 'ticket', tarifaId }));
    setEnviando(false);
    if (!r) return;
    if (!r.ticket) {
      // Entre la lectura y el clic lo cargaron como abonado o sin cargo
      avisar(`${l.patente} entró sin ticket${r.estadia ? ` · ${r.estadia.nombre}` : ''}`);
      return;
    }
    avisar(`Ticket N° ${r.ticket.id} · ${r.ticket.patente} · ingreso ${hhmm(r.ticket.ingresoEn)}`);
    $hoja.set({ tipo: 'comprobante', titulo: 'Ticket de ingreso', sub: `N° ${r.ticket.id} · ${r.ticket.patente}`, doc: { tipo: 'ingreso', ticket: r.ticket } });
    if (esPC()) imprimir({ tipo: 'ingreso', ticket: r.ticket });
  }

  async function confirmarDescarte() {
    setEnviando(true);
    const r = await ejecutar(actions.resolverIngreso({ id: l.id, decision: 'descartar', nota: 'Lectura descartada desde la cabina' }));
    setEnviando(false);
    if (r) avisar(`Lectura de ${l.patente} descartada`, 'warn');
  }

  return (
    <div className={`${card} aparece p-3.5 shadow-xl ring-2 ring-brand border-transparent flex flex-col gap-3`}>
      <div className="flex items-center gap-3">
        {l.fotoUrl ? (
          <a href={l.fotoUrl} target="_blank" rel="noopener noreferrer" className="shrink-0" aria-label="Ver foto de la cámara">
            <img src={l.fotoUrl} alt="" className="w-16 h-12 rounded-lg object-cover bg-surface2" loading="lazy" />
          </a>
        ) : (
          <div className="w-12 h-12 rounded-lg bg-brandsoft text-brand flex items-center justify-center shrink-0"><Icono n="camera" /></div>
        )}
        <div className="flex-1 min-w-0">
          <div className="text-xs font-semibold text-brand uppercase tracking-wide">Ingreso por confirmar</div>
          <div className="flex items-center gap-2 mt-0.5">
            <Patente p={l.patente} size="sm" />
            <span className="text-xs text-muted num">{hhmm(l.leidaEn)} · {hace(ahora - l.leidaEn)}</span>
          </div>
        </div>
        <button type="button" onClick={() => setDescartar((v) => !v)} className={`${B.ghost} px-2 -mr-1 self-start`} aria-label="Descartar lectura" title="Descartar lectura (no entró)">
          <Icono n="x" className="w-4 h-4" />
        </button>
      </div>
      {l.aviso && <div className="text-xs text-warn font-semibold flex items-center gap-1"><Icono n="alert" className="w-3.5 h-3.5" />{l.aviso}</div>}
      {descartar ? (
        <div className="flex items-center gap-2 text-sm">
          <span className="flex-1 text-muted">¿La lectura es falsa o el auto no entró?</span>
          <button type="button" onClick={() => setDescartar(false)} className={`${B.soft} py-2`}>No</button>
          <button type="button" disabled={enviando} onClick={confirmarDescarte} className={`${B.danger} py-2`}>Descartar</button>
        </div>
      ) : (
        <div className="flex gap-2">
          <div className="flex-1 flex">
            <button type="button" disabled={enviando} onClick={ticket} className={`${B.primary} flex-1 py-2.5 ${panel.tarifas.length > 1 ? 'rounded-r-none' : ''}`}>
              <Icono n="receipt" className="w-4 h-4" />Ticket
            </button>
            {panel.tarifas.length > 1 && (
              <select
                value={tarifaId}
                onChange={(e) => setTarifaId(Number(e.target.value))}
                className="rounded-r-xl bg-brand text-brandink border-l border-white/30 px-2 text-xs font-semibold"
                aria-label="Tarifa del ticket"
              >
                {panel.tarifas.map((t) => <option key={t.id} value={t.id}>{t.codigo}</option>)}
              </select>
            )}
          </div>
          <button type="button" disabled={enviando} onClick={() => $hoja.set({ tipo: 'sinCargo', patente: l.patente, lecturaId: l.id })} className={`${B.soft} flex-1 py-2.5`}>
            <Icono n="id" className="w-4 h-4" />Sin cargo
          </button>
        </div>
      )}
    </div>
  );
}

/* ---------- Tickets para entregar (ticket automático) ---------- */

const VENTANA_ENTREGA = 20 * 60_000; // se muestran los ingresos por cámara de los últimos 20 minutos
const CLAVE_ENTREGADOS = 'tickets-entregados';

function leerEntregados(): number[] {
  try {
    return JSON.parse(localStorage.getItem(CLAVE_ENTREGADOS) ?? '[]');
  } catch {
    return [];
  }
}

/**
 * Sin barrera, el ticket se crea solo al leer la patente y queda en la cabina. Cuando la persona sale
 * caminando, el operador lo imprime y se lo entrega, o toca "No paga" si es el dueño, familia o un contratista.
 * No bloquea nada: si nadie lo toca, el ticket ya existe con la hora de la cámara.
 */
export function TicketsParaEntregar({ panel, ahora }: { panel: Panel; ahora: number }) {
  // null = todavía no se leyó qué tickets ya se entregaron (está en este navegador). Hasta saberlo no se
  // muestra nada: si no, al cargar cada página aparecían un instante los tickets ya entregados (parpadeo).
  const [entregados, setEntregados] = useState<number[] | null>(null);
  const vistos = useRef<Set<number> | null>(null);
  useEffect(() => setEntregados(leerEntregados()), []);

  const lista = entregados
    ? panel.enPlaya.filter((t) => t.origen === 'camara' && t.estado === 'en_playa' && ahora - t.ingresoEn < VENTANA_ENTREGA && !entregados.includes(t.id))
    : [];

  useEffect(() => {
    if (!entregados) return;
    // Suena solo en la PC de la cabina (en el celular del dueño sería molesto)
    if (vistos.current && esPC() && lista.some((t) => !vistos.current!.has(t.id))) pitar();
    vistos.current = new Set(lista.map((t) => t.id));
  }, [entregados, lista.map((t) => t.id).join()]);

  function marcar(id: number) {
    const nuevos = [...leerEntregados(), id].slice(-200);
    localStorage.setItem(CLAVE_ENTREGADOS, JSON.stringify(nuevos));
    setEntregados(nuevos);
  }

  if (!lista.length) return null;
  const visibles = lista.slice(-3).reverse();
  // Solo en la PC de la cabina (donde está la impresora). En celular/tablet tapaba la lista;
  // ahí "No paga" está en el detalle de cada ticket.
  return (
    <section
      aria-label="Tickets para entregar"
      aria-live="polite"
      className={`${card} hidden lg:block fixed z-[45] right-5 w-[460px] shadow-xl overflow-hidden`}
      style={{ bottom: 20 }}
    >
      <div className="px-3.5 py-2 text-xs font-semibold text-muted bg-surface2 border-b border-line flex items-center gap-1.5">
        <Icono n="camera" className="w-3.5 h-3.5" />Ingresaron por cámara · para entregar
        {lista.length > visibles.length && <span className="ml-auto font-normal">y {lista.length - visibles.length} más</span>}
      </div>
      {visibles.map((t) => (
        <div key={t.id} className="aparece px-3 py-2 flex items-center gap-2 border-b border-line last:border-0">
          {t.fotoUrl && (
            <a href={t.fotoUrl} target="_blank" rel="noopener noreferrer" className="shrink-0" aria-label="Ver foto de la cámara">
              <img src={t.fotoUrl} alt="" className="w-11 h-8 rounded-md object-cover bg-surface2" loading="lazy" />
            </a>
          )}
          <Patente p={t.patente} size="sm" />
          <div className="flex-1 min-w-0 text-xs text-muted num leading-tight">
            <div>N° {t.id} · {hhmm(t.ingresoEn)}</div>
            <div>{hace(ahora - t.ingresoEn)}</div>
          </div>
          <button
            type="button"
            onClick={() => {
              imprimir({ tipo: 'ingreso', ticket: t });
              marcar(t.id);
            }}
            className={`${B.primary} px-3 py-2 text-sm`}
          >
            <Icono n="printer" className="w-4 h-4" />Imprimir
          </button>
          <button type="button" onClick={() => $hoja.set({ tipo: 'sinCargo', patente: t.patente, ticketId: t.id })} className={`${B.soft} px-3 py-2 text-sm`}>
            No paga
          </button>
          <button type="button" onClick={() => marcar(t.id)} className={`${B.ghost} px-1.5`} aria-label={`Ocultar ${t.patente}`} title="Ocultar (ya se entregó)">
            <Icono n="x" className="w-4 h-4" />
          </button>
        </div>
      ))}
    </section>
  );
}

/* ---------- Formulario "Sin cargo" ---------- */
export function FormSinCargo({ panel, hoja, ahora, onCerrar }: { panel: Panel; hoja: { patente: string; lecturaId?: number; ticketId?: number }; ahora: number; onCerrar: () => void }) {
  const admin = panel.usuario.rol === 'admin';
  // Si la patente ya estuvo sin cargo antes, se proponen los mismos datos
  const previo = panel.abonados.find((a) => a.tipo === 'exento' && a.patentes.includes(hoja.patente));
  const [nombre, setNombre] = useState(previo?.nombre ?? '');
  const motivoInicial = previo?.motivo ?? '';
  const [motivo, setMotivo] = useState<string>((MOTIVOS_SIN_CARGO as readonly string[]).includes(motivoInicial) ? motivoInicial : motivoInicial ? 'otro' : '');
  const [otro, setOtro] = useState((MOTIVOS_SIN_CARGO as readonly string[]).includes(motivoInicial) ? '' : motivoInicial);
  const [alcance, setAlcance] = useState<AlcanceSinCargo>('hoy');
  const hoy = isoDia(ahora);
  const [hasta, setHasta] = useState(previo?.exentoHasta && previo.exentoHasta >= hoy ? previo.exentoHasta : '');
  const [enviando, setEnviando] = useState(false);

  // Si en el medio otro usuario resolvió el ingreso, se cierra
  const sigue = hoja.lecturaId == null || panel.pendientes.some((l) => l.id === hoja.lecturaId);
  useEffect(() => {
    if (!sigue) onCerrar();
  }, [sigue, onCerrar]);

  const motivoFinal = motivo === 'otro' ? otro.trim() : motivo;
  const fin = hastaSinCargo(alcance, hoy, hasta || null);

  async function enviar(e: SubmitEvent) {
    e.preventDefault();
    if (motivoFinal.length < 2) {
      avisar('Elegí por qué no paga.', 'error');
      return;
    }
    if (alcance === 'hasta' && !hasta) {
      avisar('Elegí hasta qué fecha no paga.', 'error');
      return;
    }
    const datos: DatosSinCargo = { nombre: nombre.trim(), motivo: motivoFinal, alcance, hasta: alcance === 'hasta' ? hasta : null };
    setEnviando(true);
    const r =
      hoja.lecturaId != null
        ? await ejecutar(actions.resolverIngreso({ id: hoja.lecturaId, decision: 'sin_cargo', sinCargo: datos }))
        : hoja.ticketId != null
          ? await ejecutar(actions.ticketASinCargo({ ticketId: hoja.ticketId, datos }))
          : await ejecutar(actions.ingresarSinCargo({ patente: hoja.patente, datos }));
    setEnviando(false);
    if (!r) return;
    const quien = datos.nombre || datos.motivo;
    avisar(
      `${hoja.patente} entró sin cargo · ${quien}${alcance === 'siempre' ? ' · la cámara lo va a reconocer siempre' : alcance === 'hasta' ? ` · sin cargo hasta el ${fmtDia(hasta)}` : ''}`,
    );
    onCerrar();
  }

  const opcionesAlcance: { v: AlcanceSinCargo; titulo: string; sub: string }[] = [
    { v: 'hoy', titulo: 'Solo esta vez', sub: 'la próxima pregunta' },
    { v: 'hasta', titulo: 'Hasta una fecha', sub: 'obra, visita, prueba' },
    ...(admin ? [{ v: 'siempre' as const, titulo: 'Siempre', sub: 'sin vencimiento' }] : []),
  ];

  return (
    <form onSubmit={enviar} className="flex flex-col gap-4">
      <EncabezadoHoja
        titulo="Entra sin cargo"
        sub={
          <span className="flex items-center gap-2 mt-1">
            <Patente p={hoja.patente} size="sm" />
            <span>{hoja.ticketId != null ? `Se anula el ticket N° ${hoja.ticketId}` : 'No se emite ticket ni se cobra. El ingreso queda registrado.'}</span>
          </span>
        }
        onCerrar={onCerrar}
      />
      <div>
        <div className="text-sm font-medium mb-1.5">¿Por qué no paga?</div>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Motivo">
          {[...MOTIVOS_SIN_CARGO, 'otro'].map((m) => (
            <label key={m} className="cursor-pointer">
              <input type="radio" name="motivo-sc" value={m} checked={motivo === m} onChange={() => setMotivo(m)} className="peer sr-only" />
              <span className="inline-flex rounded-full border border-line px-3.5 py-2 text-sm font-medium peer-checked:border-brand peer-checked:bg-brandsoft peer-checked:text-brand peer-focus-visible:ring-2 peer-focus-visible:ring-brand">
                {m === 'otro' ? 'Otro…' : m}
              </span>
            </label>
          ))}
        </div>
        {motivo === 'otro' && <input value={otro} onChange={(e) => setOtro(e.target.value)} className={`${inputCls} mt-2`} placeholder="Ej.: capacitación del sistema" maxLength={60} autoFocus />}
      </div>
      <label className="flex flex-col gap-1.5">
        <span className="text-sm font-medium">¿Quién es? <span className="text-muted font-normal">(opcional)</span></span>
        <input value={nombre} onChange={(e) => setNombre(e.target.value)} className={inputCls} placeholder="Ej.: electricista de la obra" maxLength={80} autoComplete="off" />
      </label>
      <div>
        <div className="text-sm font-medium mb-1.5">¿Hasta cuándo?</div>
        <Opciones nombre="alcance-sc" valor={alcance} onChange={setAlcance} columnas={opcionesAlcance.length} opciones={opcionesAlcance} />
        {alcance === 'hasta' && (
          <input
            type="date"
            value={hasta}
            min={hoy}
            max={admin ? undefined : sumarDias(hoy, 30)}
            onChange={(e) => setHasta(e.target.value)}
            className={`${inputCls} num mt-2`}
            required
            aria-label="Sin cargo hasta"
          />
        )}
        <p className="text-xs text-muted mt-2">
          {alcance === 'hoy'
            ? 'La próxima vez que entre, la cabina vuelve a elegir.'
            : alcance === 'siempre'
              ? 'La patente queda cargada en Abonados: la cámara la deja pasar sin ticket ni preguntar.'
              : fin && `Hasta el ${fmtDia(fin)} la cámara la deja pasar sola. Después vuelve a preguntar.`}
          {!admin && ' Como operador podés dejarla sin cargo hasta 30 días; para más tiempo o para siempre, pedíselo al administrador.'}
        </p>
        <p className="text-xs text-muted mt-1">Queda registrado en el historial que lo autorizaste vos ({panel.usuario.nombre}).</p>
      </div>
      {hoja.ticketId != null && <Aviso tono="warn" icono="alert">El ticket se anula con este motivo y tu usuario. La estadía sigue registrada desde la misma hora de ingreso.</Aviso>}
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={onCerrar} className={B.soft}>Cancelar</button>
        <button disabled={enviando} className={B.primary}><Icono n="check" />Entra sin cargo</button>
      </div>
    </form>
  );
}
