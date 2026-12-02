import { useState, type SubmitEvent } from 'react';
import { actions } from 'astro:actions';
import { fmtPesos } from '../../lib/formato';
import { calcularCobro } from '../../lib/tarifa';
import type { Config, Panel } from '../../lib/tipos';
import { $hoja, avisar, ejecutar, useAhora, usePanel } from '../store';
import { TicketIngreso } from '../tickets/Impresos';
import { B, Chip, Opciones, card, inputCls } from '../ui/base';
import { Icono } from '../ui/Icono';

/** Cobros reales del sistema anterior: sirven de prueba de que la regla está bien configurada. */
const CASOS = [
  ['AAA123', '16:50:09', '16:50:38', 3000], ['I481ZR', '07:50:31', '16:39:51', 15000], ['HJK250', '13:37:49', '16:38:25', 9000],
  ['AD680Z', '16:25:08', '16:34:47', 3000], ['AD524U', '15:41:12', '16:31:15', 3000], ['AA429E', '15:21:37', '16:30:42', 3000],
  ['C384QC', '14:02:32', '16:18:21', 7500], ['AD443U', '15:37:11', '16:05:12', 3000],
] as const;
const REGLAS_REF = { primerCorteMin: 60, fraccionMin: 30, toleranciaMin: 9, estadiaHoras: 5 };
const aMs = (s: string) => { const [h, m, x] = s.split(':').map(Number); return ((h * 60 + m) * 60 + x) * 1000; };

type CamposNum = 'primerCorteMin' | 'fraccionMin' | 'toleranciaMin' | 'estadiaHoras' | 'ventanaSalidaMin' | 'capacidad';

