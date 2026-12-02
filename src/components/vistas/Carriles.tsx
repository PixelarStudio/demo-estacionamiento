import type { Panel } from '../../lib/tipos';
import { Patente, card } from '../ui/base';
import { Icono } from '../ui/Icono';

/** Última lectura de cada cámara (entrada y salida), con las dos anteriores al costado. */
export function Carriles({ panel, ahora }: { panel: Panel; ahora: number }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {(['entrada', 'salida'] as const).map((cam) => {
        const lecturas = panel.eventos.filter((e) => e.camara === cam).sort((a, b) => b.recibidoEn - a.recibidoEn);
        const [ultima, ...previas] = lecturas;
        const hace = ultima ? Math.max(0, Math.floor((ahora - ultima.recibidoEn) / 60_000)) : 0;
        return (
          <a key={cam} href="/camaras" className={`${card} ld-carril`}>
            <span className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${cam === 'entrada' ? 'bg-brandsoft text-brand' : 'bg-oksoft text-ok'}`}>
              <Icono n={cam === 'entrada' ? 'in' : 'out'} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-2">
                <span className="label">Cámara {cam}</span>
                {ultima && <span className="text-xs text-muted">{hace < 1 ? 'recién' : `hace ${hace < 60 ? `${hace} min` : `${Math.floor(hace / 60)} h`}`}</span>}
              </span>
              {ultima ? (
                <>
                  <span className="block mt-1.5">{ultima.patente ? <Patente p={ultima.patente} size="md" /> : <span className="font-semibold">Sin lectura</span>}</span>
                  <span className={`block text-sm mt-1.5 truncate ${ultima.alerta ? 'text-danger font-medium' : 'text-muted'}`}>{ultima.mensaje}</span>
                </>
              ) : (
                <span className="block text-sm text-muted mt-1.5">Todavía no hay lecturas.</span>
              )}
            </span>
            {previas.length > 0 && (
              <span className="hidden xl:flex gap-1.5 items-center opacity-75">
                {previas.slice(0, 2).map((e) => (e.patente ? <Patente key={e.id} p={e.patente} size="sm" /> : null))}
              </span>
            )}
          </a>
        );
      })}
    </div>
  );
}
