import { ocupados } from '../lib/abonos';
import { fechaLarga, hhmmss } from '../lib/formato';
import type { Panel } from '../lib/tipos';
import { useStore } from '@nanostores/react';
import { $conectado, useAhora, usePanel } from './store';
import { Icono } from './ui/Icono';

/** Barra superior: título, fecha y hora en vivo, ocupación y estado de la caja. */
export default function Cabecera({ inicial, titulo }: { inicial: Panel; titulo: string }) {
  const panel = usePanel(inicial);
  const ahora = useAhora(inicial.ahora);
  const conectado = useStore($conectado);
  const ocup = ocupados(panel);
  const cap = panel.config.capacidad;
  const punto = ocup >= cap ? 'bg-danger' : ocup / cap > 0.8 ? 'bg-warn' : 'bg-ok';
  return (
    <div className="gutter py-3 flex items-center gap-3 max-w-[1400px] mx-auto w-full">
      <a href="/" className="md:hidden w-9 h-9 rounded-xl bg-brand text-white font-display font-bold text-lg flex items-center justify-center shrink-0" aria-label="Inicio">P</a>
      <div className="flex-1 min-w-0">
        <h1 className="font-display text-lg md:text-2xl font-semibold leading-tight truncate">{titulo}</h1>
        <div className="text-xs text-navmuted md:text-muted num truncate first-letter:uppercase">
          {fechaLarga(ahora)} · <span suppressHydrationWarning>{hhmmss(ahora)}</span>
        </div>
      </div>
      {!conectado && (
        <span role="status" className="flex items-center gap-1.5 rounded-full px-3 py-1.5 bg-danger text-white text-sm font-semibold" title="No se llega al sistema. Los datos en pantalla pueden estar desactualizados.">
          <Icono n="alert" className="w-4 h-4" />Sin conexión
        </span>
      )}
      <a href="/playa" className="flex items-center gap-2 rounded-full px-3 py-1.5 bg-white/10 md:bg-surface md:border md:border-line text-sm font-semibold num" title="Ocupación de la playa">
        <span className={`w-2 h-2 rounded-full ${punto}`} aria-hidden="true" />
        {ocup}/{cap}
        <span className="sr-only">lugares ocupados</span>
      </a>
      <a href="/caja" className={`hidden sm:flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-semibold ${panel.caja ? 'bg-oksoft text-ok' : 'bg-warnsoft text-warn'}`}>
        <Icono n={panel.caja ? 'wallet' : 'lock'} className="w-4 h-4" />
        {panel.caja ? 'Caja abierta' : 'Caja cerrada'}
      </a>
    </div>
  );
}