export default function Ajustes({ inicial }: { inicial: Panel }) {
  const panel = usePanel(inicial);
  const ahora = useAhora(inicial.ahora);
  const [cfg, setCfg] = useState<Config>(inicial.config);
  const [precios, setPrecios] = useState(() => Object.fromEntries(inicial.tarifas.map((t) => [t.id, String(t.precioHora)])));
  const [enviando, setEnviando] = useState(false);

  const set = <K extends keyof Config>(k: K, v: Config[K]) => setCfg((c) => ({ ...c, [k]: v }));
  const precioAuto = Number(precios[panel.tarifas[0]?.id] ?? 0);
  const ejemplo = calcularCobro(0, 135 * 60_000, precioAuto, cfg);
  const casos = CASOS.map(([p, e, s, esperado]) => ({ p, e, s, esperado, r: calcularCobro(aMs(e), aMs(s), 3000, REGLAS_REF) }));
  const okN = casos.filter((x) => x.r.monto === x.esperado).length;

  async function guardar(e: SubmitEvent) {
    e.preventDefault();
    setEnviando(true);
    const r = await ejecutar(actions.guardarAjustes({ config: cfg, precios: panel.tarifas.map((t) => ({ id: t.id, precioHora: Math.round(Number(precios[t.id]) || 0) })) }));
    setEnviando(false);
    if (r) avisar('Cambios guardados');
  }

  // Se llama como función (no como componente) para que el campo no pierda el foco al escribir
  const num = (k: CamposNum, l: string) => (
    <label className="flex flex-col gap-1.5">
      <span className="text-sm font-medium">{l}</span>
      <input type="number" inputMode="numeric" min={0} step={1} value={cfg[k]} onChange={(e) => set(k, Math.round(Number(e.target.value)))} className={`${inputCls} num`} required />
    </label>
  );

  return (
    <form onSubmit={guardar} className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px] items-start">
      <div className="flex flex-col gap-4 min-w-0">
        <section className={`${card} p-5 sm:p-6`}>
          <h2 className="font-display text-lg font-semibold">Reglas de cobro</h2>
          <p className="text-sm text-muted mb-4">Ejemplo con estos valores: 2 h 15 min de {panel.tarifas[0]?.codigo ?? 'AUTO'} = <b className="text-ink num">{fmtPesos(ejemplo.monto)}</b>.</p>
          <div className="grid gap-3 grid-cols-2 md:grid-cols-3">
            {num('primerCorteMin', 'Primera hora (min)')}
            {num('fraccionMin', 'Fracción (min)')}
            {num('toleranciaMin', 'Tolerancia (min)')}
            {num('estadiaHoras', 'Tope de estadía (h)')}
            {num('ventanaSalidaMin', 'Salida tras pago a pie (min)')}
            {num('capacidad', 'Capacidad (lugares)')}
          </div>
        </section>
        <section className={`${card} p-5 sm:p-6`}>
          <h2 className="font-display text-lg font-semibold mb-4">Tarifas por hora</h2>
          <div className="grid gap-3 grid-cols-2 md:grid-cols-3">
            {panel.tarifas.map((t) => (
              <label key={t.id} className="flex flex-col gap-1.5">
                <span className="text-sm font-medium">{t.codigo}</span>
                <div className="relative">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted">$</span>
                  <input type="number" inputMode="numeric" min={0} step={1} value={precios[t.id]} onChange={(e) => setPrecios((p) => ({ ...p, [t.id]: e.target.value }))} className={`${inputCls} num pl-7`} required />
                </div>
              </label>
            ))}
          </div>
        </section>
        <section className={`${card} p-5 sm:p-6`}>
          <h2 className="font-display text-lg font-semibold">Cámara de entrada</h2>
          <p className="text-sm text-muted mb-4">
            Los abonados y los vehículos sin cargo entran solos, sin ticket. Esto define qué pasa con una patente que el sistema no conoce.
          </p>
          <Opciones
            nombre="camara-confirma"
            valor={cfg.camaraConfirma ? 'cabina' : 'auto'}
            onChange={(v) => set('camaraConfirma', v === 'cabina')}
            columnas={2}
            opciones={[
              { v: 'auto', titulo: 'Ticket automático', sub: 'el ticket queda en la cabina; "No paga" se marca cuando sea' },
              { v: 'cabina', titulo: 'La cabina confirma', sub: 'un clic por auto: ticket o sin cargo' },
            ]}
          />
        </section>
        <section className={`${card} p-5 sm:p-6`}>
          <h2 className="font-display text-lg font-semibold">Abonados mensuales</h2>
          <p className="text-sm text-muted mb-4">Sus patentes entran y salen sin ticket. Se cargan en la sección Abonados.</p>
          <div className="grid gap-3 md:grid-cols-[200px_minmax(0,1fr)] items-start">
            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-medium">Días de gracia</span>
              <input type="number" inputMode="numeric" min={0} max={31} step={1} value={cfg.abonoGraciaDias} onChange={(e) => set('abonoGraciaDias', Math.round(Number(e.target.value)))} className={`${inputCls} num`} required />
              <span className="text-xs text-muted">Días después del vencimiento en que todavía se lo trata como al día (con aviso).</span>
            </label>
            <div>
              <div className="text-sm font-medium mb-1.5">Si entra con la cuota vencida</div>
              <Opciones
                nombre="abono-vencido"
                valor={cfg.abonoVencidoCobra ? 'ticket' : 'aviso'}
                onChange={(v) => set('abonoVencidoCobra', v === 'ticket')}
                columnas={2}
                opciones={[
                  { v: 'aviso', titulo: 'Entra igual y avisa', sub: 'sin ticket' },
                  { v: 'ticket', titulo: 'Paga ticket común', sub: 'hasta que pague la cuota' },
                ]}
              />
            </div>
          </div>
        </section>
        <section className={`${card} p-5 sm:p-6`}>
          <h2 className="font-display text-lg font-semibold mb-4">Datos del ticket</h2>
          <div className="grid gap-3 md:grid-cols-2">
            <label className="flex flex-col gap-1.5"><span className="text-sm font-medium">Nombre del negocio</span>
              <textarea value={cfg.negocio} onChange={(e) => set('negocio', e.target.value)} className={inputCls} rows={2} maxLength={80} required />
            </label>
            <label className="flex flex-col gap-1.5"><span className="text-sm font-medium">Pie del ticket</span>
              <textarea value={cfg.pie} onChange={(e) => set('pie', e.target.value)} className={inputCls} rows={3} maxLength={300} />
            </label>
            <label className="flex flex-col gap-1.5"><span className="text-sm font-medium">Dirección</span>
              <input value={cfg.direccion} onChange={(e) => set('direccion', e.target.value)} className={inputCls} maxLength={120} />
            </label>
            <label className="flex flex-col gap-1.5"><span className="text-sm font-medium">Teléfono</span>
              <input value={cfg.telefono} onChange={(e) => set('telefono', e.target.value)} className={inputCls} maxLength={60} inputMode="tel" />
            </label>
          </div>
          <label className="flex items-start gap-3 mt-4 p-4 rounded-xl bg-surface2">
            <input type="checkbox" checked={cfg.imprimirFoto} onChange={(e) => set('imprimirFoto', e.target.checked)} className="w-5 h-5 mt-0.5 accent-[var(--brand)]" />
            <span>
              <span className="font-semibold">Imprimir la foto del auto en el ticket</span><br />
              <span className="text-sm text-muted">Solo en ingresos por cámara. Sale en blanco y negro y usa unos 3–4 cm más de papel. La foto siempre queda guardada en el sistema.</span>
            </span>
          </label>
        </section>
        <div className="sticky bottom-24 md:bottom-4 z-20 flex justify-end">
          <button disabled={enviando} className={`${B.primary} shadow-lg px-6`}><Icono n="check" />Guardar cambios</button>
        </div>
        <section className={`${card} p-5 sm:p-6`}>
          <div className="flex flex-wrap items-center gap-2 mb-1">
            <h2 className="font-display text-lg font-semibold flex-1">Validar la regla con cobros reales</h2>
            <Chip tono={okN === casos.length ? 'ok' : 'danger'} icono={okN === casos.length ? 'check' : 'alert'}>{okN}/{casos.length} coinciden</Chip>
          </div>
          <p className="text-sm text-muted mb-3">Cobros del sistema anterior: primera hora entera, fracción de 30 min, tolerancia de 9 min, tope de 5 h, $3.000/h.</p>
          <div className="overflow-x-auto -mx-1">
            <table className="w-full text-sm num min-w-[480px]">
              <thead><tr className="text-left text-muted"><th className="py-2 px-1">Patente</th><th>Entrada</th><th>Salida</th><th>Min</th><th className="text-right">Calculado</th><th className="text-right">Cobrado</th><th /></tr></thead>
              <tbody>
                {casos.map((x) => (
                  <tr key={x.p} className="border-t border-line">
                    <td className="py-2 px-1 font-plate">{x.p}</td><td>{x.e}</td><td>{x.s}</td><td>{x.r.minutos}</td>
                    <td className="text-right">{fmtPesos(x.r.monto)}</td><td className="text-right">{fmtPesos(x.esperado)}</td>
                    <td className="pl-2">{x.r.monto === x.esperado ? <span className="text-ok"><Icono n="check" className="w-4 h-4" /></span> : <span className="text-danger"><Icono n="x" className="w-4 h-4" /></span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
        {panel.demo && (
          <section className={`${card} p-5 sm:p-6 flex flex-wrap items-center gap-3`}>
            <div className="flex-1 min-w-[200px]">
              <h2 className="font-display text-lg font-semibold">Datos de prueba</h2>
              <p className="text-sm text-muted">Vuelve la demo a los datos de ejemplo.</p>
            </div>
            <button type="button" onClick={() => $hoja.set({ tipo: 'reiniciar' })} className={`${B.soft} text-danger`}><Icono n="refresh" />Reiniciar demo</button>
          </section>
        )}
      </div>
      <aside className="hidden xl:block sticky top-[88px]">
        <div className="label mb-2">Vista previa del ticket</div>
        <div className="rounded-2xl overflow-hidden border border-line w-fit mx-auto shadow-sm">
          <TicketIngreso
            t={{ id: panel.proximoTicket, patente: 'AB123CD', tarifaId: 0, tarifa: panel.tarifas[0]?.codigo ?? 'AUTO', precioHora: precioAuto, ingresoEn: ahora, origen: 'camara', estado: 'en_playa', pagadoEn: null, salidaLimiteEn: null, salidaEn: null, minutos: null, horas: null, monto: null, medio: null, fotoUrl: null, patenteLeida: null, patenteARevisar: false }}
            c={cfg}
            demo
          />
        </div>
      </aside>
    </form>
  );
}
