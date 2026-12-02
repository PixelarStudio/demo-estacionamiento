/** Tickets térmicos de 80 mm: ingreso (con código de barras de la patente), comprobante de pago y cierre de caja. */
import { fmtDia } from '../../lib/abonos';
import { egresos, totalesPorMedio } from '../../lib/caja';
import { dur, fecha, fmtPesos, hhmm, hhmmss } from '../../lib/formato';
import { esSinPatente } from '../../lib/patente';
import type { Caja, Config, Ticket } from '../../lib/tipos';

const C39: Record<string, string> = {
  '0': 'nnnwwnwnn', '1': 'wnnwnnnnw', '2': 'nnwwnnnnw', '3': 'wnwwnnnnn', '4': 'nnnwwnnnw', '5': 'wnnwwnnnn', '6': 'nnwwwnnnn', '7': 'nnnwnnwnw', '8': 'wnnwnnwnn', '9': 'nnwwnnwnn',
  A: 'wnnnnwnnw', B: 'nnwnnwnnw', C: 'wnwnnwnnn', D: 'nnnnwwnnw', E: 'wnnnwwnnn', F: 'nnwnwwnnn', G: 'nnnnnwwnw', H: 'wnnnnwwnn', I: 'nnwnnwwnn', J: 'nnnnwwwnn',
  K: 'wnnnnnnww', L: 'nnwnnnnww', M: 'wnwnnnnwn', N: 'nnnnwnnww', O: 'wnnnwnnwn', P: 'nnwnwnnwn', Q: 'nnnnnnwww', R: 'wnnnnnwwn', S: 'nnwnnnwwn', T: 'nnnnwnwwn',
  U: 'wwnnnnnnw', V: 'nwwnnnnnw', W: 'wwwnnnnnn', X: 'nwnnwnnnw', Y: 'wwnnwnnnn', Z: 'nwwnwnnnn', '-': 'nwnnnnwnw', '*': 'nwnnwnwnn',
};

/** Código de barras Code39 (lo lee cualquier lector USB, como el sistema anterior). */
export function Code39({ texto }: { texto: string }) {
  const s = `*${texto}*`;
  let x = 0;
  const barras: { x: number; w: number }[] = [];
  for (const ch of s) {
    const p = C39[ch];
    if (!p) continue;
    [...p].forEach((w, i) => {
      const ancho = w === 'w' ? 3 : 1;
      if (i % 2 === 0) barras.push({ x, w: ancho });
      x += ancho;
    });
    x += 1;
  }
  return (
    <>
      <svg viewBox={`0 0 ${x} 50`} preserveAspectRatio="none" style={{ width: '100%', height: 48 }} fill="#000" role="img" aria-label={`Código de barras ${texto}`}>
        {barras.map((b, i) => <rect key={i} x={b.x} y={0} width={b.w} height={50} />)}
      </svg>
      <div style={{ textAlign: 'center', fontSize: 11, letterSpacing: 4 }}>{[...s].join(' ')}</div>
    </>
  );
}

/** Ilustración en blanco y negro para la demo (en la instalación real va la foto de la cámara). */
export function FotoSimulada({ patente, en }: { patente: string; en: number }) {
  return (
    <svg viewBox="0 0 240 130" style={{ width: '100%', display: 'block' }}>
      <defs>
        <pattern id="trama" width="3" height="3" patternUnits="userSpaceOnUse">
          <rect width="3" height="3" fill="#fff" />
          <circle cx="1.5" cy="1.5" r="1" fill="#000" />
        </pattern>
      </defs>
      <rect width="240" height="130" fill="url(#trama)" opacity=".35" />
      <rect x="0" y="100" width="240" height="30" fill="#555" />
      <path d="M40 92 L52 58 Q58 44 74 44 L166 44 Q182 44 188 58 L200 92 Z" fill="#222" />
      <path d="M62 62 Q66 52 78 52 L162 52 Q174 52 178 62 L182 74 L58 74 Z" fill="#bbb" />
      <rect x="30" y="74" width="180" height="36" rx="8" fill="#333" />
      <circle cx="50" cy="88" r="7" fill="#eee" />
      <circle cx="190" cy="88" r="7" fill="#eee" />
      <rect x="88" y="84" width="64" height="20" rx="2" fill="#fff" stroke="#000" strokeWidth="1.5" />
      <text x="120" y="99" fontFamily="monospace" fontSize="13" fontWeight="bold" textAnchor="middle" fill="#000">{patente}</text>
      <rect x="0" y="0" width="240" height="14" fill="#000" />
      <text x="4" y="10" fontFamily="monospace" fontSize="9" fill="#fff">CAM ENTRADA {fecha(en)} {hhmmss(en)}</text>
    </svg>
  );
}

/** Ticket sin patente: se imprime "SIN PATENTE" (el código de barras lleva SP + N° para encontrarlo) */
const dominio = (p: string) => (esSinPatente(p) ? 'SIN PATENTE' : p);

