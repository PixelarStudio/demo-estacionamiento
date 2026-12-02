import { useEffect, useState } from 'react';
import { useStore } from '@nanostores/react';
import { actions } from 'astro:actions';
import { ocupados } from '../../lib/abonos';
import { vencido } from '../../lib/caja';
import { dur, fmtPesos, hhmm } from '../../lib/formato';
import { normalizarPatente } from '../../lib/patente';
import { calcularCobro } from '../../lib/tarifa';
import { proximoAumento } from '../../lib/tramos';
import type { Panel, Ticket } from '../../lib/tipos';
import { DetalleTicket } from '../DetalleTicket';
import { $seleccion, abrirTicket, avisar, ejecutar, useAhora, usePanel } from '../store';
import { Aviso, B, Patente, Vacio, card, inputCls } from '../ui/base';
import { Icono } from '../ui/Icono';
import { CuentaSalida, Medidor } from '../ui/Medidor';

type Filtro = 'todos' | 'sin_pagar' | 'pagados' | 'suben';
type Orden = 'tiempo' | 'sube' | 'nuevos';

export default function Playa({ inicial, seleccionInicial }: { inicial: Panel; seleccionInicial: number | null }) {
  const panel = usePanel(inicial);
  const ahora = useAhora(inicial.ahora);
  const sel = useStore($seleccion);
  const [filtro, setFiltro] = useState<Filtro>('todos');
  const [orden, setOrden] = useState<Orden>('tiempo');
  const [q, setQ] = useState('');

  useEffect(() => {
    if (seleccionInicial) abrirTicket(seleccionInicial);
    // En pantallas chicas el panel lateral no existe: se limpia la selección
    const mq = window.matchMedia('(min-width: 1024px)');
    const alCambiar = () => !mq.matches && $seleccion.set(null);
    mq.addEventListener('change', alCambiar);
    return () => mq.removeEventListener('change', alCambiar);
  }, [seleccionInicial]);

  const { config } = panel;
  const todos = panel.enPlaya;
  const prox = new Map(todos.map((t) => [t.id, proximoAumento(t, ahora, config, 40)] as const));
  const sube = (t: Ticket) => (prox.get(t.id)?.en ?? 99) <= 10;
  const cuenta = {
    todos: todos.length,
    sin_pagar: todos.filter((t) => t.estado === 'en_playa').length,
    pagados: todos.filter((t) => t.estado === 'pagado').length,
    suben: todos.filter(sube).length,
  };
  const aCobrar = todos.filter((t) => t.estado === 'en_playa').reduce((s, t) => s + calcularCobro(t.ingresoEn, ahora, t.precioHora, config).monto, 0);

  const n = normalizarPatente(q);
  const lista = todos
    .filter((t) => (filtro === 'sin_pagar' ? t.estado === 'en_playa' : filtro === 'pagados' ? t.estado === 'pagado' : filtro === 'suben' ? sube(t) : true))
    .filter((t) => !n || normalizarPatente(`${t.patente} ${t.id}`).includes(n))
    .sort((a, b) =>
      orden === 'nuevos' ? b.ingresoEn - a.ingresoEn
      : orden === 'sube' ? (prox.get(a.id)?.en ?? 999) - (prox.get(b.id)?.en ?? 999) || a.ingresoEn - b.ingresoEn
      : Number(vencido(b, ahora)) - Number(vencido(a, ahora)) || a.ingresoEn - b.ingresoEn,
    );
  const elegido = sel != null ? todos.find((t) => t.id === sel) : undefined;

  return (
    <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_420px] lg:gap-5 lg:items-start">
      <div className="flex flex-col gap-3 min-w-0">
        <div className="flex gap-2">
          <div className="relative flex-1 min-w-0">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted"><Icono n="search" /></span>
            <input value={q} onChange={(e) => setQ(e.target.value)} className={`${inputCls} pl-10 font-plate uppercase tracking-wider`} placeholder="Patente o N°" autoCapitalize="characters" autoComplete="off" aria-label="Buscar patente o número de ticket" />
          </div>
          <a href="/ingreso" className={`${B.primary} hidden sm:inline-flex`}><Icono n="plus" />Ingreso</a>
        </div>

        {/* Resumen en una línea: lo que importa para operar */}
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm">
          <span>
            <b className="font-display text-lg num">{ocupados(panel)}</b> <span className="text-muted">de {config.capacidad} lugares</span>
            {panel.abonadosEnPlaya.length > 0 && <span className="text-muted"> ({panel.abonadosEnPlaya.length} sin ticket)</span>}
            {panel.pendientes.length > 0 && <span className="text-brand font-semibold"> · {panel.pendientes.length} por confirmar</span>}
          </span>
          <span><b className="font-display text-lg num">{fmtPesos(aCobrar)}</b> <span className="text-muted">a cobrar si salen ahora</span></span>
          {cuenta.suben > 0 && <span className="text-warn font-semibold">{cuenta.suben} suben en 10 min</span>}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="ld-filtros" role="tablist" aria-label="Filtro">
            {([['todos', 'Todos'], ['sin_pagar', 'Sin pagar'], ['pagados', 'Pagados'], ['suben', 'Suben pronto']] as [Filtro, string][]).map(([k, l]) => (
              <button type="button" key={k} role="tab" aria-selected={filtro === k} onClick={() => setFiltro(k)} className={filtro === k ? 'on' : ''}>
                {l}<b>{cuenta[k]}</b>
              </button>
            ))}
          </div>
          <label className="ml-auto flex items-center gap-2 text-sm text-muted">
            <span className="hidden sm:inline">Ordenar</span>
            <select value={orden} onChange={(e) => setOrden(e.target.value as Orden)} className="rounded-xl border border-line bg-surface px-3 py-2 text-ink font-medium" aria-label="Ordenar">
              <option value="tiempo">Más tiempo primero</option>
              <option value="sube">Próximos a subir</option>
              <option value="nuevos">Recién ingresados</option>
            </select>
          </label>
        </div>

        {!panel.caja && (
          <Aviso tono="warn" icono="lock" accion={<a href="/caja" className="font-semibold underline">Abrir</a>}>
            Caja cerrada: podés registrar ingresos, pero para cobrar hay que abrirla.
          </Aviso>
        )}
        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
          {lista.length ? (
            lista.map((t) => <TarjetaPlaya key={t.id} t={t} panel={panel} ahora={ahora} activo={sel === t.id} />)
          ) : (
            <div className="sm:col-span-2 lg:col-span-1 xl:col-span-2">
              <Vacio icono="car" titulo={q ? 'Sin resultados' : filtro === 'todos' ? 'La playa está vacía' : 'Nada en este filtro'} texto="Los vehículos que ingresen van a aparecer acá con su tiempo y su importe en vivo.">
                <a href="/ingreso" className={`${B.primary} mt-2`}><Icono n="plus" />Registrar ingreso</a>
              </Vacio>
            </div>
          )}
        </div>
        <AbonadosAdentro panel={panel} q={n} />
      </div>
      <aside className="hidden lg:block sticky top-[88px]">
        {elegido ? (
          <div className={`${card} p-5`}>
            <DetalleTicket key={elegido.id} t={elegido} panel={panel} ahora={ahora} onCerrar={() => $seleccion.set(null)} />
          </div>
        ) : (
          <Vacio icono="car" titulo="Elegí un vehículo" texto="Tocá un vehículo de la lista para ver el detalle y cobrarlo." />
        )}
      </aside>
    </div>
  );
}

