import { useState } from 'react';
import { fmtPesos } from '../../lib/formato';

/**
 * Barras de una sola serie (facturación por hora o por día).
 * Barras finas con punta redondeada, grilla tenue, rótulo solo en el máximo y detalle al pasar o tocar.
 */
export function Barras({ datos, unidad }: { datos: { etiqueta: string; valor: number; cantidad: number }[]; unidad: string }) {
  const [activo, setActivo] = useState<number | null>(null);
  const max = Math.max(1, ...datos.map((d) => d.valor));
  const iMax = datos.findIndex((d) => d.valor === max);
  const salto = datos.length > 16 ? Math.ceil(datos.length / 8) : 1; // rótulos del eje sin amontonarse
  const sel = activo != null ? datos[activo] : null;
  return (
    <div className="barras">
      <div className="min-h-6 text-sm" aria-live="polite">
        {sel ? (
          <span><b className="num">{fmtPesos(sel.valor)}</b> <span className="text-muted">· {sel.cantidad} ticket{sel.cantidad === 1 ? '' : 's'} · {sel.etiqueta}{unidad}</span></span>
        ) : (
          <span className="text-muted">Pasá o tocá una barra para ver el detalle</span>
        )}
      </div>
      <div className="area" role="list" onMouseLeave={() => setActivo(null)}>
        <span className="guia" style={{ bottom: '100%' }} />
        <span className="guia" style={{ bottom: '50%' }} />
        {datos.map((d, i) => (
          <button type="button" role="listitem" key={d.etiqueta} className={`col ${activo === i ? 'on' : ''}`}
            onMouseEnter={() => setActivo(i)} onFocus={() => setActivo(i)} onClick={() => setActivo(activo === i ? null : i)}
            aria-label={`${d.etiqueta}${unidad}: ${fmtPesos(d.valor)}, ${d.cantidad} tickets`}>
            <span className="barra" style={{ height: d.valor ? `${Math.max(3, (d.valor / max) * 100)}%` : '0%' }} />
            {i === iMax && d.valor > 0 && activo == null && <span className="pico num">{fmtPesos(d.valor)}</span>}
          </button>
        ))}
      </div>
      <div className="eje">
        {datos.map((d, i) => <span key={d.etiqueta}>{i % salto === 0 ? d.etiqueta : ''}</span>)}
      </div>
    </div>
  );
}
