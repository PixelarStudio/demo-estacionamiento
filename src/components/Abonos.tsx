/** Hojas del módulo de abonados: alta/edición (administradores) y cobro de la cuota (cualquier usuario). */
import { useState, type SubmitEvent } from 'react';
import { actions } from 'astro:actions';
import { ESTADO_ABONO, fmtDia, MOTIVOS_SIN_CARGO, periodoPago } from '../lib/abonos';
import { fmtPesos, isoDia, MEDIOS, type Medio } from '../lib/formato';
import { normalizarPatente, patenteValida } from '../lib/patente';
import type { Abonado, Panel, TipoAbonado } from '../lib/tipos';
import { $hoja, avisar, ejecutar, imprimir } from './store';
import { Aviso, B, Chip, Opciones, Patente, inputCls } from './ui/base';
import { EncabezadoHoja } from './ui/Hoja';
import { Icono } from './ui/Icono';

export function ChipEstadoAbono({ a, graciaDias }: { a: Pick<Abonado, 'estado' | 'vigenteHasta' | 'exentoHasta'>; graciaDias?: number }) {
  const e = ESTADO_ABONO[a.estado];
  const detalle =
    a.estado === 'exento'
      ? a.exentoHasta ? ` · hasta ${fmtDia(a.exentoHasta).slice(0, 5)}` : ' · siempre'
      : a.estado === 'fin'
        ? a.exentoHasta ? ` · ${fmtDia(a.exentoHasta).slice(0, 5)}` : ''
        : a.estado === 'baja' || !a.vigenteHasta ? '' : a.estado === 'al_dia' ? ` · hasta ${fmtDia(a.vigenteHasta).slice(0, 5)}` : ` · venció ${fmtDia(a.vigenteHasta).slice(0, 5)}`;
  const icono = a.estado === 'al_dia' || a.estado === 'exento' ? 'check' : a.estado === 'baja' || a.estado === 'fin' ? undefined : 'alert';
  return (
    <span title={a.estado === 'gracia' && graciaDias ? `Se le reconoce la cuota hasta ${graciaDias} días después del vencimiento` : undefined}>
      <Chip tono={e.tono} icono={icono}>{e.texto}{detalle}</Chip>
    </span>
  );
}