export function TicketIngreso({ t, c, demo }: { t: Ticket; c: Config; demo: boolean }) {
  const conFoto = c.imprimirFoto && t.origen === 'camara' && (t.fotoUrl || demo);
  return (
    <div className="ticket text-center text-[13px] leading-snug p-3">
      <div className="text-[17px] font-semibold whitespace-pre-line">{c.negocio}</div>
      {c.direccion && <div>{c.direccion}</div>}
      {c.telefono && <div>Tel.: {c.telefono}</div>}
      {conFoto && (
        <div className="my-2 border border-black">
          {t.fotoUrl ? <img src={t.fotoUrl} alt={`Foto de ingreso ${t.patente}`} style={{ width: '100%', filter: 'grayscale(1) contrast(1.4)' }} onError={(e) => (e.currentTarget.style.display = 'none')} /> : <FotoSimulada patente={t.patente} en={t.ingresoEn} />}
        </div>
      )}
      <div className="mt-2 text-[12px]">DOMINIO</div>
      <div className="text-[26px] font-bold tracking-[.2em] leading-none">{dominio(t.patente)}</div>
      <div className="mt-2 text-[15px]">Fecha: {fecha(t.ingresoEn)}</div>
      <div>Horario de Ingreso: {hhmmss(t.ingresoEn)}</div>
      <div>
        Tarifa: {t.tarifa} {fmtPesos(t.precioHora)}/h · {t.origen === 'camara' ? 'ingresó por cámara' : 'ingreso manual'}
      </div>
      <div className="my-2"><Code39 texto={t.patente} /></div>
      <div className="whitespace-pre-line text-[12px]">{c.pie}</div>
      <div className="mt-1 font-semibold">Ticket N° {t.id}</div>
    </div>
  );
}

export function TicketCobro({ t, c }: { t: Ticket; c: Config }) {
  return (
    <div className="ticket text-[13px] leading-snug p-3">
      <div className="text-center text-[16px] font-semibold whitespace-pre-line">{c.negocio}</div>
      <div className="text-center">COMPROBANTE DE PAGO — no válido como factura</div>
      <div className="border-t border-dashed border-black my-2" />
      <div className="text-center text-[12px]">DOMINIO</div>
      <div className="text-center text-[24px] font-bold tracking-[.2em] leading-none mb-2">{dominio(t.patente)}</div>
      <div>Ticket N° {t.id} · {t.tarifa} {fmtPesos(t.precioHora)}/h</div>
      <div>Ingreso: {fecha(t.ingresoEn)} {hhmmss(t.ingresoEn)}</div>
      {t.pagadoEn && <div>Pago: {fecha(t.pagadoEn)} {hhmmss(t.pagadoEn)}</div>}
      {t.salidaEn && <div>Salida: {fecha(t.salidaEn)} {hhmmss(t.salidaEn)}</div>}
      <div>Tiempo: {dur(t.minutos ?? 0)} · Horas cobradas: {(t.horas ?? 0).toFixed(2)}</div>
      <div className="text-[18px] font-bold mt-1">TOTAL {fmtPesos(t.monto ?? 0)}</div>
      <div>Medio: {t.medio}</div>
      {t.salidaLimiteEn && !t.salidaEn && <div className="mt-1">Salida hasta las {hhmm(t.salidaLimiteEn)}</div>}
      <div className="text-center mt-2">¡Gracias!</div>
    </div>
  );
}

export interface PagoAbono {
  nombre: string;
  desde: string;
  hasta: string;
  monto: number;
  medio: string;
  meses: number;
  patentes: string[];
  en: number;
}

export function TicketAbono({ p, c }: { p: PagoAbono; c: Config }) {
  return (
    <div className="ticket text-[13px] leading-snug p-3">
      <div className="text-center text-[16px] font-semibold whitespace-pre-line">{c.negocio}</div>
      <div className="text-center">PAGO DE ABONO MENSUAL — no válido como factura</div>
      <div className="border-t border-dashed border-black my-2" />
      <div className="font-semibold">{p.nombre}</div>
      <div>Patente{p.patentes.length > 1 ? 's' : ''}: {p.patentes.join(' · ')}</div>
      <div>Período: {fmtDia(p.desde)} al {fmtDia(p.hasta)} ({p.meses === 1 ? '1 mes' : `${p.meses} meses`})</div>
      <div>Pago: {fecha(p.en)} {hhmmss(p.en)}</div>
      <div className="text-[18px] font-bold mt-1">TOTAL {fmtPesos(p.monto)}</div>
      <div>Medio: {p.medio}</div>
      <div className="text-center mt-2">¡Gracias!</div>
    </div>
  );
}

export function TicketCierre({ caja }: { caja: Caja }) {
  const tot = totalesPorMedio(caja);
  const ci = caja.cierre;
  const abonos = caja.movimientos.filter((m) => m.tipo === 'cobro' && m.abonadoId != null);
  return (
    <div className="ticket text-[13px] leading-snug p-3">
      <div className="text-center font-semibold">CIERRE DE CAJA #{caja.id}</div>
      <div>Apertura: {fecha(caja.abiertaEn)} {hhmm(caja.abiertaEn)} ({caja.abiertaPor})</div>
      {ci && <div>Cierre: {fecha(ci.en)} {hhmm(ci.en)} ({ci.por})</div>}
      <div className="border-t border-dashed border-black my-2" />
      <div>Saldo inicial: {fmtPesos(caja.saldoInicial)}</div>
      {Object.entries(tot).map(([k, v]) => (
        <div key={k}>Cobros {k}: {fmtPesos(v ?? 0)}</div>
      ))}
      {abonos.length > 0 && <div>(incluye {abonos.length} cuota{abonos.length > 1 ? 's' : ''} de abonados: {fmtPesos(abonos.reduce((a, m) => a + m.monto, 0))})</div>}
      <div>Gastos/retiros: {fmtPesos(egresos(caja))}</div>
      {ci && (
        <>
          <div className="border-t border-dashed border-black my-2" />
          <div>Efectivo esperado: {fmtPesos(ci.esperado)}</div>
          <div>Efectivo contado: {fmtPesos(ci.contado)}</div>
          <div className="font-bold">Diferencia: {fmtPesos(ci.diferencia)}</div>
        </>
      )}
    </div>
  );
}
