import type { ReactNode } from 'react';
import { esMercosur, esSinPatente, formatearPatente, patenteValida } from '../../lib/patente';
import { Icono, type NombreIcono } from './Icono';

export const card = 'bg-surface border border-line rounded-2xl';
export const inputCls =
  'w-full rounded-xl border border-line bg-surface px-3.5 py-3 text-ink placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-brand focus:border-transparent';

const btn = 'inline-flex items-center justify-center gap-2 rounded-xl font-semibold transition active:scale-[.98] disabled:opacity-50 disabled:pointer-events-none';
export const B = {
  primary: `${btn} bg-brand text-brandink px-4 py-3 hover:brightness-110`,
  ok: `${btn} bg-ok text-white px-4 py-3 hover:brightness-110`,
  soft: `${btn} bg-surface2 text-ink border border-line px-4 py-3 hover:border-muted`,
  ghost: 'inline-flex items-center justify-center gap-2 rounded-xl text-muted font-medium px-3 py-2 hover:text-ink hover:bg-surface2 transition',
  danger: `${btn} bg-danger text-white px-4 py-3`,
};

export function Patente({ p, size = 'md' }: { p: string; size?: 'sm' | 'md' | 'lg' }) {
  // Ticket sin patente: se muestra como chapa "SIN PATENTE" (se busca por N° de ticket)
  if (esSinPatente(p))
    return (
      <span className={`plate ${size} old`} aria-label="Sin patente" title={`Ticket sin patente (${p})`}>
        <span className="txt">SIN PATENTE</span>
      </span>
    );
  const vieja = patenteValida(p) && !esMercosur(p);
  return (
    <span className={`plate ${size} ${vieja ? 'old' : ''}`} aria-label={`Patente ${p}`}>
      <span className="band" aria-hidden="true">REPÚBLICA ARGENTINA</span>
      <span className="txt">{formatearPatente(p)}</span>
    </span>
  );
}

export type Tono = 'neutral' | 'brand' | 'ok' | 'warn' | 'danger';
const TONOS: Record<Tono, string> = {
  neutral: 'bg-surface2 text-muted border-line',
  brand: 'bg-brandsoft text-brand border-transparent',
  ok: 'bg-oksoft text-ok border-transparent',
  warn: 'bg-warnsoft text-warn border-transparent',
  danger: 'bg-dangersoft text-danger border-transparent',
};
export const TONO_AVISO: Record<'ok' | 'warn' | 'danger' | 'brand', string> = {
  ok: 'bg-oksoft text-ok',
  warn: 'bg-warnsoft text-warn',
  danger: 'bg-dangersoft text-danger',
  brand: 'bg-brandsoft text-brand',
};

export function Chip({ children, tono = 'neutral', icono }: { children: ReactNode; tono?: Tono; icono?: NombreIcono }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-semibold whitespace-nowrap ${TONOS[tono]}`}>
      {icono && <Icono n={icono} className="w-3.5 h-3.5" />}
      {children}
    </span>
  );
}

export function Kpi({ label, valor, sub, icono }: { label: string; valor: ReactNode; sub?: ReactNode; icono?: NombreIcono }) {
  return (
    <div className={`${card} p-4 flex flex-col gap-1 min-w-0`}>
      <div className="flex items-center gap-2 text-muted">
        {icono && <Icono n={icono} className="w-4 h-4" />}
        <span className="label">{label}</span>
      </div>
      <div className="font-display text-2xl font-semibold num truncate">{valor}</div>
      {sub && <div className="text-xs text-muted truncate">{sub}</div>}
    </div>
  );
}

export function Vacio({ icono, titulo, texto, children }: { icono: NombreIcono; titulo: string; texto: string; children?: ReactNode }) {
  return (
    <div className={`${card} p-8 text-center flex flex-col items-center gap-2`}>
      <div className="w-12 h-12 rounded-full bg-surface2 flex items-center justify-center text-muted">
        <Icono n={icono} className="w-6 h-6" />
      </div>
      <div className="font-semibold">{titulo}</div>
      <div className="text-sm text-muted max-w-xs">{texto}</div>
      {children}
    </div>
  );
}

export function Aviso({ tono, icono, children, accion }: { tono: keyof typeof TONO_AVISO; icono: NombreIcono; children: ReactNode; accion?: ReactNode }) {
  return (
    <div className={`rounded-xl px-4 py-3 flex items-center gap-3 text-sm ${TONO_AVISO[tono]}`}>
      <Icono n={icono} />
      <div className="flex-1 min-w-0">{children}</div>
      {accion}
    </div>
  );
}

/** Grupo de opciones tipo "botones" (radio accesible). */
export function Opciones<T extends string | number>({
  nombre,
  valor,
  onChange,
  opciones,
  columnas = 3,
}: {
  nombre: string;
  valor: T;
  onChange: (v: T) => void;
  opciones: { v: T; titulo: ReactNode; sub?: ReactNode; icono?: NombreIcono }[];
  columnas?: number;
}) {
  return (
    <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${columnas}, minmax(0, 1fr))` }} role="radiogroup">
      {opciones.map((o) => (
        <label key={String(o.v)} className="cursor-pointer">
          <input type="radio" name={nombre} value={String(o.v)} checked={valor === o.v} onChange={() => onChange(o.v)} className="peer sr-only" />
          <div className="rounded-xl border border-line p-2.5 flex flex-col items-center gap-1 text-center text-sm font-medium peer-checked:border-brand peer-checked:bg-brandsoft peer-checked:text-brand peer-focus-visible:ring-2 peer-focus-visible:ring-brand">
            {o.icono && <Icono n={o.icono} />}
            <span className="font-semibold">{o.titulo}</span>
            {o.sub && <span className="text-xs text-muted num">{o.sub}</span>}
          </div>
        </label>
      ))}
    </div>
  );
}