/* ---------- Alta / edición ---------- */
export function FormAbonado({ panel, id, onCerrar }: { panel: Panel; id: number | null; onCerrar: () => void }) {
  const previo = id != null ? panel.abonados.find((a) => a.id === id) : undefined;
  const [tipo, setTipo] = useState<TipoAbonado>(previo?.tipo ?? 'abonado');
  const motivoPrevio = previo?.motivo ?? '';
  const esSugerido = (MOTIVOS_SIN_CARGO as readonly string[]).includes(motivoPrevio);
  const [motivo, setMotivo] = useState(esSugerido ? motivoPrevio : motivoPrevio ? 'otro' : 'Dueño');
  const [otroMotivo, setOtroMotivo] = useState(esSugerido ? '' : motivoPrevio);
  const [exentoHasta, setExentoHasta] = useState(previo?.exentoHasta ?? '');
  const [nombre, setNombre] = useState(previo?.nombre ?? '');
  const [telefono, setTelefono] = useState(previo?.telefono ?? '');
  const [notas, setNotas] = useState(previo?.notas ?? '');
  const [cuota, setCuota] = useState(previo ? String(previo.cuotaMensual) : '');
  const [vigente, setVigente] = useState(previo?.vigenteHasta ?? '');
  const [patentes, setPatentes] = useState<string[]>(previo?.patentes.length ? previo.patentes : ['']);
  const [enviando, setEnviando] = useState(false);

  if (id != null && !previo) return <EncabezadoHoja titulo="No se encontró el abonado" onCerrar={onCerrar} />;

  const normalizadas = patentes.map(normalizarPatente);
  const otroDueno = (p: string) => (p ? panel.abonados.find((a) => a.id !== id && a.patentes.includes(p)) : undefined);
  const setPat = (i: number, v: string) => setPatentes((l) => l.map((x, j) => (j === i ? normalizarPatente(v) : x)));

  async function enviar(e: SubmitEvent) {
    e.preventDefault();
    const lista = normalizadas.filter(Boolean);
    const mala = lista.find((p) => !patenteValida(p));
    if (!lista.length || mala) {
      avisar(mala ? `"${mala}" no es una patente válida. Usá AB123CD o ABC123.` : 'Cargá al menos una patente.', 'error');
      return;
    }
    const exento = tipo === 'exento';
    const motivoFinal = motivo === 'otro' ? otroMotivo.trim() : motivo;
    if (exento && motivoFinal.length < 2) {
      avisar('Elegí por qué no paga.', 'error');
      return;
    }
    setEnviando(true);
    const r = await ejecutar(
      actions.guardarAbonado({
        id: id ?? undefined,
        tipo,
        nombre,
        telefono,
        notas,
        cuotaMensual: exento ? 0 : Math.round(Number(cuota) || 0),
        vigenteHasta: exento ? null : vigente || null,
        motivo: exento ? motivoFinal : '',
        exentoHasta: exento ? exentoHasta || null : null,
        patentes: lista,
      }),
    );
    setEnviando(false);
    if (!r) return;
    avisar(previo ? 'Datos actualizados' : exento ? `${nombre} cargado sin cargo: la cámara lo deja pasar sin ticket` : `Abonado ${nombre} cargado`);
    onCerrar();
  }

  async function cambiarActivo() {
    if (!previo) return;
    setEnviando(true);
    const r = await ejecutar(actions.activarAbonado({ id: previo.id, activo: !previo.activo }));
    setEnviando(false);
    if (!r) return;
    avisar(previo.activo ? `${previo.nombre} dado de baja: sus patentes vuelven a pasar por la cabina` : `${previo.nombre} reactivado`, previo.activo ? 'warn' : 'ok');
    onCerrar();
  }

  const exento = tipo === 'exento';
  return (
    <form onSubmit={enviar} className="flex flex-col gap-4">
      <EncabezadoHoja
        titulo={previo ? `Editar ${previo.nombre}` : exento ? 'Nuevo vehículo sin cargo' : 'Nuevo abonado'}
        sub="Sus patentes entran y salen sin ticket. La cámara las reconoce sola."
        onCerrar={onCerrar}
      />
      <Opciones
        nombre="tipo-abonado"
        valor={tipo}
        onChange={setTipo}
        columnas={2}
        opciones={[
          { v: 'abonado', titulo: 'Abonado mensual', sub: 'paga una cuota' },
          { v: 'exento', titulo: 'Sin cargo', sub: 'no paga la estadía' },
        ]}
      />
      <label className="flex flex-col gap-1.5">
        <span className="text-sm font-medium">{exento ? '¿Quién es?' : 'Nombre'}</span>
        <input
          value={nombre}
          onChange={(e) => setNombre(e.target.value)}
          className={inputCls}
          placeholder={exento ? 'Ej.: electricista de la obra' : undefined}
          required
          minLength={2}
          maxLength={80}
          autoFocus={!previo}
          autoComplete="off"
        />
      </label>
      <div>
        <div className="text-sm font-medium mb-1.5">Patentes <span className="text-muted font-normal">(hasta 5 autos)</span></div>
        <div className="flex flex-col gap-2">
          {patentes.map((p, i) => {
            const n = normalizadas[i];
            const dueno = otroDueno(n);
            return (
              <div key={i}>
                <div className="flex gap-2">
                  <input
                    value={p}
                    onChange={(e) => setPat(i, e.target.value)}
                    className={`${inputCls} font-plate uppercase tracking-wider text-lg`}
                    placeholder="AB123CD"
                    autoCapitalize="characters"
                    autoComplete="off"
                    autoCorrect="off"
                    spellCheck={false}
                    maxLength={9}
                    aria-label={`Patente ${i + 1}`}
                  />
                  {patentes.length > 1 && (
                    <button type="button" onClick={() => setPatentes((l) => l.filter((_, j) => j !== i))} className={B.ghost} aria-label={`Quitar patente ${i + 1}`}>
                      <Icono n="x" />
                    </button>
                  )}
                </div>
                {n && !patenteValida(n) && <div className="text-xs text-muted mt-1">Formatos: AB123CD o ABC123</div>}
                {dueno && <div className="text-xs text-danger mt-1">Ya está cargada en {dueno.nombre}</div>}
              </div>
            );
          })}
        </div>
        {patentes.length < 5 && (
          <button type="button" onClick={() => setPatentes((l) => [...l, ''])} className={`${B.ghost} mt-1 -ml-3`}>
            <Icono n="plus" className="w-4 h-4" />Agregar otro auto
          </button>
        )}
      </div>
      {exento ? (
        <>
          <div>
            <div className="text-sm font-medium mb-1.5">¿Por qué no paga?</div>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Motivo">
              {[...MOTIVOS_SIN_CARGO, 'otro'].map((m) => (
                <label key={m} className="cursor-pointer">
                  <input type="radio" name="motivo-ab" value={m} checked={motivo === m} onChange={() => setMotivo(m)} className="peer sr-only" />
                  <span className="inline-flex rounded-full border border-line px-3.5 py-2 text-sm font-medium peer-checked:border-brand peer-checked:bg-brandsoft peer-checked:text-brand peer-focus-visible:ring-2 peer-focus-visible:ring-brand">
                    {m === 'otro' ? 'Otro…' : m}
                  </span>
                </label>
              ))}
            </div>
            {motivo === 'otro' && <input value={otroMotivo} onChange={(e) => setOtroMotivo(e.target.value)} className={`${inputCls} mt-2`} placeholder="Motivo" maxLength={60} />}
          </div>
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-medium">Sin cargo hasta <span className="text-muted font-normal">(vacío = siempre)</span></span>
            <input value={exentoHasta} onChange={(e) => setExentoHasta(e.target.value)} type="date" className={`${inputCls} num`} />
          </label>
        </>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-medium">Cuota mensual</span>
              <div className="relative">
                <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted">$</span>
                <input value={cuota} onChange={(e) => setCuota(e.target.value)} type="number" inputMode="numeric" min={0} step={1} className={`${inputCls} num pl-7`} required />
              </div>
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-medium">Pagado hasta</span>
              <input value={vigente} onChange={(e) => setVigente(e.target.value)} type="date" className={`${inputCls} num`} />
            </label>
          </div>
          <p className="text-xs text-muted -mt-2">
            "Pagado hasta" sirve para cargar a los abonados que ya pagaron el mes. Después se actualiza solo con cada cobro de cuota.
          </p>
        </>
      )}
      <label className="flex flex-col gap-1.5">
        <span className="text-sm font-medium">Teléfono</span>
        <input value={telefono} onChange={(e) => setTelefono(e.target.value)} className={inputCls} maxLength={40} inputMode="tel" autoComplete="off" />
      </label>
      <label className="flex flex-col gap-1.5">
        <span className="text-sm font-medium">Notas</span>
        <textarea value={notas} onChange={(e) => setNotas(e.target.value)} className={inputCls} rows={2} maxLength={300} placeholder="Ej.: auto de la empresa, deja la llave" />
      </label>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={onCerrar} className={B.soft}>Cancelar</button>
        <button disabled={enviando} className={B.primary}><Icono n="check" />Guardar</button>
      </div>
      {previo && (
        <button type="button" disabled={enviando} onClick={cambiarActivo} className={`${B.ghost} ${previo.activo ? 'text-danger' : 'text-ok'}`}>
          {previo.activo ? 'Dar de baja (sus autos vuelven a pagar ticket)' : 'Reactivar'}
        </button>
      )}
    </form>
  );
}

