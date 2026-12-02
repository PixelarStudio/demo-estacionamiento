/**
 * Ficha que se abre al tocar un cobro en la caja.
 * Cobro de ticket: el ticket completo, si la patente es de un abonado o sin cargo, y sus últimas visitas.
 * Cuota de abonado: el abonado, sus últimas cuotas y las últimas visitas de sus patentes.
 */
import { useEffect, useState } from 'react';
import { actions } from 'astro:actions';
import { dur, fecha, fmtPesos, hhmm, MEDIOS } from '../lib/formato';
import type { FichaDominio, Panel, VisitaFicha } from '../lib/tipos';
import { ChipEstadoAbono } from './Abonos';
import { ejecutar, imprimir } from './store';
import { B, Chip, Patente, type Tono } from './ui/base';
import { EncabezadoHoja } from './ui/Hoja';
import { Icono } from './ui/Icono';

const VISITA: Record<VisitaFicha['tipo'], [string, Tono]> = {
  ticket: ['Ticket', 'neutral'],
  anulado: ['Anulado', 'danger'],
  revisar: ['Para revisar', 'warn'],
  abonado: ['Abonado', 'brand'],
  sin_cargo: ['Sin cargo', 'ok'],
};

const ESTADO_TICKET: Record<string, [string, Tono]> = {
  en_playa: ['En la playa', 'brand'],
  pagado: ['Pagado, falta salir', 'ok'],
  cerrado: ['Pagado y salió', 'ok'],
  anulado: ['Anulado', 'danger'],
  revisar: ['Para revisar', 'warn'],
};

