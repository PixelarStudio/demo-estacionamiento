import { useEffect, useRef, type ReactNode } from 'react';
import { B } from './base';
import { Icono } from './Icono';

/**
 * Hoja modal sobre <dialog> nativo: en celular sube desde abajo, en pantallas grandes
 * queda centrada. Escape y tocar afuera la cierran; el foco queda atrapado adentro.
 */
export function Hoja({ abierta, onCerrar, children, ancho = 'sm:max-w-lg' }: { abierta: boolean; onCerrar: () => void; children: ReactNode; ancho?: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (abierta && !d.open) d.showModal();
    if (!abierta && d.open) d.close();
  }, [abierta]);

  return (
    <dialog
      ref={ref}
      className="hoja"
      onCancel={(e) => {
        e.preventDefault();
        onCerrar();
      }}
      onClick={(e) => e.target === ref.current && onCerrar()}
    >
      <div className={`bg-surface text-ink w-full ${ancho} sm:w-[32rem] rounded-t-3xl sm:rounded-3xl max-h-[92dvh] overflow-y-auto pb-safe`}>
        <div className="sm:hidden flex justify-center pt-2" aria-hidden="true">
          <div className="w-10 h-1.5 rounded-full bg-line" />
        </div>
        <div className="p-5 sm:p-6">{abierta && children}</div>
      </div>
    </dialog>
  );
}

export function EncabezadoHoja({ titulo, sub, onCerrar }: { titulo: ReactNode; sub?: ReactNode; onCerrar: () => void }) {
  return (
    <div className="flex items-start gap-3 mb-4">
      <div className="flex-1 min-w-0">
        <h2 className="font-display text-xl font-semibold">{titulo}</h2>
        {sub && <div className="text-sm text-muted">{sub}</div>}
      </div>
      <button type="button" onClick={onCerrar} className={`${B.ghost} -mr-2 -mt-1`} aria-label="Cerrar">
        <Icono n="x" />
      </button>
    </div>
  );
}