/** Abonados que están adentro: no pagan ticket, solo se registra la salida. */
function AbonadosAdentro({ panel, q }: { panel: Panel; q: string }) {
  const [enviando, setEnviando] = useState<number | null>(null);
  const lista = panel.abonadosEnPlaya.filter((e) => !q || e.patente.includes(q));
  if (!lista.length) return null;
  async function salida(id: number, patente: string) {
    setEnviando(id);
    const r = await ejecutar(actions.salidaAbonado({ estadiaId: id }));
    setEnviando(null);
    if (r) avisar(`Salida registrada: ${patente}`);
  }
  return (
    <section className={`${card} mt-1`} aria-label="Abonados adentro">
      <div className="px-4 pt-3 pb-1 flex items-center gap-2">
        <Icono n="id" className="w-4 h-4 text-muted" />
        <h2 className="font-display font-semibold flex-1">Abonados y sin cargo adentro</h2>
        <a href="/abonados" className="text-sm text-muted hover:text-ink">Ver todos</a>
      </div>
      <div className="divide-y divide-line">
        {lista.map((e) => (
          <div key={e.id} className="px-4 py-2.5 flex items-center gap-3 text-sm">
            <Patente p={e.patente} size="sm" />
            <div className="flex-1 min-w-0">
              <div className="font-medium truncate">
                {e.nombre}
                {e.tipo === 'exento' && <span className="ml-1.5 text-xs font-semibold text-brand">Sin cargo{e.motivo ? ` · ${e.motivo}` : ''}</span>}
              </div>
              <div className="text-xs text-muted num">
                Entró {hhmm(e.entradaEn)}{e.origen === 'camara' ? ' · cámara' : ''}
                {e.conCuotaVencida && <span className="text-danger font-semibold"> · cuota vencida</span>}
              </div>
            </div>
            <button type="button" disabled={enviando === e.id} onClick={() => salida(e.id, e.patente)} className={`${B.soft} py-2 text-sm`}>
              <Icono n="out" className="w-4 h-4" /><span className="hidden sm:inline">Salida</span>
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}

function TarjetaPlaya({ t, panel, ahora, activo }: { t: Ticket; panel: Panel; ahora: number; activo: boolean }) {
  const { config } = panel;
  const r = calcularCobro(t.ingresoEn, ahora, t.precioHora, config);
  const pagado = t.estado === 'pagado';
  const venc = vencido(t, ahora);
  const p = pagado ? null : proximoAumento(t, ahora, config, 40);
  const resta = Math.max(0, Math.round(((t.salidaLimiteEn ?? ahora) - ahora) / 1000));

  let estado;
  if (pagado) estado = venc
    ? <span className="text-danger font-semibold">Excedió {Math.max(1, Math.floor((ahora - (t.salidaLimiteEn ?? ahora)) / 60_000))} min</span>
    : <span className="text-ok font-semibold num"><Icono n="walk" className="w-3.5 h-3.5 inline -mt-0.5" /> Sale en {Math.floor(resta / 60)}:{String(resta % 60).padStart(2, '0')}</span>;
  else if (r.estadia) estado = <span className="text-muted">Tope de estadía</span>;
  else if (p && p.en <= 10) estado = <span className="text-warn font-semibold">Sube en {p.en} min</span>;
  else estado = <span className="text-muted">a cobrar ahora</span>;

  return (
    <button
      type="button"
      onClick={() => abrirTicket(t.id)}
      className={`${card} p-4 text-left w-full flex flex-col gap-3 transition hover:border-muted ${activo ? 'ring-2 ring-brand border-transparent' : venc ? 'ring-2 ring-danger border-transparent' : ''}`}
    >
      <div className="flex items-center gap-3">
        <Patente p={t.patente} />
        <div className="flex-1 min-w-0 text-right">
          <div className={`font-display text-xl font-semibold num ${pagado ? (venc ? 'text-danger' : 'text-ok') : ''}`}>{fmtPesos(pagado ? (t.monto ?? 0) : r.monto)}</div>
          <div className="text-xs">{estado}</div>
        </div>
      </div>
      {pagado ? <CuentaSalida t={t} ahora={ahora} ventanaMin={config.ventanaSalidaMin} /> : <Medidor t={t} ahora={ahora} reglas={config} />}
      <div className="flex items-center gap-2 text-xs text-muted">
        <Icono n="clock" className="w-3.5 h-3.5" />
        <span className="num">{pagado ? `Pagó ${hhmm(t.pagadoEn ?? ahora)} · ${t.medio ?? ''}` : `Entró ${hhmm(t.ingresoEn)} · ${dur(r.minutos)}`}</span>
        <span className="ml-auto flex items-center gap-1.5">{t.origen === 'camara' && <Icono n="camera" className="w-3.5 h-3.5" />}N° {t.id}</span>
      </div>
    </button>
  );
}
