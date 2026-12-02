import { useState } from 'react';
import { actions } from 'astro:actions';
import { fmtPesos, hhmm } from '../../lib/formato';
import { normalizarPatente } from '../../lib/patente';
import type { Abonado, Panel } from '../../lib/tipos';
import { ChipEstadoAbono } from '../Abonos';
import { $hoja, avisar, ejecutar, usePanel } from '../store';
import { B, Patente, Vacio, card, inputCls } from '../ui/base';
import { Icono } from '../ui/Icono';

type Filtro = 'todos' | 'sin_cargo' | 'cobrar' | 'adentro' | 'baja';

export default function Abonados({ inicial }: { inicial: Panel }) {
  const panel = usePanel(inicial);
  const admin = panel.usuario.rol === 'admin';
  const [filtro, setFiltro] = useState<Filtro>('todos');
  const [q, setQ] = useState('');

  // "Vigente" = entra sin ticket hoy (abonado activo o sin cargo dentro de su período)
  const vigente = (a: Abonado) => a.activo && a.estado !== 'fin';
  const mensuales = panel.abonados.filter((a) => vigente(a) && a.tipo === 'abonado');
  const sinCargo = panel.abonados.filter((a) => vigente(a) && a.tipo === 'exento');
  const porCobrar = (a: Abonado) => a.activo && a.tipo === 'abonado' && (a.estado === 'vencido' || a.estado === 'gracia');
  const cuenta: Record<Filtro, number> = {
    todos: mensuales.length,
    sin_cargo: sinCargo.length,
    cobrar: mensuales.filter(porCobrar).length,
    adentro: panel.abonadosEnPlaya.length,
    baja: panel.abonados.filter((a) => !vigente(a)).length,
  };
  const mensual = mensuales.reduce((s, a) => s + a.cuotaMensual, 0);

  const n = normalizarPatente(q);
  const texto = q.trim().toLowerCase();
  const lista = panel.abonados
    .filter((a) =>
      filtro === 'cobrar' ? porCobrar(a)
      : filtro === 'adentro' ? !!a.adentro
      : filtro === 'baja' ? !vigente(a)
      : filtro === 'sin_cargo' ? vigente(a) && a.tipo === 'exento'
      : vigente(a) && a.tipo === 'abonado',
    )
    .filter((a) => !texto || a.nombre.toLowerCase().includes(texto) || a.motivo.toLowerCase().includes(texto) || (n && a.patentes.some((p) => p.includes(n))));

  return (
    <div className="flex flex-col gap-3 max-w-5xl mx-auto">
      <div className="flex gap-2">
        <div className="relative flex-1 min-w-0">
          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted"><Icono n="search" /></span>
          <input value={q} onChange={(e) => setQ(e.target.value)} className={`${inputCls} pl-10`} placeholder="Nombre o patente" autoComplete="off" aria-label="Buscar abonado por nombre o patente" />
        </div>
        {admin && (
          <button type="button" onClick={() => $hoja.set({ tipo: 'abonado', id: null })} className={B.primary}>
            <Icono n="plus" /><span className="hidden sm:inline">Nuevo</span><span className="sm:hidden">Nuevo</span>
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm">
        <span><b className="font-display text-lg num">{mensuales.length}</b> <span className="text-muted">abonados</span></span>
        <span><b className="font-display text-lg num">{sinCargo.length}</b> <span className="text-muted">sin cargo</span></span>
        <span><b className="font-display text-lg num">{panel.abonadosEnPlaya.length}</b> <span className="text-muted">adentro ahora</span></span>
        {admin && <span><b className="font-display text-lg num">{fmtPesos(mensual)}</b> <span className="text-muted">por mes en cuotas</span></span>}
        {cuenta.cobrar > 0 && <span className="text-warn font-semibold">{cuenta.cobrar} con la cuota vencida</span>}
      </div>

      <div className="ld-filtros self-start" role="tablist" aria-label="Filtro">
        {([['todos', 'Abonados'], ['sin_cargo', 'Sin cargo'], ['cobrar', 'Por cobrar'], ['adentro', 'Adentro'], ['baja', 'De baja / terminados']] as [Filtro, string][]).map(([k, l]) => (
          <button type="button" key={k} role="tab" aria-selected={filtro === k} onClick={() => setFiltro(k)} className={filtro === k ? 'on' : ''}>
            {l}<b>{cuenta[k]}</b>
          </button>
        ))}
      </div>

      {lista.length ? (
        <div className="grid gap-2.5 md:grid-cols-2">
          {lista.map((a) => <TarjetaAbonado key={a.id} a={a} panel={panel} admin={admin} />)}
        </div>
      ) : (
        <Vacio
          icono="id"
          titulo={q ? 'Sin resultados' : filtro === 'todos' ? 'Todavía no hay abonados' : filtro === 'sin_cargo' ? 'Todavía no hay vehículos sin cargo' : 'Nada en este filtro'}
          texto={
            filtro === 'sin_cargo'
              ? 'El dueño, la familia o un contratista: entran y salen sin ticket ni cobro, y queda registrado. Se cargan acá o desde el aviso de la cámara con "Sin cargo".'
              : 'Los abonados mensuales entran y salen sin ticket. La cámara los reconoce por la patente.'
          }
        >
          {admin && (filtro === 'todos' || filtro === 'sin_cargo') && !q && (
            <button type="button" onClick={() => $hoja.set({ tipo: 'abonado', id: null })} className={`${B.primary} mt-2`}><Icono n="plus" />Cargar el primero</button>
          )}
        </Vacio>
      )}
    </div>
  );
}

function TarjetaAbonado({ a, panel, admin }: { a: Abonado; panel: Panel; admin: boolean }) {
  const estadia = a.adentro ? panel.abonadosEnPlaya.find((e) => e.abonadoId === a.id) : undefined;
  const [enviando, setEnviando] = useState(false);

  async function salida() {
    if (!estadia) return;
    setEnviando(true);
    const r = await ejecutar(actions.salidaAbonado({ estadiaId: estadia.id }));
    setEnviando(false);
    if (r) avisar(`Salida registrada: ${estadia.patente} · ${a.nombre}`);
  }

  const resaltar = a.activo && a.estado === 'vencido' ? 'ring-2 ring-danger border-transparent' : '';
  const exento = a.tipo === 'exento';
  return (
    <div className={`${card} p-4 flex flex-col gap-3 ${resaltar} ${a.activo && a.estado !== 'fin' ? '' : 'opacity-70'}`}>
      <div className="flex items-start gap-3">
        <div className="flex-1 min-w-0">
          <div className="font-semibold truncate">{a.nombre}</div>
          <div className="text-xs text-muted truncate">
            {exento ? `Sin cargo · ${a.motivo || 'sin motivo'}${a.autorizadoPor ? ` · autorizó ${a.autorizadoPor}` : ''}` : `${fmtPesos(a.cuotaMensual)}/mes`}{a.telefono ? ` · ${a.telefono}` : ''}
          </div>
        </div>
        <ChipEstadoAbono a={a} graciaDias={panel.config.abonoGraciaDias} />
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {a.patentes.map((p) => (
          <span key={p} className={`inline-flex items-center gap-1 rounded-lg ${a.adentro === p ? 'ring-2 ring-ok' : ''}`}>
            <Patente p={p} size="sm" />
          </span>
        ))}
        {estadia && (
          <span className="text-xs text-ok font-semibold flex items-center gap-1">
            <Icono n="in" className="w-3.5 h-3.5" />adentro desde {hhmm(estadia.entradaEn)}{estadia.origen === 'camara' ? ' · cámara' : ''}
          </span>
        )}
      </div>
      {a.notas && <div className="text-xs text-muted">{a.notas}</div>}
      <div className="flex flex-wrap gap-2">
        {a.activo && !exento && (
          <button type="button" onClick={() => $hoja.set({ tipo: 'cuota', id: a.id })} className={`${a.estado === 'al_dia' ? B.soft : B.ok} py-2 text-sm`}>
            <Icono n="wallet" className="w-4 h-4" />Cobrar cuota
          </button>
        )}
        {estadia && (
          <button type="button" disabled={enviando} onClick={salida} className={`${B.soft} py-2 text-sm`}>
            <Icono n="out" className="w-4 h-4" />Registrar salida
          </button>
        )}
        {admin && (
          <button type="button" onClick={() => $hoja.set({ tipo: 'abonado', id: a.id })} className={`${B.ghost} text-sm ml-auto`}>
            <Icono n="edit" className="w-4 h-4" />Editar
          </button>
        )}
      </div>
    </div>
  );
}
