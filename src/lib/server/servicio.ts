/**
 * Reglas del negocio. Reciben la conexión como parámetro para poder probarlas
 * con una base en memoria y reutilizarlas desde las acciones y la API de cámaras.
 * Los importes SIEMPRE se calculan acá, nunca se confía en lo que manda el navegador.
 */
import { and, asc, desc, eq, gte, inArray, isNull, isNotNull, lte, max, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import type { DB } from '../../db';
import { abonadoPatentes, abonados, auditoria, cajas, configuracion, estadiasAbonado, eventosCamara, fotosLectura, lecturasPendientes, movimientosCaja, tarifas, tickets, usuarios } from '../../db/schema';
import { estadoAbono, fmtDia, hastaSinCargo, periodoPago } from '../abonos';
import { esperadoEfectivo } from '../caja';
import { desdeIsoDia, fmtPesos, hhmm, inicioDia, isoDia, type Medio } from '../formato';
import { codigoSinPatente, esSinPatente, lecturaCruda, normalizarPatente, pareceLaMisma, patenteValida } from '../patente';
import { calcularCobro } from '../tarifa';
import { TEXTO_REVISAR } from '../tipos';
import type {
  MotivoRevisar,
  ParaRevisar,
  Sugerencia,
  Abonado,
  Actividad,
  Caja,
  Config,
  DatosSinCargo,
  EstadiaAbonado,
  EstadoAbono,
  EventoCamara,
  FichaDominio,
  Historial,
  VisitaFicha,
  LecturaPendiente,
  Movimiento,
  MovPlaya,
  Panel,
  Rol,
  Tarifa,
  Ticket,
  TipoAbonado,
} from '../tipos';

export class ErrorNegocio extends Error {
  constructor(
    public codigo: 'BAD_REQUEST' | 'NOT_FOUND' | 'CONFLICT' | 'FORBIDDEN',
    mensaje: string,
  ) {
    super(mensaje);
  }
}

type Tx = Parameters<Parameters<DB['transaction']>[0]>[0];
type Conn = DB | Tx;

const ACTIVOS = ['en_playa', 'pagado'] as const;

/* ---------- Lecturas básicas ---------- */

export async function obtenerConfig(db: Conn): Promise<Config> {
  const c = await db.select().from(configuracion).where(eq(configuracion.id, 1)).get();
  if (!c) throw new ErrorNegocio('NOT_FOUND', 'Falta la configuración inicial. Corré "npm run db:setup".');
  const { id: _id, ...resto } = c;
  return resto;
}

export async function obtenerTarifas(db: Conn): Promise<Tarifa[]> {
  return db
    .select({ id: tarifas.id, codigo: tarifas.codigo, precioHora: tarifas.precioHora })
    .from(tarifas)
    .where(eq(tarifas.activa, true))
    .orderBy(asc(tarifas.orden), asc(tarifas.id))
    .all();
}

const columnasTicket = {
  id: tickets.id,
  patente: tickets.patente,
  tarifaId: tickets.tarifaId,
  tarifa: tarifas.codigo,
  precioTarifa: tarifas.precioHora,
  precioCobrado: tickets.precioHora,
  ingresoEn: tickets.ingresoEn,
  origen: tickets.ingresoOrigen,
  estado: tickets.estado,
  pagadoEn: tickets.pagadoEn,
  salidaLimiteEn: tickets.salidaLimiteEn,
  salidaEn: tickets.salidaEn,
  minutos: tickets.minutos,
  horas: tickets.horasCobradas,
  monto: tickets.monto,
  medio: tickets.medioPago,
  fotoUrl: tickets.fotoIngresoUrl,
  patenteLeida: tickets.patenteLeida,
  patenteARevisar: tickets.patenteARevisar,
};

type FilaTicket = Awaited<ReturnType<ReturnType<typeof selectTickets>['all']>>[number];

function aTicket(f: FilaTicket): Ticket {
  return {
    id: f.id,
    patente: f.patente,
    tarifaId: f.tarifaId,
    tarifa: f.tarifa,
    precioHora: f.precioCobrado ?? f.precioTarifa,
    ingresoEn: f.ingresoEn,
    origen: f.origen,
    estado: f.estado,
    pagadoEn: f.pagadoEn,
    salidaLimiteEn: f.salidaLimiteEn,
    salidaEn: f.salidaEn,
    minutos: f.minutos,
    horas: f.horas,
    monto: f.monto,
    medio: f.medio,
    fotoUrl: f.fotoUrl,
    patenteLeida: f.patenteLeida,
    patenteARevisar: f.patenteARevisar,
  };
}

const selectTickets = (db: Conn) => db.select(columnasTicket).from(tickets).innerJoin(tarifas, eq(tarifas.id, tickets.tarifaId));

export async function obtenerTicket(db: Conn, id: number) {
  const f = await selectTickets(db).where(eq(tickets.id, id)).get();
  return f ? aTicket(f) : null;
}

async function cajaAbierta(db: Conn) {
  return db.select().from(cajas).where(isNull(cajas.cerradaEn)).get();
}

async function armarCajas(db: Conn, filas: (typeof cajas.$inferSelect)[]): Promise<Caja[]> {
  if (!filas.length) return [];
  const ids = filas.map((c) => c.id);
  const abre = alias(usuarios, 'abre');
  const cierra = alias(usuarios, 'cierra');
  const nombres = await db
    .select({ id: cajas.id, abre: abre.nombre, cierra: cierra.nombre })
    .from(cajas)
    .leftJoin(abre, eq(abre.id, cajas.abiertaPorId))
    .leftJoin(cierra, eq(cierra.id, cajas.cerradaPorId))
    .where(inArray(cajas.id, ids))
    .all();
  const movs = await db
    .select({
      id: movimientosCaja.id,
      cajaId: movimientosCaja.cajaId,
      tipo: movimientosCaja.tipo,
      concepto: movimientosCaja.concepto,
      monto: movimientosCaja.monto,
      medio: movimientosCaja.medio,
      ticketId: movimientosCaja.ticketId,
      abonadoId: movimientosCaja.abonadoId,
      por: usuarios.nombre,
      creadoEn: movimientosCaja.creadoEn,
    })
    .from(movimientosCaja)
    .leftJoin(usuarios, eq(usuarios.id, movimientosCaja.usuarioId))
    .where(inArray(movimientosCaja.cajaId, ids))
    .orderBy(desc(movimientosCaja.creadoEn))
    .all();
  return filas.map((c) => {
    const n = nombres.find((x) => x.id === c.id);
    return {
      id: c.id,
      abiertaPor: n?.abre ?? '—',
      abiertaEn: c.abiertaEn,
      saldoInicial: c.saldoInicial,
      movimientos: movs.filter((m) => m.cajaId === c.id).map(({ cajaId: _c, por, ...m }): Movimiento => ({ ...m, por: por ?? 'Cámara' })),
      cierre:
        c.cerradaEn == null
          ? null
          : { en: c.cerradaEn, por: n?.cierra ?? '—', esperado: c.efectivoEsperado ?? 0, contado: c.efectivoContado ?? 0, diferencia: c.diferencia ?? 0 },
    };
  });
}

/* ---------- Panel (lo que ve cualquier pantalla) ---------- */

export async function obtenerPanel(db: DB, usuario: { nombre: string; rol: Rol }, demo: boolean, ahora = Date.now()): Promise<Panel> {
  const hoy = inicioDia(ahora);
  const desde24 = ahora - 86_400_000;
  const [config, listaTarifas, activos, abierta, recientes, ultimos, eventos, maxId, abonosHoy] = await Promise.all([
    obtenerConfig(db),
    obtenerTarifas(db),
    selectTickets(db).where(inArray(tickets.estado, ACTIVOS)).orderBy(asc(tickets.ingresoEn)).all(),
    cajaAbierta(db),
    selectTickets(db)
      .where(and(sql`${tickets.estado} <> 'anulado'`, or(gte(tickets.ingresoEn, desde24), gte(tickets.pagadoEn, desde24), gte(tickets.salidaEn, desde24))))
      .all(),
    selectTickets(db).where(sql`${tickets.estado} <> 'anulado'`).orderBy(desc(tickets.ingresoEn)).limit(5).all(),
    db.select().from(eventosCamara).orderBy(desc(eventosCamara.recibidoEn)).limit(30).all(),
    db.select({ m: max(tickets.id) }).from(tickets).get(),
    db
      .select({ total: sql<number>`coalesce(sum(${movimientosCaja.monto}), 0)`, n: sql<number>`count(*)` })
      .from(movimientosCaja)
      .where(and(eq(movimientosCaja.tipo, 'cobro'), isNotNull(movimientosCaja.abonadoId), gte(movimientosCaja.creadoEn, hoy)))
      .get(),
  ]);
  const [listaAbonados, adentro, pendientes, paraRevisar, sugerencias] = await Promise.all([
    listarAbonados(db, config, ahora),
    estadiasAbiertas(db),
    lecturasSinResolver(db),
    ticketsParaRevisar(db, config),
    sugerenciasPendientes(db, ahora),
  ]);

  let caja: Caja | null = null;
  let ultimoCierre: Caja | null = null;
  if (abierta) [caja] = await armarCajas(db, [abierta]);
  else {
    const u = await db.select().from(cajas).where(isNotNull(cajas.cerradaEn)).orderBy(desc(cajas.cerradaEn)).limit(1).get();
    if (u) [ultimoCierre] = await armarCajas(db, [u]);
  }

  const tks = recientes.map(aTicket);
  const cobradosHoy = tks.filter((t) => t.pagadoEn != null && t.pagadoEn >= hoy && t.monto != null);
  const salieronHoy = tks.filter((t) => t.estado === 'cerrado' && t.salidaEn != null && t.salidaEn >= hoy && t.minutos != null);

  const actividad: Actividad[] = [];
  for (const t of tks) {
    const abierto = t.estado === 'en_playa' || t.estado === 'pagado';
    const base = { ticketId: t.id, patente: t.patente, abierto };
    actividad.push({ ...base, en: t.ingresoEn, tipo: 'in', texto: 'Ingresó' + (t.origen === 'camara' ? ' · cámara' : '') });
    if (t.pagadoEn) actividad.push({ ...base, en: t.pagadoEn, tipo: 'pay', texto: `Pagó ${fmtPesos(t.monto ?? 0)} · ${t.medio}` });
    if (t.salidaEn && t.salidaEn !== t.pagadoEn) actividad.push({ ...base, en: t.salidaEn, tipo: 'out', texto: 'Salió' });
  }
  actividad.sort((a, b) => b.en - a.en);

  return {
    ahora,
    usuario,
    demo,
    config,
    tarifas: listaTarifas,
    enPlaya: activos.map(aTicket),
    abonados: listaAbonados,
    abonadosEnPlaya: adentro,
    pendientes,
    paraRevisar,
    sugerencias,
    caja,
    ultimoCierre,
    hoy: {
      // Tickets + cuotas de abonados (así coincide con lo que entra a la caja)
      recaudado: cobradosHoy.reduce((a, t) => a + (t.monto ?? 0), 0) + (abonosHoy?.total ?? 0),
      cobros: cobradosHoy.length + (abonosHoy?.n ?? 0),
      ingresos: tks.filter((t) => t.ingresoEn >= hoy).length,
      promedioMin: salieronHoy.length ? Math.round(salieronHoy.reduce((a, t) => a + (t.minutos ?? 0), 0) / salieronHoy.length) : 0,
    },
    actividad: actividad.slice(0, 8),
    ultimosIngresos: ultimos.map(aTicket),
    eventos: eventos.map((e) => ({ id: e.id, camara: e.camara, patente: e.patente, mensaje: e.mensaje, alerta: e.alerta, recibidoEn: e.recibidoEn, ticketId: e.ticketId })),
    proximoTicket: (maxId?.m ?? 0) + 1,
  };
}

/* ---------- Ingreso ---------- */

const esUnique = (e: unknown) =>
  String((e as Error)?.message ?? e).includes('UNIQUE') || String((e as { cause?: unknown })?.cause ?? '').includes('UNIQUE');

async function ocupacion(db: Conn) {
  const [t, a, l] = await Promise.all([
    db.select({ n: sql<number>`count(*)` }).from(tickets).where(inArray(tickets.estado, ACTIVOS)).get(),
    db.select({ n: sql<number>`count(*)` }).from(estadiasAbonado).where(isNull(estadiasAbonado.salidaEn)).get(),
    db.select({ n: sql<number>`count(*)` }).from(lecturasPendientes).where(isNull(lecturasPendientes.resueltaEn)).get(),
  ]);
  return (t?.n ?? 0) + (a?.n ?? 0) + (l?.n ?? 0);
}

/* ---------- Ingresos por confirmar (patente desconocida leída por la cámara) ---------- */

const columnasLectura = {
  id: lecturasPendientes.id,
  patente: lecturasPendientes.patente,
  leidaEn: lecturasPendientes.leidaEn,
  fotoUrl: lecturasPendientes.fotoUrl,
  aviso: lecturasPendientes.aviso,
};

async function lecturasSinResolver(db: Conn): Promise<LecturaPendiente[]> {
  return db.select(columnasLectura).from(lecturasPendientes).where(isNull(lecturasPendientes.resueltaEn)).orderBy(asc(lecturasPendientes.leidaEn)).all();
}

async function lecturaPendienteDe(db: Conn, patente: string): Promise<LecturaPendiente | undefined> {
  return db
    .select(columnasLectura)
    .from(lecturasPendientes)
    .where(and(eq(lecturasPendientes.patente, patente), isNull(lecturasPendientes.resueltaEn)))
    .get();
}

export interface EntradaAbono {
  estadia: EstadiaAbonado;
  estado: EstadoAbono;
  vigenteHasta: string | null;
}

export interface ResultadoIngreso {
  /** null si entró un abonado (no lleva ticket) */
  ticket: Ticket | null;
  abono: EntradaAbono | null;
  /** Aviso sobre la cuota del abonado (vencida, en gracia) */
  avisoAbono: string | null;
  sobreCapacidad: boolean;
}

function textoCuota(estado: EstadoAbono, vigenteHasta: string | null) {
  if (estado === 'gracia') return `Cuota vencida el ${fmtDia(vigenteHasta!)} (en período de gracia)`;
  if (estado === 'vencido') return vigenteHasta ? `Cuota VENCIDA desde el ${fmtDia(vigenteHasta)}` : 'Cuota sin pagar';
  return null;
}

/** Rechaza el ingreso si la patente ya está adentro (con ticket, como abonado/sin cargo o esperando confirmación). */
async function exigirAfuera(db: Conn, patente: string) {
  const [adentro, ticketActivo, pendiente] = await Promise.all([
    estadiaAbierta(db, patente),
    db.select({ id: tickets.id }).from(tickets).where(and(eq(tickets.patente, patente), inArray(tickets.estado, ACTIVOS))).get(),
    lecturaPendienteDe(db, patente),
  ]);
  if (adentro) throw new ErrorNegocio('CONFLICT', `${patente} ya está en la playa (${adentro.tipo === 'exento' ? 'sin cargo' : 'abonado'} ${adentro.nombre}).`);
  if (ticketActivo) throw new ErrorNegocio('CONFLICT', `${patente} ya está en la playa (ticket N° ${ticketActivo.id}).`);
  if (pendiente) throw new ErrorNegocio('CONFLICT', `${patente} la leyó la cámara a las ${hhmm(pendiente.leidaEn)} y espera confirmación en la cabina. Elegí "Ticket" o "Sin cargo" en el aviso.`);
}

/** El registro de abonados/sin cargo decide que esta patente entra sin ticket. */
function entraSinTicket(estado: EstadoAbono, config: Pick<Config, 'abonoVencidoCobra'>) {
  return estado === 'exento' || estado === 'al_dia' || estado === 'gracia' || (estado === 'vencido' && !config.abonoVencidoCobra);
}

export async function ingresar(
  db: Conn,
  p: { patente: string; tarifaId?: number; origen: 'manual' | 'camara'; usuarioId: number | null; fotoUrl?: string | null; ahora?: number },
): Promise<ResultadoIngreso> {
  const patente = normalizarPatente(p.patente);
  if (!patenteValida(patente)) throw new ErrorNegocio('BAD_REQUEST', `"${patente || p.patente}" no es una patente válida. Usá AB123CD o ABC123.`);
  const ahora = p.ahora ?? Date.now();
  const [lista, config, abonado] = await Promise.all([obtenerTarifas(db), obtenerConfig(db), abonadoDePatente(db, patente, isoDia(ahora)), exigirAfuera(db, patente)]);

  // Abonado o sin cargo: entra sin ticket. Si es un abonado vencido y el negocio así lo eligió, entra con ticket común.
  let avisoAbono: string | null = null;
  if (abonado) {
    const estado = estadoAbono(abonado, isoDia(ahora), config.abonoGraciaDias);
    avisoAbono = textoCuota(estado, abonado.vigenteHasta);
    if (entraSinTicket(estado, config)) {
      let id: number;
      try {
        const fila = await db
          .insert(estadiasAbonado)
          .values({ abonadoId: abonado.id, tipo: abonado.tipo, patente, entradaEn: ahora, entradaOrigen: p.origen, entradaUsuarioId: p.usuarioId, fotoEntradaUrl: p.fotoUrl ?? null, conCuotaVencida: estado === 'vencido' })
          .returning({ id: estadiasAbonado.id })
          .get();
        id = fila.id;
      } catch (e) {
        if (esUnique(e)) throw new ErrorNegocio('CONFLICT', `${patente} ya está en la playa.`);
        throw e;
      }
      return {
        ticket: null,
        abono: {
          estadia: { id, abonadoId: abonado.id, tipo: abonado.tipo, nombre: abonado.nombre, motivo: abonado.motivo, patente, entradaEn: ahora, origen: p.origen, conCuotaVencida: estado === 'vencido' },
          estado,
          vigenteHasta: abonado.vigenteHasta,
        },
        avisoAbono,
        sobreCapacidad: (await ocupacion(db)) > config.capacidad,
      };
    }
    avisoAbono = `${abonado.nombre}: ${avisoAbono}. Entra con ticket común.`;
  }

  const tarifa = (p.tarifaId && lista.find((t) => t.id === p.tarifaId)) || lista[0];
  if (!tarifa) throw new ErrorNegocio('BAD_REQUEST', 'No hay tarifas activas. Cargá una en Ajustes.');

  let id: number;
  try {
    const fila = await db
      .insert(tickets)
      .values({ patente, tarifaId: tarifa.id, ingresoEn: ahora, ingresoOrigen: p.origen, ingresoUsuarioId: p.usuarioId, estado: 'en_playa', fotoIngresoUrl: p.fotoUrl ?? null })
      .returning({ id: tickets.id })
      .get();
    id = fila.id;
  } catch (e) {
    if (esUnique(e)) throw new ErrorNegocio('CONFLICT', `${patente} ya está en la playa.`);
    throw e;
  }
  return { ticket: (await obtenerTicket(db, id))!, abono: null, avisoAbono, sobreCapacidad: (await ocupacion(db)) > config.capacidad };
}

/* ---------- Sin patente y corrección de patente ---------- */

/**
 * Auto que entra sin patente legible (o sin chapa): el ticket sale igual, con la hora real y N° propio.
 * Se identifica como "SP" + N° (se muestra "SIN PATENTE") y queda marcado para revisar la patente con la foto.
 */
export async function ingresarSinPatente(
  db: Conn,
  p: { origen: 'manual' | 'camara'; usuarioId: number | null; leida?: string | null; fotoUrl?: string | null; tarifaId?: number; ahora?: number },
): Promise<Ticket> {
  const ahora = p.ahora ?? Date.now();
  const lista = await obtenerTarifas(db);
  const tarifa = (p.tarifaId && lista.find((t) => t.id === p.tarifaId)) || lista[0];
  if (!tarifa) throw new ErrorNegocio('BAD_REQUEST', 'No hay tarifas activas. Cargá una en Ajustes.');
  // Se inserta con un código temporal único y enseguida se le pone el definitivo con su N°
  const temporal = `SPTMP${ahora}${Math.random().toString(36).slice(2, 8)}`.toUpperCase();
  const fila = await db
    .insert(tickets)
    .values({ patente: temporal, tarifaId: tarifa.id, ingresoEn: ahora, ingresoOrigen: p.origen, ingresoUsuarioId: p.usuarioId, estado: 'en_playa', fotoIngresoUrl: p.fotoUrl ?? null, patenteLeida: p.leida || null, patenteARevisar: true })
    .returning({ id: tickets.id })
    .get();
  await db.update(tickets).set({ patente: codigoSinPatente(fila.id) }).where(eq(tickets.id, fila.id));
  return (await obtenerTicket(db, fila.id))!;
}

/**
 * Corrige la patente de un ticket abierto (lectura dudosa, sin patente o mal cargada). Queda registrado.
 * Si la patente corregida es de un abonado o un sin cargo vigente y todavía no pagó, el ticket se anula
 * y la estadía sigue como abonado/sin cargo desde la misma hora de ingreso.
 */
export async function corregirPatente(db: DB, p: { ticketId: number; patente: string; usuarioId: number; ahora?: number }) {
  const ahora = p.ahora ?? Date.now();
  const nueva = normalizarPatente(p.patente);
  if (!patenteValida(nueva)) throw new ErrorNegocio('BAD_REQUEST', `"${nueva || p.patente}" no es una patente válida. Usá AB123CD o ABC123.`);
  const t = await obtenerTicket(db, p.ticketId);
  if (!t) throw new ErrorNegocio('NOT_FOUND', 'No se encontró el ticket.');
  if (t.estado !== 'en_playa' && t.estado !== 'pagado') throw new ErrorNegocio('CONFLICT', 'Solo se corrige la patente de un auto que está en la playa.');
  if (t.patente === nueva) return { convertido: null };
  await exigirAfuera(db, nueva);
  const auditar = (detalle: object) => db.insert(auditoria).values({ usuarioId: p.usuarioId, accion: 'patente_corregida', detalle: JSON.stringify({ ticket: t.id, antes: t.patente, despues: nueva, ...detalle }), creadoEn: ahora });

  const config = await obtenerConfig(db);
  const abonado = t.estado === 'en_playa' ? await abonadoDePatente(db, nueva, isoDia(ahora)) : null;
  const estado = abonado ? estadoAbono(abonado, isoDia(ahora), config.abonoGraciaDias) : null;
  if (abonado && estado && entraSinTicket(estado, config)) {
    const tipo = abonado.tipo === 'exento' ? 'Sin cargo' : 'Abonado';
    try {
      await db.batch([
        db
          .update(tickets)
          .set({ estado: 'anulado', patente: nueva, patenteARevisar: false, anuladoMotivo: `${tipo} ${abonado.nombre}: patente corregida`, anuladoPorId: p.usuarioId })
          .where(and(eq(tickets.id, t.id), eq(tickets.estado, 'en_playa'))),
        db.insert(estadiasAbonado).values({ abonadoId: abonado.id, tipo: abonado.tipo, patente: nueva, entradaEn: t.ingresoEn, entradaOrigen: t.origen, entradaUsuarioId: p.usuarioId, fotoEntradaUrl: t.fotoUrl, conCuotaVencida: estado === 'vencido', ticketAnuladoId: t.id }),
        auditar({ convertido: tipo }),
      ]);
    } catch (e) {
      if (esUnique(e)) throw new ErrorNegocio('CONFLICT', `${nueva} ya está en la playa.`);
      throw e;
    }
    return { convertido: `${tipo} ${abonado.nombre}` };
  }
  try {
    await db.batch([db.update(tickets).set({ patente: nueva, patenteARevisar: false }).where(eq(tickets.id, t.id)), auditar({})]);
  } catch (e) {
    if (esUnique(e)) throw new ErrorNegocio('CONFLICT', `${nueva} ya está en la playa.`);
    throw e;
  }
  return { convertido: null };
}

/* ---------- Cobro y salida ---------- */

export async function cobrar(db: DB, p: { ticketId: number; medio: Medio; saleYa: boolean; usuarioId: number; ahora?: number }) {
  const ahora = p.ahora ?? Date.now();
  return db.transaction(async (tx) => {
    const t = await obtenerTicket(tx, p.ticketId);
    if (!t) throw new ErrorNegocio('NOT_FOUND', 'No se encontró el ticket.');
    if (t.estado !== 'en_playa') throw new ErrorNegocio('CONFLICT', `El ticket N° ${t.id} ya fue cobrado o cerrado.`);
    const caja = await cajaAbierta(tx);
    if (!caja) throw new ErrorNegocio('CONFLICT', 'La caja está cerrada. Abrila para poder cobrar.');
    const config = await obtenerConfig(tx);
    const precio = (await tx.select({ p: tarifas.precioHora }).from(tarifas).where(eq(tarifas.id, t.tarifaId)).get())?.p ?? t.precioHora;
    const r = calcularCobro(t.ingresoEn, ahora, precio, config);

    const actualizados = await tx
      .update(tickets)
      .set({
        estado: p.saleYa ? 'cerrado' : 'pagado',
        pagadoEn: ahora,
        salidaLimiteEn: p.saleYa ? null : ahora + config.ventanaSalidaMin * 60_000,
        salidaEn: p.saleYa ? ahora : null,
        salidaOrigen: p.saleYa ? 'manual' : null,
        minutos: r.minutos,
        horasCobradas: r.horas,
        precioHora: precio,
        monto: r.monto,
        medioPago: p.medio,
        cajaId: caja.id,
        cobradoPorId: p.usuarioId,
      })
      .where(and(eq(tickets.id, t.id), eq(tickets.estado, 'en_playa')))
      .returning({ id: tickets.id })
      .all();
    if (!actualizados.length) throw new ErrorNegocio('CONFLICT', `El ticket N° ${t.id} ya fue cobrado.`);

    await tx.insert(movimientosCaja).values({
      cajaId: caja.id,
      tipo: 'cobro',
      concepto: `Ticket N° ${t.id} · ${t.patente}`,
      monto: r.monto,
      medio: p.medio,
      ticketId: t.id,
      usuarioId: p.usuarioId,
      creadoEn: ahora,
    });
    return (await obtenerTicket(tx, t.id))!;
  });
}

export async function confirmarSalida(db: DB, p: { ticketId: number; origen: 'manual' | 'camara'; ahora?: number }) {
  const ahora = p.ahora ?? Date.now();
  const filas = await db
    .update(tickets)
    .set({ estado: 'cerrado', salidaEn: ahora, salidaOrigen: p.origen })
    .where(and(eq(tickets.id, p.ticketId), eq(tickets.estado, 'pagado')))
    .returning({ id: tickets.id })
    .all();
  if (!filas.length) throw new ErrorNegocio('CONFLICT', 'Ese ticket no está esperando la salida.');
  return (await obtenerTicket(db, p.ticketId))!;
}

export async function anular(db: DB, p: { ticketId: number; motivo: string; usuarioId: number }) {
  const t = await obtenerTicket(db, p.ticketId);
  if (!t) throw new ErrorNegocio('NOT_FOUND', 'No se encontró el ticket.');
  if (t.estado !== 'en_playa') throw new ErrorNegocio('CONFLICT', 'Solo se pueden anular tickets que todavía no se cobraron.');
  await db.batch([
    db.update(tickets).set({ estado: 'anulado', anuladoMotivo: p.motivo, anuladoPorId: p.usuarioId }).where(and(eq(tickets.id, t.id), eq(tickets.estado, 'en_playa'))),
    db.insert(auditoria).values({ usuarioId: p.usuarioId, accion: 'ticket_anulado', detalle: JSON.stringify({ ticket: t.id, patente: t.patente, motivo: p.motivo }), creadoEn: Date.now() }),
  ]);
}

/* ---------- Para revisar: "se fue sin pagar" / "lectura errónea" ---------- */

/**
 * El operador saca de la playa un ticket que no se va a cobrar (el auto se fue sin pagar, o la cámara
 * leyó mal y el ticket no corresponde a un auto real). No lo anula: queda esperando que el dueño lo
 * confirme (se anula) o lo devuelva a la playa. Así la cabina no se traba y la plata la decide el dueño.
 */
export async function marcarRevisar(db: DB, p: { ticketId: number; motivo: MotivoRevisar; nota?: string | null; usuarioId: number; ahora?: number }) {
  const ahora = p.ahora ?? Date.now();
  const t = await obtenerTicket(db, p.ticketId);
  if (!t) throw new ErrorNegocio('NOT_FOUND', 'No se encontró el ticket.');
  if (t.estado !== 'en_playa') throw new ErrorNegocio('CONFLICT', 'Solo se puede marcar un ticket que todavía no se cobró.');
  const nota = p.nota?.trim() || null;
  const [filas] = await db.batch([
    db
      .update(tickets)
      .set({ estado: 'revisar', revisarMotivo: p.motivo, revisarNota: nota, revisarPorId: p.usuarioId, revisarEn: ahora })
      .where(and(eq(tickets.id, t.id), eq(tickets.estado, 'en_playa')))
      .returning({ id: tickets.id }),
    db.insert(auditoria).values({ usuarioId: p.usuarioId, accion: 'ticket_para_revisar', detalle: JSON.stringify({ ticket: t.id, patente: t.patente, motivo: p.motivo, nota }), creadoEn: ahora }),
  ]);
  if (!filas.length) throw new ErrorNegocio('CONFLICT', 'Ese ticket ya cambió (lo cobró o lo marcó otra persona).');
}

/** El dueño decide: "confirmar" lo anula con el motivo del operador; "reabrir" lo devuelve a la playa para cobrarlo. */
export async function resolverRevision(db: DB, p: { ticketId: number; decision: 'confirmar' | 'reabrir'; usuarioId: number; ahora?: number }) {
  const ahora = p.ahora ?? Date.now();
  const f = await db.select({ patente: tickets.patente, motivo: tickets.revisarMotivo, nota: tickets.revisarNota, estado: tickets.estado }).from(tickets).where(eq(tickets.id, p.ticketId)).get();
  if (!f) throw new ErrorNegocio('NOT_FOUND', 'No se encontró el ticket.');
  if (f.estado !== 'revisar') throw new ErrorNegocio('CONFLICT', 'Ese ticket ya no está para revisar.');
  const set =
    p.decision === 'confirmar'
      ? { estado: 'anulado' as const, anuladoMotivo: [TEXTO_REVISAR[f.motivo ?? 'sin_pagar'], f.nota].filter(Boolean).join(' · '), anuladoPorId: p.usuarioId }
      : { estado: 'en_playa' as const };
  try {
    const [filas] = await db.batch([
      db.update(tickets).set(set).where(and(eq(tickets.id, p.ticketId), eq(tickets.estado, 'revisar'))).returning({ id: tickets.id }),
      db.insert(auditoria).values({ usuarioId: p.usuarioId, accion: p.decision === 'confirmar' ? 'revision_confirmada' : 'revision_reabierta', detalle: JSON.stringify({ ticket: p.ticketId, patente: f.patente }), creadoEn: ahora }),
    ]);
    if (!filas.length) throw new ErrorNegocio('CONFLICT', 'Ese ticket ya no está para revisar.');
  } catch (e) {
    // Reabrir choca si esa patente ya volvió a entrar con otro ticket
    if (esUnique(e)) throw new ErrorNegocio('CONFLICT', `${f.patente} ya tiene otro ticket abierto en la playa. Confirmá este como anulado.`);
    throw e;
  }
}

async function ticketsParaRevisar(db: Conn, config: Config): Promise<ParaRevisar[]> {
  const uRev = alias(usuarios, 'u_rev');
  const filas = await db
    .select({
      ticketId: tickets.id,
      patente: tickets.patente,
      ingresoEn: tickets.ingresoEn,
      motivo: tickets.revisarMotivo,
      nota: tickets.revisarNota,
      por: uRev.nombre,
      en: tickets.revisarEn,
      precioCobrado: tickets.precioHora,
      precioTarifa: tarifas.precioHora,
    })
    .from(tickets)
    .innerJoin(tarifas, eq(tarifas.id, tickets.tarifaId))
    .leftJoin(uRev, eq(uRev.id, tickets.revisarPorId))
    .where(eq(tickets.estado, 'revisar'))
    .orderBy(asc(tickets.revisarEn))
    .all();
  return filas.map((f) => {
    const en = f.en ?? f.ingresoEn;
    return {
      ticketId: f.ticketId,
      patente: f.patente,
      ingresoEn: f.ingresoEn,
      motivo: f.motivo ?? 'sin_pagar',
      nota: f.nota,
      por: f.por ?? '—',
      en,
      debia: calcularCobro(f.ingresoEn, en, f.precioCobrado ?? f.precioTarifa, config).monto,
    };
  });
}

/* ---------- Caja ---------- */

export async function abrirCaja(db: DB, p: { saldoInicial: number; usuarioId: number; ahora?: number }) {
  if (await cajaAbierta(db)) throw new ErrorNegocio('CONFLICT', 'Ya hay una caja abierta.');
  try {
    await db.insert(cajas).values({ abiertaPorId: p.usuarioId, abiertaEn: p.ahora ?? Date.now(), saldoInicial: p.saldoInicial });
  } catch {
    throw new ErrorNegocio('CONFLICT', 'Ya hay una caja abierta.');
  }
}

export async function registrarMovimiento(
  db: DB,
  p: { tipo: 'ingreso' | 'retiro' | 'gasto'; concepto: string; monto: number; medio: Medio; usuarioId: number; ahora?: number },
) {
  const caja = await cajaAbierta(db);
  if (!caja) throw new ErrorNegocio('CONFLICT', 'La caja está cerrada.');
  await db.insert(movimientosCaja).values({ cajaId: caja.id, tipo: p.tipo, concepto: p.concepto, monto: p.monto, medio: p.medio, usuarioId: p.usuarioId, creadoEn: p.ahora ?? Date.now() });
}

export async function cerrarCaja(db: DB, p: { contado: number; usuarioId: number; ahora?: number }): Promise<Caja> {
  const ahora = p.ahora ?? Date.now();
  return db.transaction(async (tx) => {
    const fila = await cajaAbierta(tx);
    if (!fila) throw new ErrorNegocio('CONFLICT', 'No hay una caja abierta.');
    const [caja] = await armarCajas(tx, [fila]);
    const esperado = esperadoEfectivo(caja);
    await tx
      .update(cajas)
      .set({ cerradaEn: ahora, cerradaPorId: p.usuarioId, efectivoEsperado: esperado, efectivoContado: p.contado, diferencia: p.contado - esperado })
      .where(and(eq(cajas.id, fila.id), isNull(cajas.cerradaEn)));
    await tx.insert(auditoria).values({ usuarioId: p.usuarioId, accion: 'caja_cerrada', detalle: JSON.stringify({ caja: fila.id, esperado, contado: p.contado }), creadoEn: ahora });
    const cerrada = await tx.select().from(cajas).where(eq(cajas.id, fila.id)).get();
    return (await armarCajas(tx, [cerrada!]))[0];
  });
}

/* ---------- Historial (solo administradores) ---------- */

export async function historial(db: DB, desde: string, hasta: string): Promise<Historial> {
  const d = desdeIsoDia(desde);
  const h = desdeIsoDia(hasta) + 86_400_000 - 1;
  if (h < d) throw new ErrorNegocio('BAD_REQUEST', 'La fecha "hasta" es anterior a "desde".');
  const [filas, filasCajas, gastos, abonos] = await Promise.all([
    selectTickets(db).where(and(isNotNull(tickets.monto), gte(tickets.pagadoEn, d), lte(tickets.pagadoEn, h))).orderBy(desc(tickets.pagadoEn)).limit(2000).all(),
    db.select().from(cajas).where(and(gte(cajas.cerradaEn, d), lte(cajas.cerradaEn, h))).orderBy(desc(cajas.cerradaEn)).all(),
    db
      .select({ total: sql<number>`coalesce(sum(${movimientosCaja.monto}), 0)`, n: sql<number>`count(*)` })
      .from(movimientosCaja)
      .where(and(eq(movimientosCaja.tipo, 'gasto'), gte(movimientosCaja.creadoEn, d), lte(movimientosCaja.creadoEn, h)))
      .get(),
    db
      .select({ total: sql<number>`coalesce(sum(${movimientosCaja.monto}), 0)`, n: sql<number>`count(*)` })
      .from(movimientosCaja)
      .where(and(eq(movimientosCaja.tipo, 'cobro'), isNotNull(movimientosCaja.abonadoId), gte(movimientosCaja.creadoEn, d), lte(movimientosCaja.creadoEn, h)))
      .get(),
  ]);
  const movimientos = await movimientosPlaya(db, d, h);
  const lista = filas.map(aTicket);
  const total = lista.reduce((a, t) => a + (t.monto ?? 0), 0);
  const porMedio: Historial['porMedio'] = {};
  for (const t of lista) if (t.medio) porMedio[t.medio] = (porMedio[t.medio] ?? 0) + (t.monto ?? 0);
  return {
    desde,
    hasta,
    tickets: lista,
    cajas: await armarCajas(db, filasCajas),
    total,
    porMedio,
    abonos: abonos?.total ?? 0,
    cantAbonos: abonos?.n ?? 0,
    gastos: gastos?.total ?? 0,
    cantGastos: gastos?.n ?? 0,
    promedioMin: lista.length ? Math.round(lista.reduce((a, t) => a + (t.minutos ?? 0), 0) / lista.length) : 0,
    movimientos,
  };
}

const entre = (col: Parameters<typeof gte>[0], d: number, h: number) => and(gte(col, d), lte(col, h));
const minutosEntre = (a: number, b: number | null) => (b == null ? null : Math.max(0, Math.round((b - a) / 60_000)));

/**
 * Histórico de movimientos de la playa: todo vehículo que entró, salió o pagó en el período,
 * con su identificación (T- ticket, E- estadía sin ticket, L- lectura de cámara sin resolver).
 */
export async function movimientosPlaya(db: Conn, d: number, h: number): Promise<MovPlaya[]> {
  const uIng = alias(usuarios, 'u_ing');
  const uCob = alias(usuarios, 'u_cob');
  const uAnu = alias(usuarios, 'u_anu');
  const uEst = alias(usuarios, 'u_est');
  const uLec = alias(usuarios, 'u_lec');
  const uAut = alias(usuarios, 'u_aut');
  const uRev = alias(usuarios, 'u_rev');
  const [tks, est, lec] = await Promise.all([
    db
      .select({
        id: tickets.id,
        patente: tickets.patente,
        estado: tickets.estado,
        ingresoEn: tickets.ingresoEn,
        origen: tickets.ingresoOrigen,
        salidaEn: tickets.salidaEn,
        salidaOrigen: tickets.salidaOrigen,
        minutos: tickets.minutos,
        monto: tickets.monto,
        medio: tickets.medioPago,
        anuladoMotivo: tickets.anuladoMotivo,
        fotoIngreso: tickets.fotoIngresoUrl,
        fotoSalida: tickets.fotoSalidaUrl,
        ingresoPor: uIng.nombre,
        cobradoPor: uCob.nombre,
        anuladoPor: uAnu.nombre,
        revisarMotivo: tickets.revisarMotivo,
        revisarNota: tickets.revisarNota,
        revisarEn: tickets.revisarEn,
        revisarPor: uRev.nombre,
      })
      .from(tickets)
      .leftJoin(uIng, eq(uIng.id, tickets.ingresoUsuarioId))
      .leftJoin(uCob, eq(uCob.id, tickets.cobradoPorId))
      .leftJoin(uAnu, eq(uAnu.id, tickets.anuladoPorId))
      .leftJoin(uRev, eq(uRev.id, tickets.revisarPorId))
      .where(or(entre(tickets.ingresoEn, d, h), entre(tickets.salidaEn, d, h), entre(tickets.pagadoEn, d, h), entre(tickets.revisarEn, d, h)))
      .orderBy(desc(tickets.ingresoEn))
      .limit(3000)
      .all(),
    db
      .select({
        id: estadiasAbonado.id,
        tipo: estadiasAbonado.tipo,
        patente: estadiasAbonado.patente,
        entradaEn: estadiasAbonado.entradaEn,
        origen: estadiasAbonado.entradaOrigen,
        salidaEn: estadiasAbonado.salidaEn,
        salidaOrigen: estadiasAbonado.salidaOrigen,
        conCuotaVencida: estadiasAbonado.conCuotaVencida,
        ticketAnuladoId: estadiasAbonado.ticketAnuladoId,
        fotoEntrada: estadiasAbonado.fotoEntradaUrl,
        fotoSalida: estadiasAbonado.fotoSalidaUrl,
        nombre: abonados.nombre,
        motivo: abonados.motivo,
        registro: uEst.nombre,
        autorizo: uAut.nombre,
      })
      .from(estadiasAbonado)
      .innerJoin(abonados, eq(abonados.id, estadiasAbonado.abonadoId))
      .leftJoin(uEst, eq(uEst.id, estadiasAbonado.entradaUsuarioId))
      .leftJoin(uAut, eq(uAut.id, abonados.autorizadoPorId))
      .where(or(entre(estadiasAbonado.entradaEn, d, h), entre(estadiasAbonado.salidaEn, d, h)))
      .orderBy(desc(estadiasAbonado.entradaEn))
      .limit(3000)
      .all(),
    // Las lecturas que terminaron en ticket o sin cargo ya figuran por su ticket/estadía
    db
      .select({
        id: lecturasPendientes.id,
        patente: lecturasPendientes.patente,
        leidaEn: lecturasPendientes.leidaEn,
        resueltaEn: lecturasPendientes.resueltaEn,
        resolucion: lecturasPendientes.resolucion,
        nota: lecturasPendientes.nota,
        aviso: lecturasPendientes.aviso,
        foto: lecturasPendientes.fotoUrl,
        por: uLec.nombre,
      })
      .from(lecturasPendientes)
      .leftJoin(uLec, eq(uLec.id, lecturasPendientes.usuarioId))
      .where(
        and(
          or(isNull(lecturasPendientes.resolucion), inArray(lecturasPendientes.resolucion, ['descartada', 'salio'])),
          or(entre(lecturasPendientes.leidaEn, d, h), entre(lecturasPendientes.resueltaEn, d, h)),
        ),
      )
      .limit(1000)
      .all(),
  ]);

  const out: MovPlaya[] = [];
  for (const t of tks) {
    const anulado = t.estado === 'anulado';
    const enRevision = t.estado === 'revisar';
    // Marcado por el operador: queda a la vista quién lo marcó, aunque después el dueño lo confirme o lo reabra
    const marca = t.revisarMotivo ? `${TEXTO_REVISAR[t.revisarMotivo]}${t.revisarNota ? ` (${t.revisarNota})` : ''} · marcó ${t.revisarPor ?? '—'}` : null;
    let nota: string | null = null;
    if (enRevision) nota = `${marca} · espera la decisión del dueño`;
    else if (anulado && marca) nota = `${marca} · confirmó ${t.anuladoPor ?? '—'}`;
    else if (anulado) nota = `${t.anuladoMotivo ?? 'Anulado'}${t.anuladoPor ? ` (${t.anuladoPor})` : ''}`;
    else if (t.estado === 'pagado') nota = 'Pagó, esperando la salida';
    else if (marca) nota = `${marca} · el dueño lo devolvió a la playa`;
    out.push({
      clave: `T-${t.id}`,
      tipo: enRevision ? 'revisar' : anulado ? 'anulado' : 'ticket',
      patente: t.patente,
      quien: null,
      entradaEn: t.ingresoEn,
      salidaEn: t.salidaEn,
      minutos: t.minutos ?? minutosEntre(t.ingresoEn, t.salidaEn),
      monto: anulado ? null : t.monto,
      medio: t.medio,
      origenEntrada: t.origen,
      origenSalida: t.salidaOrigen,
      registro: t.ingresoPor,
      cobradoPor: t.cobradoPor,
      // Ticket pasado a "No paga": quién lo decidió
      autorizo: anulado && t.anuladoMotivo?.startsWith('Sin cargo') ? t.anuladoPor : null,
      nota,
      fotoEntrada: t.fotoIngreso,
      fotoSalida: t.fotoSalida,
      adentro: t.estado === 'en_playa' || t.estado === 'pagado',
    });
  }
  for (const e of est) {
    const notas = [e.ticketAnuladoId ? `Era el ticket N° ${e.ticketAnuladoId}` : null, e.conCuotaVencida ? 'Entró con la cuota vencida' : null].filter(Boolean);
    out.push({
      clave: `E-${e.id}`,
      tipo: e.tipo === 'exento' ? 'sin_cargo' : 'abonado',
      patente: e.patente,
      quien: e.tipo === 'exento' ? textoSinCargo(e) : e.nombre,
      entradaEn: e.entradaEn,
      salidaEn: e.salidaEn,
      minutos: minutosEntre(e.entradaEn, e.salidaEn),
      monto: 0,
      medio: null,
      origenEntrada: e.origen,
      origenSalida: e.salidaOrigen,
      registro: e.registro,
      cobradoPor: null,
      autorizo: e.tipo === 'exento' ? (e.autorizo ?? e.registro) : null,
      nota: notas.length ? notas.join(' · ') : null,
      fotoEntrada: e.fotoEntrada,
      fotoSalida: e.fotoSalida,
      adentro: e.salidaEn == null,
    });
  }
  for (const l of lec) {
    const tipo = l.resolucion === 'descartada' ? 'descartada' : l.resolucion === 'salio' ? 'sin_confirmar' : 'por_confirmar';
    out.push({
      clave: `L-${l.id}`,
      tipo,
      patente: l.patente,
      quien: l.aviso,
      entradaEn: l.leidaEn,
      salidaEn: l.resolucion === 'salio' ? l.resueltaEn : null,
      minutos: l.resolucion === 'salio' ? minutosEntre(l.leidaEn, l.resueltaEn) : null,
      monto: null,
      medio: null,
      origenEntrada: 'camara',
      origenSalida: l.resolucion === 'salio' ? 'camara' : null,
      registro: l.por,
      cobradoPor: null,
      autorizo: null,
      nota: tipo === 'por_confirmar' ? 'Esperando que la cabina elija ticket o sin cargo' : l.nota,
      fotoEntrada: l.foto,
      fotoSalida: null,
      adentro: tipo === 'por_confirmar',
    });
  }
  return out.sort((a, b) => b.entradaEn - a.entradaEn);
}

/* ---------- Ficha que se abre al tocar un cobro de la caja ---------- */

const VISITAS_FICHA = 10;
const CUOTAS_FICHA = 6;

/**
 * Desde un cobro de ticket: el ticket, sus últimas visitas por patente y si esa patente es de un abonado o sin cargo.
 * Desde una cuota: el abonado, sus últimas cuotas y las últimas visitas de sus patentes.
 * Todas las búsquedas van por índice (patente, abonado_id) y con límite.
 */
export async function fichaDominio(db: Conn, p: { ticketId?: number; abonadoId?: number }, config: Pick<Config, 'abonoGraciaDias'>, ahora = Date.now()): Promise<FichaDominio> {
  let ticket: FichaDominio['ticket'] = null;
  let abonadoId = p.abonadoId ?? null;

  if (p.ticketId) {
    const uIng = alias(usuarios, 'u_ing');
    const uCob = alias(usuarios, 'u_cob');
    const f = await db
      .select({ ...columnasTicket, ingresoPor: uIng.nombre, cobradoPor: uCob.nombre })
      .from(tickets)
      .innerJoin(tarifas, eq(tarifas.id, tickets.tarifaId))
      .leftJoin(uIng, eq(uIng.id, tickets.ingresoUsuarioId))
      .leftJoin(uCob, eq(uCob.id, tickets.cobradoPorId))
      .where(eq(tickets.id, p.ticketId))
      .get();
    if (!f) throw new ErrorNegocio('NOT_FOUND', 'No se encontró ese ticket.');
    ticket = { ...aTicket(f), ingresoPor: f.ingresoPor, cobradoPor: f.cobradoPor };
    if (!esSinPatente(ticket.patente)) {
      const ap = await db.select({ abonadoId: abonadoPatentes.abonadoId }).from(abonadoPatentes).where(eq(abonadoPatentes.patente, ticket.patente)).get();
      abonadoId = ap?.abonadoId ?? null;
    }
  }

  let abonado: Abonado | null = null;
  let cuotas: FichaDominio['cuotas'] = [];
  if (abonadoId != null) {
    const [fila, pats, adentro, movs] = await Promise.all([
      db.select({ a: abonados, autorizadoPor: usuarios.nombre }).from(abonados).leftJoin(usuarios, eq(usuarios.id, abonados.autorizadoPorId)).where(eq(abonados.id, abonadoId)).get(),
      db.select({ patente: abonadoPatentes.patente }).from(abonadoPatentes).where(eq(abonadoPatentes.abonadoId, abonadoId)).orderBy(asc(abonadoPatentes.id)).all(),
      db.select({ patente: estadiasAbonado.patente }).from(estadiasAbonado).where(and(eq(estadiasAbonado.abonadoId, abonadoId), isNull(estadiasAbonado.salidaEn))).get(),
      db
        .select({ id: movimientosCaja.id, en: movimientosCaja.creadoEn, monto: movimientosCaja.monto, medio: movimientosCaja.medio, concepto: movimientosCaja.concepto, por: usuarios.nombre })
        .from(movimientosCaja)
        .leftJoin(usuarios, eq(usuarios.id, movimientosCaja.usuarioId))
        .where(eq(movimientosCaja.abonadoId, abonadoId))
        .orderBy(desc(movimientosCaja.creadoEn))
        .limit(CUOTAS_FICHA)
        .all(),
    ]);
    if (!fila) throw new ErrorNegocio('NOT_FOUND', 'No se encontró ese abonado.');
    const a = fila.a;
    abonado = {
      id: a.id,
      tipo: a.tipo,
      nombre: a.nombre,
      telefono: a.telefono,
      notas: a.notas,
      cuotaMensual: a.cuotaMensual,
      vigenteHasta: a.vigenteHasta,
      motivo: a.motivo,
      exentoHasta: a.exentoHasta,
      autorizadoPor: a.tipo === 'exento' ? fila.autorizadoPor : null,
      activo: a.activo,
      patentes: pats.map((x) => x.patente),
      estado: estadoAbono(a, isoDia(ahora), config.abonoGraciaDias),
      adentro: adentro?.patente ?? null,
    };
    cuotas = movs.map((m) => ({ ...m, por: m.por ?? 'Cámara' }));
  }

  // Visitas: desde un ticket, las de esa patente; desde una cuota, las de todas las patentes del abonado
  const patentes = ticket ? [ticket.patente] : (abonado?.patentes ?? []);
  const [tks, est] = await Promise.all([
    patentes.length
      ? db
          .select({ id: tickets.id, patente: tickets.patente, estado: tickets.estado, ingresoEn: tickets.ingresoEn, salidaEn: tickets.salidaEn, monto: tickets.monto })
          .from(tickets)
          .where(inArray(tickets.patente, patentes))
          .orderBy(desc(tickets.ingresoEn))
          .limit(VISITAS_FICHA)
          .all()
      : [],
    patentes.length || abonadoId != null
      ? db
          .select({ id: estadiasAbonado.id, tipo: estadiasAbonado.tipo, patente: estadiasAbonado.patente, entradaEn: estadiasAbonado.entradaEn, salidaEn: estadiasAbonado.salidaEn, ticketAnuladoId: estadiasAbonado.ticketAnuladoId })
          .from(estadiasAbonado)
          .where(ticket ? eq(estadiasAbonado.patente, ticket.patente) : eq(estadiasAbonado.abonadoId, abonadoId!))
          .orderBy(desc(estadiasAbonado.entradaEn))
          .limit(VISITAS_FICHA)
          .all()
      : [],
  ]);
  // Un ticket que se pasó a "No paga" ya figura por su estadía: no se muestra dos veces
  const pasadosASinCargo = new Set(est.map((e) => e.ticketAnuladoId).filter((x) => x != null));
  const visitas: VisitaFicha[] = [
    ...tks
      .filter((t) => !pasadosASinCargo.has(t.id))
      .map((t): VisitaFicha => ({
        clave: `T-${t.id}`,
        tipo: t.estado === 'anulado' ? 'anulado' : t.estado === 'revisar' ? 'revisar' : 'ticket',
        patente: t.patente,
        entradaEn: t.ingresoEn,
        salidaEn: t.salidaEn,
        monto: t.estado === 'anulado' ? null : t.monto,
        adentro: t.estado === 'en_playa' || t.estado === 'pagado',
      })),
    ...est.map((e): VisitaFicha => ({
      clave: `E-${e.id}`,
      tipo: e.tipo === 'exento' ? 'sin_cargo' : 'abonado',
      patente: e.patente,
      entradaEn: e.entradaEn,
      salidaEn: e.salidaEn,
      monto: 0,
      adentro: e.salidaEn == null,
    })),
  ]
    .sort((a, b) => b.entradaEn - a.entradaEn)
    .slice(0, VISITAS_FICHA);

  return { ticket, abonado, cuotas, visitas };
}

/* ---------- Ajustes (solo administradores) ---------- */

export async function guardarAjustes(db: DB, p: { config: Config; precios: { id: number; precioHora: number }[]; usuarioId: number }) {
  const antes = await obtenerConfig(db);
  await db.batch([
    db.update(configuracion).set(p.config).where(eq(configuracion.id, 1)),
    ...p.precios.map((t) => db.update(tarifas).set({ precioHora: t.precioHora }).where(eq(tarifas.id, t.id))),
    db.insert(auditoria).values({ usuarioId: p.usuarioId, accion: 'ajustes_guardados', detalle: JSON.stringify({ antes, despues: p.config, precios: p.precios }), creadoEn: Date.now() }),
  ]);
}

/* ---------- Cámaras LPR ---------- */

export async function procesarEventoCamara(
  db: DB,
  p: { camara: 'entrada' | 'salida'; patente: string; confianza?: number | null; fotoUrl?: string | null; externoId?: string | null; simulado?: boolean; ahora?: number },
): Promise<EventoCamara & { duplicado?: boolean; pedirFoto?: boolean }> {
  const ahora = p.ahora ?? Date.now();
  const patente = normalizarPatente(p.patente);
  // Lo que leyó la cámara con los "?" de los caracteres ilegibles ("" si no leyó nada)
  const cruda = lecturaCruda(p.patente).replace(/^\?+$/, '');

  if (p.externoId) {
    const previo = await db.select().from(eventosCamara).where(eq(eventosCamara.externoId, p.externoId)).get();
    if (previo) return { ...previo, duplicado: true };
  }

  let mensaje: string;
  let alerta = false;
  let ticketId: number | null = null;
  let sugeridoTicketId: number | null = null;
  // Lecturas que hay que revisar: el sistema le pide al puente la foto y la guarda para verla desde el celular
  let pedirFoto = false;
  const fotoRevisar = p.fotoUrl ?? (p.externoId ? `/api/fotos/${encodeURIComponent(p.externoId)}` : null);
  let marcado: { id: number; motivo: MotivoRevisar | null; salidaEn: number | null } | undefined;
  const valida = patenteValida(patente);
  const activo = valida ? (await selectTickets(db).where(and(eq(tickets.patente, patente), inArray(tickets.estado, ACTIVOS))).get()) : undefined;
  const estadia = valida && !activo ? await estadiaAbierta(db, patente) : undefined;
  const pendiente = valida && !activo && !estadia ? await lecturaPendienteDe(db, patente) : undefined;

  /** Salida que no coincide con nadie: busca un auto de la playa con una patente parecida (O/0, B/8, "?"…) */
  async function sugerirParecido(leida: string) {
    if (!leida) return false;
    // Solo los autos adentro (≤ capacidad de la playa), por el índice de estado
    const adentro = await db.select({ id: tickets.id, patente: tickets.patente }).from(tickets).where(inArray(tickets.estado, ACTIVOS)).all();
    const parecidos = adentro.filter((t) => pareceLaMisma(leida, t.patente));
    if (parecidos.length !== 1) return false;
    sugeridoTicketId = parecidos[0].id;
    mensaje = `Salida: leyó ${leida}. ¿Es ${parecidos[0].patente} (ticket N° ${parecidos[0].id})? Confirmar en la cabina.`;
    alerta = true;
    pedirFoto = true;
    return true;
  }

  if (!valida && p.camara === 'entrada') {
    // Patente no legible o auto sin chapa: el ticket sale igual con la hora real, para corregir con la foto
    const t = await ingresarSinPatente(db, { origen: 'camara', usuarioId: null, leida: cruda, fotoUrl: fotoRevisar, ahora });
    ticketId = t.id;
    mensaje = `Patente no legible${cruda ? ` (leyó ${cruda})` : ''} · Ticket N° ${t.id} SIN PATENTE · revisar con la foto`;
    alerta = true;
    pedirFoto = true;
  } else if (!valida) {
    if (!(await sugerirParecido(cruda))) {
      mensaje = `Salida con patente no legible${cruda ? ` (leyó ${cruda})` : ''}. Revisar con la foto.`;
      alerta = true;
      pedirFoto = true;
    }
  } else if (p.camara === 'entrada') {
    if (activo || estadia || pendiente) {
      ticketId = activo?.id ?? null;
      // Dos lecturas seguidas del mismo auto: se ignora sin alarmar
      const lecturaDoble = ahora - (activo?.ingresoEn ?? estadia?.entradaEn ?? pendiente!.leidaEn) < 2 * 60_000;
      const quien = activo ? `ticket N° ${activo.id}` : estadia ? `${estadia.tipo === 'exento' ? 'sin cargo' : 'abonado'} ${estadia.nombre}` : 'ingreso por confirmar';
      mensaje = lecturaDoble ? `Lectura repetida (${quien}).` : `Ya figuraba en playa (${quien}). Revisar.`;
      alerta = !lecturaDoble;
    } else {
      const config = await obtenerConfig(db);
      const hoy = isoDia(ahora);
      const conocido = await abonadoDePatente(db, patente, hoy);
      const estado = conocido ? estadoAbono(conocido, hoy, config.abonoGraciaDias) : null;

      if ((estado && entraSinTicket(estado, config)) || !config.camaraConfirma) {
        // Conocido (abonado o sin cargo) → entra solo. O el negocio eligió ticket automático para los desconocidos.
        const r = await ingresar(db, { patente, origen: 'camara', usuarioId: null, fotoUrl: p.fotoUrl, ahora });
        if (r.abono) {
          const e = r.abono.estadia;
          mensaje = e.tipo === 'exento'
            ? `Sin cargo · ${e.nombre}${e.motivo ? ` (${e.motivo})` : ''} · sin ticket`
            : `Abonado · ${e.nombre} · sin ticket${r.avisoAbono ? ` · ${r.avisoAbono}` : ''}`;
          alerta = r.abono.estado === 'vencido';
        } else {
          ticketId = r.ticket!.id;
          mensaje = `Ingreso registrado · Ticket N° ${r.ticket!.id}${r.avisoAbono ? ` · ${r.avisoAbono}` : ''}`;
          alerta = !!r.avisoAbono;
        }
      } else {
        // Desconocido → la cabina elige "Ticket" o "Sin cargo". La hora de ingreso queda la de la cámara.
        const aviso = conocido && estado ? `${conocido.nombre}: ${textoCuota(estado, conocido.vigenteHasta) ?? 'abonado'}` : null;
        try {
          await db.insert(lecturasPendientes).values({ patente, leidaEn: ahora, fotoUrl: p.fotoUrl ?? null, aviso });
          mensaje = `Por confirmar en la cabina: ticket o sin cargo${aviso ? ` · ${aviso}` : ''}`;
        } catch (e) {
          if (!esUnique(e)) throw e;
          mensaje = 'Lectura repetida (ingreso por confirmar).';
        }
      }
    }
  } else if (estadia) {
    await salidaAbonado(db, { estadiaId: estadia.id, origen: 'camara', fotoUrl: p.fotoUrl, ahora });
    mensaje = `${estadia.tipo === 'exento' ? 'Sin cargo' : 'Abonado'} · ${estadia.nombre} · salida registrada`;
  } else if (pendiente) {
    // Entró, nadie eligió ticket ni sin cargo, y ya se fue: queda registrado para revisar
    await db
      .update(lecturasPendientes)
      .set({ resueltaEn: ahora, resolucion: 'salio', nota: 'Salió sin que se confirmara el ingreso' })
      .where(and(eq(lecturasPendientes.id, pendiente.id), isNull(lecturasPendientes.resueltaEn)));
    mensaje = `Salió sin confirmar el ingreso (entró ${hhmm(pendiente.leidaEn)}). Revisar.`;
    alerta = true;
  } else if (!activo && valida && (marcado = await db.select({ id: tickets.id, motivo: tickets.revisarMotivo, salidaEn: tickets.salidaEn }).from(tickets).where(and(eq(tickets.patente, patente), eq(tickets.estado, 'revisar'))).get())) {
    // La cabina ya lo marcó "se fue sin pagar": se anota la salida en ese ticket, sin repetir la alarma
    if (marcado.salidaEn == null) await db.update(tickets).set({ salidaEn: ahora, salidaOrigen: 'camara', fotoSalidaUrl: p.fotoUrl ?? null }).where(eq(tickets.id, marcado.id));
    ticketId = marcado.id;
    mensaje = `Salida registrada · ticket N° ${marcado.id} ya marcado "${TEXTO_REVISAR[marcado.motivo ?? 'sin_pagar']}" para revisar.`;
  } else if (!activo) {
    const abonado = await abonadoDePatente(db, patente, isoDia(ahora));
    // Abonado o sin cargo conocido sin entrada registrada (p. ej. la cámara no lo leyó al entrar): se anota sin alarmar
    if (abonado) mensaje = `${abonado.tipo === 'exento' ? 'Sin cargo' : 'Abonado'} · ${abonado.nombre} · salió sin entrada registrada`;
    else if (!(await sugerirParecido(patente))) {
      mensaje = 'Salió una patente sin ticket abierto. Revisar.';
      alerta = true;
      pedirFoto = true;
    }
  } else {
    const t = aTicket(activo);
    ticketId = t.id;
    if (t.estado === 'pagado') {
      await db.update(tickets).set({ estado: 'cerrado', salidaEn: ahora, salidaOrigen: 'camara', fotoSalidaUrl: p.fotoUrl ?? null }).where(eq(tickets.id, t.id));
      const tarde = t.salidaLimiteEn != null && ahora > t.salidaLimiteEn;
      mensaje = tarde ? `Salió fuera de tiempo (límite ${hhmm(t.salidaLimiteEn!)}). Revisar diferencia.` : 'Salida correcta: pagado y a tiempo. Ticket liberado.';
      alerta = tarde;
    } else {
      const config = await obtenerConfig(db);
      const debe = calcularCobro(t.ingresoEn, ahora, t.precioHora, config).monto;
      mensaje = `SALIDA SIN PAGO · debía ${fmtPesos(debe)}`;
      alerta = true;
    }
  }

  const ev = await db
    .insert(eventosCamara)
    .values({
      camara: p.camara,
      patente: cruda || patente || '?',
      confianza: p.confianza ?? null,
      fotoUrl: pedirFoto ? fotoRevisar : (p.fotoUrl ?? null),
      recibidoEn: ahora,
      ticketId,
      sugeridoTicketId,
      mensaje: mensaje!,
      alerta,
      simulado: !!p.simulado,
      externoId: p.externoId ?? null,
    })
    .returning()
    .get();
  return { id: ev.id, camara: ev.camara, patente: ev.patente, mensaje: ev.mensaje, alerta: ev.alerta, recibidoEn: ev.recibidoEn, ticketId: ev.ticketId, pedirFoto: pedirFoto && !!p.externoId };
}

/**
 * La cabina responde a una sugerencia de salida ("¿Es AB 123 CD?").
 * Confirmar = es ese auto: si había pagado se libera el ticket; si no, queda la alerta de salida sin pago.
 */
export async function resolverSugerencia(db: DB, p: { eventoId: number; decision: 'confirmar' | 'descartar'; usuarioId: number }) {
  const ev = await db.select().from(eventosCamara).where(eq(eventosCamara.id, p.eventoId)).get();
  if (!ev?.sugeridoTicketId) throw new ErrorNegocio('NOT_FOUND', 'No se encontró la sugerencia.');
  if (ev.sugerenciaResultado) throw new ErrorNegocio('CONFLICT', 'Esa sugerencia ya se resolvió.');
  const tomada = await db
    .update(eventosCamara)
    .set({ sugerenciaResultado: p.decision === 'confirmar' ? 'confirmada' : 'descartada', sugerenciaPorId: p.usuarioId })
    .where(and(eq(eventosCamara.id, ev.id), isNull(eventosCamara.sugerenciaResultado)))
    .returning({ id: eventosCamara.id })
    .all();
  if (!tomada.length) throw new ErrorNegocio('CONFLICT', 'Esa sugerencia ya se resolvió.');
  let mensaje = `Descartado: no era el ticket N° ${ev.sugeridoTicketId}.`;
  if (p.decision === 'confirmar') {
    const t = await obtenerTicket(db, ev.sugeridoTicketId);
    if (t?.estado === 'pagado') {
      await db.update(tickets).set({ estado: 'cerrado', salidaEn: ev.recibidoEn, salidaOrigen: 'camara', fotoSalidaUrl: ev.fotoUrl }).where(and(eq(tickets.id, t.id), eq(tickets.estado, 'pagado')));
      mensaje = `Confirmado: era ${t.patente}. Salida registrada, ticket N° ${t.id} liberado.`;
    } else if (t?.estado === 'en_playa') {
      const debe = calcularCobro(t.ingresoEn, ev.recibidoEn, t.precioHora, await obtenerConfig(db)).monto;
      mensaje = `Confirmado: era ${t.patente}. SALIDA SIN PAGO · debía ${fmtPesos(debe)}`;
    } else mensaje = `Confirmado: era el ticket N° ${ev.sugeridoTicketId}, que ya no estaba en la playa.`;
  }
  await db.batch([
    db.update(eventosCamara).set({ mensaje: `${ev.mensaje} → ${mensaje}`, ticketId: p.decision === 'confirmar' ? ev.sugeridoTicketId : ev.ticketId }).where(eq(eventosCamara.id, ev.id)),
    db.insert(auditoria).values({ usuarioId: p.usuarioId, accion: 'sugerencia_salida', detalle: JSON.stringify({ evento: ev.id, ticket: ev.sugeridoTicketId, decision: p.decision }), creadoEn: Date.now() }),
  ]);
  return mensaje;
}

async function sugerenciasPendientes(db: Conn, ahora: number): Promise<Sugerencia[]> {
  // Índice parcial ix_eventos_sugerencia_pendiente: solo lee las sugerencias abiertas
  const filas = await db
    .select({ eventoId: eventosCamara.id, leida: eventosCamara.patente, recibidoEn: eventosCamara.recibidoEn, fotoUrl: eventosCamara.fotoUrl, ticketId: tickets.id, patente: tickets.patente, estado: tickets.estado })
    .from(eventosCamara)
    .innerJoin(tickets, eq(tickets.id, eventosCamara.sugeridoTicketId))
    .where(and(isNotNull(eventosCamara.sugeridoTicketId), isNull(eventosCamara.sugerenciaResultado), gte(eventosCamara.recibidoEn, ahora - 86_400_000)))
    .orderBy(desc(eventosCamara.recibidoEn))
    .limit(20)
    .all();
  return filas;
}

/* ---------- Fotos de lecturas a revisar ---------- */

const DIAS_FOTOS = 30;

/** Guarda la foto que manda el puente (solo de lecturas que el sistema pidió revisar). Borra las de más de 30 días. */
export async function guardarFotoLectura(db: DB, p: { externoId: string; jpeg: Buffer; ahora?: number }) {
  const ahora = p.ahora ?? Date.now();
  const pedida = await db.select({ id: eventosCamara.id }).from(eventosCamara).where(and(eq(eventosCamara.externoId, p.externoId), isNotNull(eventosCamara.fotoUrl))).get();
  if (!pedida) throw new ErrorNegocio('NOT_FOUND', 'Esa lectura no tiene una foto pendiente.');
  await db.batch([
    db.insert(fotosLectura).values({ externoId: p.externoId, datos: p.jpeg, creadoEn: ahora }).onConflictDoNothing(),
    db.delete(fotosLectura).where(lte(fotosLectura.creadoEn, ahora - DIAS_FOTOS * 86_400_000)),
  ]);
}

export async function obtenerFotoLectura(db: DB, externoId: string) {
  return (await db.select({ datos: fotosLectura.datos }).from(fotosLectura).where(eq(fotosLectura.externoId, externoId)).get())?.datos ?? null;
}

/* ---------- Abonados mensuales y vehículos sin cargo ---------- */

/**
 * Abonado o sin cargo ACTIVO dueño de esa patente. Los dados de baja y los sin cargo
 * con el período terminado entran como cualquier auto (devuelve null).
 */
async function abonadoDePatente(db: Conn, patente: string, hoy: string) {
  const f = await db
    .select({
      id: abonados.id,
      tipo: abonados.tipo,
      nombre: abonados.nombre,
      motivo: abonados.motivo,
      vigenteHasta: abonados.vigenteHasta,
      exentoHasta: abonados.exentoHasta,
      activo: abonados.activo,
    })
    .from(abonadoPatentes)
    .innerJoin(abonados, eq(abonados.id, abonadoPatentes.abonadoId))
    .where(and(eq(abonadoPatentes.patente, patente), eq(abonados.activo, true)))
    .get();
  if (!f || (f.tipo === 'exento' && f.exentoHasta && hoy > f.exentoHasta)) return null;
  return f;
}

const textoSinCargo = (d: { nombre: string; motivo: string }) => (d.motivo && d.motivo !== d.nombre ? `${d.nombre} · ${d.motivo}` : d.nombre);

/**
 * Registra un ingreso sin cargo y deja la patente cargada como "sin cargo" con el alcance elegido
 * (solo hoy, hasta una fecha o siempre), así la próxima vez la cámara la reconoce sola.
 * Si la patente ya estaba cargada como sin cargo, actualiza ese registro.
 */
async function registrarSinCargo(
  tx: Conn,
  p: { patente: string; datos: DatosSinCargo; entradaEn: number; origen: 'manual' | 'camara'; fotoUrl?: string | null; usuarioId: number; ticketAnuladoId?: number | null; ahora: number },
): Promise<EstadiaAbonado> {
  const motivo = p.datos.motivo.trim();
  const nombre = p.datos.nombre.trim() || motivo || 'Sin cargo';
  const hasta = hastaSinCargo(p.datos.alcance, isoDia(p.ahora), p.datos.hasta);

  const previo = await tx
    .select({ id: abonados.id, tipo: abonados.tipo, nombre: abonados.nombre, activo: abonados.activo })
    .from(abonadoPatentes)
    .innerJoin(abonados, eq(abonados.id, abonadoPatentes.abonadoId))
    .where(eq(abonadoPatentes.patente, p.patente))
    .get();
  if (previo?.tipo === 'abonado' && previo.activo)
    throw new ErrorNegocio('CONFLICT', `${p.patente} es del abonado ${previo.nombre}. Para que no pague, cobrale la cuota o pasalo a sin cargo en Abonados.`);

  let abonadoId: number;
  if (previo?.tipo === 'exento') {
    abonadoId = previo.id;
    await tx.update(abonados).set({ nombre, motivo, exentoHasta: hasta, activo: true, autorizadoPorId: p.usuarioId }).where(eq(abonados.id, abonadoId));
  } else {
    // Patente nueva, o de un abonado dado de baja: se la saca de ese registro y se crea uno sin cargo
    if (previo) await tx.delete(abonadoPatentes).where(eq(abonadoPatentes.patente, p.patente));
    abonadoId = (
      await tx.insert(abonados).values({ tipo: 'exento', nombre, motivo, cuotaMensual: 0, exentoHasta: hasta, autorizadoPorId: p.usuarioId, creadoEn: p.ahora }).returning({ id: abonados.id }).get()
    ).id;
    await tx.insert(abonadoPatentes).values({ abonadoId, patente: p.patente });
  }

  let id: number;
  try {
    id = (
      await tx
        .insert(estadiasAbonado)
        .values({ abonadoId, tipo: 'exento', ticketAnuladoId: p.ticketAnuladoId ?? null, patente: p.patente, entradaEn: p.entradaEn, entradaOrigen: p.origen, entradaUsuarioId: p.usuarioId, fotoEntradaUrl: p.fotoUrl ?? null })
        .returning({ id: estadiasAbonado.id })
        .get()
    ).id;
  } catch (e) {
    if (esUnique(e)) throw new ErrorNegocio('CONFLICT', `${p.patente} ya está en la playa.`);
    throw e;
  }
  await tx.insert(auditoria).values({
    usuarioId: p.usuarioId,
    accion: 'sin_cargo',
    detalle: JSON.stringify({ patente: p.patente, nombre, motivo, alcance: p.datos.alcance, hasta, estadia: id, ticketAnulado: p.ticketAnuladoId ?? null }),
    creadoEn: p.ahora,
  });
  return { id, abonadoId, tipo: 'exento', nombre, motivo, patente: p.patente, entradaEn: p.entradaEn, origen: p.origen, conCuotaVencida: false };
}

/** Ingreso manual sin cargo (el operador tipea la patente y elige "Sin cargo"). */
export async function ingresarSinCargo(db: DB, p: { patente: string; datos: DatosSinCargo; usuarioId: number; ahora?: number }) {
  const patente = normalizarPatente(p.patente);
  if (!patenteValida(patente)) throw new ErrorNegocio('BAD_REQUEST', `"${patente || p.patente}" no es una patente válida. Usá AB123CD o ABC123.`);
  const ahora = p.ahora ?? Date.now();
  return db.transaction(async (tx) => {
    await exigirAfuera(tx, patente);
    return registrarSinCargo(tx, { patente, datos: p.datos, entradaEn: ahora, origen: 'manual', usuarioId: p.usuarioId, ahora });
  });
}

/**
 * La cabina resuelve un ingreso que leyó la cámara:
 * - 'ticket': se emite el ticket con la hora de la lectura.
 * - 'sin_cargo': entra sin ticket y la patente queda cargada según el alcance.
 * - 'descartar': la lectura no corresponde a un ingreso real (lectura falsa, auto que no entró). Queda registrado.
 */
export async function resolverIngreso(
  db: DB,
  p: { id: number; decision: 'ticket' | 'sin_cargo' | 'descartar'; tarifaId?: number; sinCargo?: DatosSinCargo; nota?: string; usuarioId: number; ahora?: number },
): Promise<{ ticket: Ticket | null; estadia: EstadiaAbonado | null }> {
  const ahora = p.ahora ?? Date.now();
  if (p.decision === 'sin_cargo' && !p.sinCargo) throw new ErrorNegocio('BAD_REQUEST', 'Faltan los datos del sin cargo.');
  return db.transaction(async (tx) => {
    // Se "toma" la lectura: si dos equipos tocan a la vez, solo uno la resuelve
    const [l] = await tx
      .update(lecturasPendientes)
      .set({ resueltaEn: ahora, resolucion: p.decision === 'descartar' ? 'descartada' : p.decision, usuarioId: p.usuarioId, nota: p.decision === 'descartar' ? p.nota?.trim() || 'Lectura descartada' : null })
      .where(and(eq(lecturasPendientes.id, p.id), isNull(lecturasPendientes.resueltaEn)))
      .returning()
      .all();
    if (!l) throw new ErrorNegocio('CONFLICT', 'Ese ingreso ya lo resolvió otro usuario.');

    if (p.decision === 'descartar') {
      await tx.insert(auditoria).values({ usuarioId: p.usuarioId, accion: 'lectura_descartada', detalle: JSON.stringify({ lectura: l.id, patente: l.patente, nota: l.nota }), creadoEn: ahora });
      return { ticket: null, estadia: null };
    }
    if (p.decision === 'sin_cargo') {
      const estadia = await registrarSinCargo(tx, { patente: l.patente, datos: p.sinCargo!, entradaEn: l.leidaEn, origen: 'camara', fotoUrl: l.fotoUrl, usuarioId: p.usuarioId, ahora });
      await tx.update(lecturasPendientes).set({ estadiaId: estadia.id }).where(eq(lecturasPendientes.id, l.id));
      return { ticket: null, estadia };
    }
    const r = await ingresar(tx, { patente: l.patente, tarifaId: p.tarifaId, origen: 'camara', usuarioId: p.usuarioId, fotoUrl: l.fotoUrl, ahora: l.leidaEn });
    await tx.update(lecturasPendientes).set({ ticketId: r.ticket?.id ?? null, estadiaId: r.abono?.estadia.id ?? null }).where(eq(lecturasPendientes.id, l.id));
    return { ticket: r.ticket, estadia: r.abono?.estadia ?? null };
  });
}

/**
 * Pasa a sin cargo un ticket ya emitido (todavía sin cobrar): el ticket queda anulado con el motivo
 * y la estadía sigue como sin cargo desde la misma hora de ingreso.
 */
export async function ticketASinCargo(db: DB, p: { ticketId: number; datos: DatosSinCargo; usuarioId: number; ahora?: number }) {
  const ahora = p.ahora ?? Date.now();
  return db.transaction(async (tx) => {
    const t = await obtenerTicket(tx, p.ticketId);
    if (!t) throw new ErrorNegocio('NOT_FOUND', 'No se encontró el ticket.');
    if (t.estado !== 'en_playa') throw new ErrorNegocio('CONFLICT', 'Solo se puede pasar a sin cargo un ticket que todavía no se cobró.');
    const motivo = `Sin cargo · ${textoSinCargo({ nombre: p.datos.nombre.trim() || p.datos.motivo, motivo: p.datos.motivo.trim() })}`;
    const filas = await tx
      .update(tickets)
      .set({ estado: 'anulado', anuladoMotivo: motivo, anuladoPorId: p.usuarioId })
      .where(and(eq(tickets.id, t.id), eq(tickets.estado, 'en_playa')))
      .returning({ id: tickets.id })
      .all();
    if (!filas.length) throw new ErrorNegocio('CONFLICT', `El ticket N° ${t.id} ya fue cobrado.`);
    const foto = (await tx.select({ f: tickets.fotoIngresoUrl }).from(tickets).where(eq(tickets.id, t.id)).get())?.f ?? null;
    return registrarSinCargo(tx, { patente: t.patente, datos: p.datos, entradaEn: t.ingresoEn, origen: t.origen, fotoUrl: foto, usuarioId: p.usuarioId, ticketAnuladoId: t.id, ahora });
  });
}

const columnasEstadia = {
  id: estadiasAbonado.id,
  abonadoId: estadiasAbonado.abonadoId,
  tipo: estadiasAbonado.tipo,
  nombre: abonados.nombre,
  motivo: abonados.motivo,
  patente: estadiasAbonado.patente,
  entradaEn: estadiasAbonado.entradaEn,
  origen: estadiasAbonado.entradaOrigen,
  conCuotaVencida: estadiasAbonado.conCuotaVencida,
};

async function estadiaAbierta(db: Conn, patente: string): Promise<EstadiaAbonado | undefined> {
  return db
    .select(columnasEstadia)
    .from(estadiasAbonado)
    .innerJoin(abonados, eq(abonados.id, estadiasAbonado.abonadoId))
    .where(and(eq(estadiasAbonado.patente, patente), isNull(estadiasAbonado.salidaEn)))
    .get();
}

async function estadiasAbiertas(db: Conn): Promise<EstadiaAbonado[]> {
  return db
    .select(columnasEstadia)
    .from(estadiasAbonado)
    .innerJoin(abonados, eq(abonados.id, estadiasAbonado.abonadoId))
    .where(isNull(estadiasAbonado.salidaEn))
    .orderBy(asc(estadiasAbonado.entradaEn))
    .all();
}

export async function listarAbonados(db: Conn, config: Pick<Config, 'abonoGraciaDias'>, ahora = Date.now()): Promise<Abonado[]> {
  const [filas, pats, adentro] = await Promise.all([
    db
      .select({ a: abonados, autorizadoPor: usuarios.nombre })
      .from(abonados)
      .leftJoin(usuarios, eq(usuarios.id, abonados.autorizadoPorId))
      .orderBy(desc(abonados.activo), asc(abonados.nombre))
      .all()
      .then((l) => l.map((f) => ({ ...f.a, autorizadoPor: f.autorizadoPor }))),
    db.select().from(abonadoPatentes).orderBy(asc(abonadoPatentes.id)).all(),
    db.select({ abonadoId: estadiasAbonado.abonadoId, patente: estadiasAbonado.patente }).from(estadiasAbonado).where(isNull(estadiasAbonado.salidaEn)).all(),
  ]);
  const hoy = isoDia(ahora);
  return filas.map((a) => ({
    id: a.id,
    tipo: a.tipo,
    nombre: a.nombre,
    telefono: a.telefono,
    notas: a.notas,
    cuotaMensual: a.cuotaMensual,
    vigenteHasta: a.vigenteHasta,
    motivo: a.motivo,
    exentoHasta: a.exentoHasta,
    autorizadoPor: a.tipo === 'exento' ? a.autorizadoPor : null,
    activo: a.activo,
    patentes: pats.filter((p) => p.abonadoId === a.id).map((p) => p.patente),
    estado: estadoAbono(a, hoy, config.abonoGraciaDias),
    adentro: adentro.find((e) => e.abonadoId === a.id)?.patente ?? null,
  }));
}

/**
 * Alta o edición (solo administradores). `vigenteHasta` permite cargar a los abonados que ya pagaron el mes.
 * Con tipo 'exento' (sin cargo) no hay cuota: se guarda el motivo y hasta cuándo (null = siempre).
 */
export async function guardarAbonado(
  db: DB,
  p: {
    id?: number;
    tipo?: TipoAbonado;
    nombre: string;
    telefono: string;
    notas: string;
    cuotaMensual: number;
    vigenteHasta: string | null;
    motivo?: string;
    exentoHasta?: string | null;
    patentes: string[];
    usuarioId: number;
    ahora?: number;
  },
) {
  const ahora = p.ahora ?? Date.now();
  const patentes = [...new Set(p.patentes.map(normalizarPatente).filter(Boolean))];
  if (!patentes.length) throw new ErrorNegocio('BAD_REQUEST', 'Cargá al menos una patente.');
  const invalida = patentes.find((x) => !patenteValida(x));
  if (invalida) throw new ErrorNegocio('BAD_REQUEST', `"${invalida}" no es una patente válida. Usá AB123CD o ABC123.`);

  const ocupadas = await db
    .select({ patente: abonadoPatentes.patente, abonadoId: abonadoPatentes.abonadoId, nombre: abonados.nombre })
    .from(abonadoPatentes)
    .innerJoin(abonados, eq(abonados.id, abonadoPatentes.abonadoId))
    .where(inArray(abonadoPatentes.patente, patentes))
    .all();
  const ajena = ocupadas.find((o) => o.abonadoId !== p.id);
  if (ajena) throw new ErrorNegocio('CONFLICT', `${ajena.patente} ya está cargada en el abonado ${ajena.nombre}.`);

  const tipo = p.tipo ?? 'abonado';
  const datos =
    tipo === 'exento'
      ? { tipo, nombre: p.nombre, telefono: p.telefono, notas: p.notas, cuotaMensual: 0, vigenteHasta: null, motivo: p.motivo?.trim() ?? '', exentoHasta: p.exentoHasta ?? null, autorizadoPorId: p.usuarioId }
      : { tipo, nombre: p.nombre, telefono: p.telefono, notas: p.notas, cuotaMensual: p.cuotaMensual, vigenteHasta: p.vigenteHasta, motivo: '', exentoHasta: null, autorizadoPorId: null };
  return db.transaction(async (tx) => {
    let id = p.id;
    let antes: unknown = null;
    if (id) {
      const previo = await tx.select().from(abonados).where(eq(abonados.id, id)).get();
      if (!previo) throw new ErrorNegocio('NOT_FOUND', 'No se encontró el abonado.');
      antes = { ...previo, patentes: (await tx.select({ p: abonadoPatentes.patente }).from(abonadoPatentes).where(eq(abonadoPatentes.abonadoId, id)).all()).map((x) => x.p) };
      await tx.update(abonados).set(datos).where(eq(abonados.id, id));
      await tx.delete(abonadoPatentes).where(eq(abonadoPatentes.abonadoId, id));
    } else {
      id = (await tx.insert(abonados).values({ ...datos, creadoEn: ahora }).returning({ id: abonados.id }).get()).id;
    }
    await tx.insert(abonadoPatentes).values(patentes.map((patente) => ({ abonadoId: id!, patente })));
    await tx.insert(auditoria).values({ usuarioId: p.usuarioId, accion: p.id ? 'abonado_editado' : 'abonado_creado', detalle: JSON.stringify({ id, antes, despues: { ...datos, patentes } }), creadoEn: ahora });
    return id!;
  });
}

export async function cambiarActivoAbonado(db: DB, p: { id: number; activo: boolean; usuarioId: number }) {
  const filas = await db.update(abonados).set({ activo: p.activo }).where(eq(abonados.id, p.id)).returning({ id: abonados.id }).all();
  if (!filas.length) throw new ErrorNegocio('NOT_FOUND', 'No se encontró el abonado.');
  await db.insert(auditoria).values({ usuarioId: p.usuarioId, accion: p.activo ? 'abonado_reactivado' : 'abonado_baja', detalle: JSON.stringify({ id: p.id }), creadoEn: Date.now() });
}

/** Cobra una o más cuotas: entra a la caja abierta como cobro y extiende el vencimiento. */
export async function cobrarAbono(db: DB, p: { abonadoId: number; meses: number; medio: Medio; usuarioId: number; ahora?: number }) {
  const ahora = p.ahora ?? Date.now();
  return db.transaction(async (tx) => {
    const a = await tx.select().from(abonados).where(eq(abonados.id, p.abonadoId)).get();
    if (!a) throw new ErrorNegocio('NOT_FOUND', 'No se encontró el abonado.');
    if (!a.activo) throw new ErrorNegocio('CONFLICT', `${a.nombre} está dado de baja. Reactivalo para cobrarle.`);
    if (a.tipo === 'exento') throw new ErrorNegocio('BAD_REQUEST', `${a.nombre} está cargado sin cargo: no paga cuota.`);
    if (a.cuotaMensual <= 0) throw new ErrorNegocio('BAD_REQUEST', `${a.nombre} no tiene cuota mensual cargada.`);
    const caja = await cajaAbierta(tx);
    if (!caja) throw new ErrorNegocio('CONFLICT', 'La caja está cerrada. Abrila para poder cobrar.');
    const config = await obtenerConfig(tx);
    const { desde, hasta } = periodoPago(a.vigenteHasta, isoDia(ahora), config.abonoGraciaDias, p.meses);
    const monto = a.cuotaMensual * p.meses;

    // Solo actualiza si nadie cobró en el medio (evita cobrar dos veces el mismo mes desde dos celulares)
    const ok = await tx
      .update(abonados)
      .set({ vigenteHasta: hasta })
      .where(and(eq(abonados.id, a.id), a.vigenteHasta == null ? isNull(abonados.vigenteHasta) : eq(abonados.vigenteHasta, a.vigenteHasta)))
      .returning({ id: abonados.id })
      .all();
    if (!ok.length) throw new ErrorNegocio('CONFLICT', `La cuota de ${a.nombre} se acaba de cobrar desde otro equipo.`);

    await tx.insert(movimientosCaja).values({
      cajaId: caja.id,
      tipo: 'cobro',
      concepto: `Abono ${a.nombre} · ${p.meses === 1 ? '1 mes' : `${p.meses} meses`} · hasta ${fmtDia(hasta)}`,
      monto,
      medio: p.medio,
      abonadoId: a.id,
      usuarioId: p.usuarioId,
      creadoEn: ahora,
    });
    return { nombre: a.nombre, desde, hasta, monto, medio: p.medio, meses: p.meses };
  });
}

export async function salidaAbonado(db: DB, p: { estadiaId: number; origen: 'manual' | 'camara'; fotoUrl?: string | null; ahora?: number }) {
  const filas = await db
    .update(estadiasAbonado)
    .set({ salidaEn: p.ahora ?? Date.now(), salidaOrigen: p.origen, fotoSalidaUrl: p.fotoUrl ?? null })
    .where(and(eq(estadiasAbonado.id, p.estadiaId), isNull(estadiasAbonado.salidaEn)))
    .returning({ id: estadiasAbonado.id })
    .all();
  if (!filas.length) throw new ErrorNegocio('CONFLICT', 'Ese abonado ya salió.');
}