/* ---------- Cobro de cuota ---------- */
export function CobrarCuota({ panel, id, ahora, onCerrar }: { panel: Panel; id: number; ahora: number; onCerrar: () => void }) {
  const a = panel.abonados.find((x) => x.id === id);
  const [meses, setMeses] = useState(1);
  const [medio, setMedio] = useState<Medio>('efectivo');
  const [enviando, setEnviando] = useState(false);
  if (!a) return <EncabezadoHoja titulo="No se encontró el abonado" onCerrar={onCerrar} />;

  const { desde, hasta } = periodoPago(a.vigenteHasta, isoDia(ahora), panel.config.abonoGraciaDias, meses);
  const total = a.cuotaMensual * meses;

  async function cobrar() {
    setEnviando(true);
    const r = await ejecutar(actions.cobrarAbono({ abonadoId: id, meses, medio }));
    setEnviando(false);
    if (!r) return;
    const pago = { ...r.pago, patentes: a!.patentes, en: Date.now() };
    avisar(`Cuota cobrada: ${fmtPesos(pago.monto)} · ${a!.nombre} al día hasta el ${fmtDia(pago.hasta)}`);
    $hoja.set({ tipo: 'comprobante', titulo: 'Cuota cobrada', sub: `${a!.nombre} · hasta ${fmtDia(pago.hasta)}`, doc: { tipo: 'abono', pago } });
    if (window.matchMedia('(min-width: 1024px)').matches) imprimir({ tipo: 'abono', pago });
  }

  return (
    <div className="flex flex-col gap-4">
      <EncabezadoHoja titulo={`Cobrar cuota · ${a.nombre}`} sub={<span className="inline-flex flex-wrap gap-1.5 mt-1">{a.patentes.map((p) => <Patente key={p} p={p} size="sm" />)}</span>} onCerrar={onCerrar} />
      <div className="flex items-center gap-2 text-sm">
        <span className="text-muted">Estado actual:</span>
        <ChipEstadoAbono a={a} />
      </div>
      {!panel.caja && (
        <Aviso tono="warn" icono="lock" accion={<a href="/caja" className="font-semibold underline">Abrir</a>}>
          La caja está cerrada. Abrila para poder cobrar.
        </Aviso>
      )}
      {a.cuotaMensual <= 0 && <Aviso tono="warn" icono="alert">No tiene cuota mensual cargada. Un administrador la puede cargar en "Editar".</Aviso>}
      <div>
        <div className="text-sm font-medium mb-1.5">Meses</div>
        <Opciones nombre="meses" valor={meses} onChange={setMeses} columnas={4} opciones={[1, 2, 3, 6].map((m) => ({ v: m, titulo: m === 1 ? '1 mes' : `${m} meses`, sub: fmtPesos(a.cuotaMensual * m) }))} />
      </div>
      <div>
        <div className="text-sm font-medium mb-1.5">Medio de pago</div>
        <Opciones nombre="medio-abono" valor={medio} onChange={setMedio} columnas={3} opciones={(Object.keys(MEDIOS) as Medio[]).map((m) => ({ v: m, titulo: MEDIOS[m], icono: m === 'efectivo' ? 'cash' : m === 'tarjeta' ? 'card' : 'transfer' }))} />
      </div>
      <div className="rounded-2xl bg-surface2 p-4 flex items-center gap-3">
        <div className="flex-1 text-sm">
          <div className="text-muted">Cubre del</div>
          <div className="font-semibold num">{fmtDia(desde)} al {fmtDia(hasta)}</div>
        </div>
        <b className="font-display text-2xl num">{fmtPesos(total)}</b>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={onCerrar} className={B.soft}>Cancelar</button>
        <button type="button" disabled={enviando || !panel.caja || a.cuotaMensual <= 0} onClick={cobrar} className={B.ok}><Icono n="wallet" />Cobrar {fmtPesos(total)}</button>
      </div>
    </div>
  );
}