export function Ficha({ panel, ticketId, abonadoId, onCerrar }: { panel: Panel; ticketId?: number; abonadoId?: number; onCerrar: () => void }) {
  const [f, setF] = useState<FichaDominio | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let vivo = true;
    ejecutar(actions.fichaDominio(ticketId ? { ticketId } : { abonadoId })).then((r) => {
      if (!vivo) return;
      if (r) setF(r);
      else setError(true);
    });
    return () => {
      vivo = false;
    };
  }, [ticketId, abonadoId]);

  const titulo = f?.ticket ? `Ticket N° ${f.ticket.id}` : f?.abonado ? f.abonado.nombre : ticketId ? `Ticket N° ${ticketId}` : 'Abonado';
  if (!f)
    return (
      <div>
        <EncabezadoHoja titulo={titulo} onCerrar={onCerrar} />
        <div className="py-8 text-center text-sm text-muted" aria-live="polite">{error ? 'No se pudo cargar la ficha.' : 'Cargando…'}</div>
      </div>
    );

  const t = f.ticket;
  const a = f.abonado;
  return (
    <div className="flex flex-col gap-4">
      <EncabezadoHoja titulo={titulo} sub={t ? `Entró ${fecha(t.ingresoEn)} ${hhmm(t.ingresoEn)}` : a?.tipo === 'exento' ? `Sin cargo · ${a.motivo}` : 'Abonado mensual'} onCerrar={onCerrar} />

      {t && (
        <section className="rounded-2xl bg-surface2 p-4 flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Patente p={t.patente} />
            <Chip tono={ESTADO_TICKET[t.estado][1]}>{ESTADO_TICKET[t.estado][0]}</Chip>
          </div>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
            <Dato l="Entrada">{hhmm(t.ingresoEn)} · {t.origen === 'camara' ? 'cámara' : (t.ingresoPor ?? 'manual')}</Dato>
            <Dato l="Salida">{t.salidaEn ? `${hhmm(t.salidaEn)}` : t.estado === 'pagado' ? 'Todavía no salió' : '—'}</Dato>
            <Dato l="Tiempo">{t.minutos != null ? dur(t.minutos) : '—'}</Dato>
            <Dato l="Tarifa">{t.tarifa} · {fmtPesos(t.precioHora)}/h</Dato>
            <Dato l="Cobrado">{t.monto != null ? fmtPesos(t.monto) : '—'}{t.horas ? ` (${t.horas.toLocaleString('es-AR')} h)` : ''}</Dato>
            <Dato l="Medio">{t.medio ? MEDIOS[t.medio] : '—'}</Dato>
            <Dato l="Cobró">{t.cobradoPor ?? '—'}</Dato>
            <Dato l="Pagó">{t.pagadoEn ? hhmm(t.pagadoEn) : '—'}</Dato>
          </dl>
          {t.monto != null && (t.estado === 'pagado' || t.estado === 'cerrado') && (
            <button type="button" onClick={() => imprimir({ tipo: 'cobro', ticket: t })} className={`${B.soft} self-start text-sm`}>
              <Icono n="printer" />Reimprimir comprobante
            </button>
          )}
        </section>
      )}

      {a && (
        <section className="rounded-2xl bg-surface2 p-4 flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Icono n="id" className="w-5 h-5 text-brand" />
            {t && <b className="font-display">{a.nombre}</b>}
            <ChipEstadoAbono a={a} graciaDias={panel.config.abonoGraciaDias} />
          </div>
          {t && <p className="text-sm text-muted -mt-1">Esta patente está anotada como {a.tipo === 'exento' ? 'sin cargo' : 'abonado'}.</p>}
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
            <Dato l="Patentes">
              <span className="flex flex-wrap gap-1 mt-0.5">{a.patentes.map((p) => <Patente key={p} p={p} size="sm" />)}</span>
            </Dato>
            <Dato l="Ahora">{a.adentro ? `Adentro (${a.adentro})` : 'Afuera'}</Dato>
            {a.tipo === 'abonado' ? <Dato l="Cuota">{fmtPesos(a.cuotaMensual)} por mes</Dato> : <Dato l="Autorizó">{a.autorizadoPor ?? '—'}</Dato>}
            {a.telefono && <Dato l="Teléfono">{a.telefono}</Dato>}
          </dl>
        </section>
      )}

      {f.cuotas.length > 0 && (
        <section>
          <h3 className="label mb-2">Últimas cuotas</h3>
          <ul className="divide-y divide-line text-sm">
            {f.cuotas.map((c) => (
              <li key={c.id} className="py-2 flex items-center gap-3">
                <div className="flex-1 min-w-0">
                  <div className="truncate">{c.concepto}</div>
                  <div className="text-xs text-muted">{fecha(c.en)} {hhmm(c.en)} · {MEDIOS[c.medio]} · {c.por}</div>
                </div>
                <b className="num">{fmtPesos(c.monto)}</b>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section>
        <h3 className="label mb-2">Últimas visitas{t ? ' de esta patente' : ''}</h3>
        {f.visitas.length ? (
          <ul className="divide-y divide-line text-sm">
            {f.visitas.map((v) => {
              const actual = t && v.clave === `T-${t.id}`;
              return (
                <li key={v.clave} className={`py-2 flex items-center gap-3 ${actual ? 'font-medium' : ''}`}>
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="num">{fecha(v.entradaEn)} {hhmm(v.entradaEn)}{v.salidaEn ? ` → ${hhmm(v.salidaEn)}` : ''}</span>
                      <Chip tono={VISITA[v.tipo][1]}>{VISITA[v.tipo][0]}</Chip>
                      {v.adentro && <Chip tono="brand">Adentro</Chip>}
                      {actual && <span className="text-xs text-muted">(este)</span>}
                    </div>
                    {!t && <div className="text-xs text-muted font-plate">{v.patente}</div>}
                  </div>
                  <span className="num text-muted">{v.monto ? fmtPesos(v.monto) : v.tipo === 'abonado' || v.tipo === 'sin_cargo' ? 'no paga' : '—'}</span>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="text-sm text-muted">Sin visitas registradas.</div>
        )}
      </section>

      <button type="button" onClick={onCerrar} className={B.soft}>Listo</button>
    </div>
  );
}

function Dato({ l, children }: { l: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted">{l}</dt>
      <dd className="truncate">{children}</dd>
    </div>
  );
}
