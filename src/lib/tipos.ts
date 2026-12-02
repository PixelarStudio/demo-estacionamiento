/** Tipos que viajan del servidor al navegador (sin datos sensibles). */
import type { Medio } from './formato';

export type Estado = 'en_playa' | 'pagado' | 'cerrado' | 'anulado' | 'revisar';
export type MotivoRevisar = 'sin_pagar' | 'lectura_erronea';
export const TEXTO_REVISAR: Record<MotivoRevisar, string> = { sin_pagar: 'Se fue sin pagar', lectura_erronea: 'Lectura errónea' };
export type Origen = 'manual' | 'camara';
export type Rol = 'admin' | 'operador';

export interface Config {
  capacidad: number;
  primerCorteMin: number;
  fraccionMin: number;
  toleranciaMin: number;
  estadiaHoras: number;
  ventanaSalidaMin: number;
  negocio: string;
  direccion: string;
  telefono: string;
  pie: string;
  imprimirFoto: boolean;
  abonoGraciaDias: number;
  abonoVencidoCobra: boolean;
  camaraConfirma: boolean;
}

/** abonado = paga cuota mensual · exento = sin cargo (dueño, familia, contratista, cortesía) */
export type TipoAbonado = 'abonado' | 'exento';
/** 'exento' = sin cargo vigente · 'fin' = se le terminó el período sin cargo */
export type EstadoAbono = 'al_dia' | 'gracia' | 'vencido' | 'baja' | 'exento' | 'fin';

export interface Abonado {
  id: number;
  tipo: TipoAbonado;
  nombre: string;
  telefono: string;
  notas: string;
  cuotaMensual: number;
  vigenteHasta: string | null;
  motivo: string;
  /** Sin cargo: último día (inclusive). null = siempre */
  exentoHasta: string | null;
  /** Sin cargo: usuario que lo autorizó */
  autorizadoPor: string | null;
  activo: boolean;
  patentes: string[];
  estado: EstadoAbono;
  /** Patente que tiene adentro ahora (null si no está en la playa) */
  adentro: string | null;
}

export interface EstadiaAbonado {
  id: number;
  abonadoId: number;
  tipo: TipoAbonado;
  nombre: string;
  motivo: string;
  patente: string;
  entradaEn: number;
  origen: Origen;
  conCuotaVencida: boolean;
}

/** Patente desconocida que leyó la cámara y espera que la cabina elija ticket o sin cargo. */
export interface LecturaPendiente {
  id: number;
  patente: string;
  leidaEn: number;
  fotoUrl: string | null;
  aviso: string | null;
}

/** Alcance de un "sin cargo": solo esta estadía, hasta una fecha o permanente. */
export type AlcanceSinCargo = 'hoy' | 'hasta' | 'siempre';

export interface DatosSinCargo {
  nombre: string;
  motivo: string;
  alcance: AlcanceSinCargo;
  /** 'YYYY-MM-DD', solo con alcance 'hasta' */
  hasta?: string | null;
}

export type TipoMovPlaya = 'ticket' | 'abonado' | 'sin_cargo' | 'anulado' | 'revisar' | 'por_confirmar' | 'descartada' | 'sin_confirmar';

/** Ticket que el operador sacó de la playa y espera la decisión del dueño. */
export interface ParaRevisar {
  ticketId: number;
  patente: string;
  ingresoEn: number;
  motivo: MotivoRevisar;
  nota: string | null;
  por: string;
  en: number;
  /** Lo que debía al momento de marcarlo */
  debia: number;
}

/** Una fila del histórico de movimientos de la playa: todo vehículo que entró, sea cual sea su tipo. */
export interface MovPlaya {
  /** Identificación única: T-301 (ticket), E-12 (estadía sin ticket), L-5 (lectura de cámara sin resolver) */
  clave: string;
  tipo: TipoMovPlaya;
  patente: string;
  /** Abonado o persona sin cargo, con el motivo */
  quien: string | null;
  entradaEn: number;
  salidaEn: number | null;
  minutos: number | null;
  monto: number | null;
  medio: Medio | null;
  origenEntrada: Origen;
  origenSalida: Origen | null;
  /** Usuario que registró el ingreso o eligió el tipo (null = cámara, automático) */
  registro: string | null;
  cobradoPor: string | null;
  /** Sin cargo: usuario que autorizó que no pague (aunque esta entrada la haya registrado la cámara) */
  autorizo: string | null;
  nota: string | null;
  fotoEntrada: string | null;
  fotoSalida: string | null;
  adentro: boolean;
}

export interface Tarifa {
  id: number;
  codigo: string;
  precioHora: number;
}

export interface Ticket {
  id: number;
  patente: string;
  tarifaId: number;
  tarifa: string;
  precioHora: number;
  ingresoEn: number;
  origen: Origen;
  estado: Estado;
  pagadoEn: number | null;
  salidaLimiteEn: number | null;
  salidaEn: number | null;
  minutos: number | null;
  horas: number | null;
  monto: number | null;
  medio: Medio | null;
  fotoUrl: string | null;
  /** Lo que leyó la cámara cuando no pudo leer bien la patente ("AB12?CD", o vacío) */
  patenteLeida: string | null;
  /** Patente no legible o ticket sin patente: hay que revisarla (con la foto) y corregirla */
  patenteARevisar: boolean;
}

/** Salida con una patente parecida a la de un auto de la playa, esperando que la cabina la confirme. */
export interface Sugerencia {
  eventoId: number;
  leida: string;
  recibidoEn: number;
  fotoUrl: string | null;
  ticketId: number;
  patente: string;
  estado: Estado;
}

export interface Movimiento {
  id: number;
  tipo: 'cobro' | 'ingreso' | 'retiro' | 'gasto';
  concepto: string;
  monto: number;
  medio: Medio;
  ticketId: number | null;
  abonadoId: number | null;
  por: string;
  creadoEn: number;
}

/** Una visita de la patente (o del abonado) en la ficha que se abre desde la caja. */
export interface VisitaFicha {
  /** T-301 (ticket) o E-12 (estadía de abonado o sin cargo) */
  clave: string;
  tipo: 'ticket' | 'anulado' | 'revisar' | 'abonado' | 'sin_cargo';
  patente: string;
  entradaEn: number;
  salidaEn: number | null;
  monto: number | null;
  adentro: boolean;
}

/** Lo que se ve al tocar un cobro en la caja: el ticket, el abonado (si lo es) y las últimas visitas. */
export interface FichaDominio {
  ticket: (Ticket & { ingresoPor: string | null; cobradoPor: string | null }) | null;
  abonado: Abonado | null;
  cuotas: { id: number; en: number; monto: number; medio: Medio; concepto: string; por: string }[];
  visitas: VisitaFicha[];
}

export interface Caja {
  id: number;
  abiertaPor: string;
  abiertaEn: number;
  saldoInicial: number;
  movimientos: Movimiento[];
  cierre: null | { en: number; por: string; esperado: number; contado: number; diferencia: number };
}

export interface EventoCamara {
  id: number;
  camara: 'entrada' | 'salida';
  patente: string;
  mensaje: string;
  alerta: boolean;
  recibidoEn: number;
  ticketId: number | null;
}

export interface Actividad {
  en: number;
  tipo: 'in' | 'pay' | 'out';
  ticketId: number;
  patente: string;
  texto: string;
  abierto: boolean;
}

/** Foto del estado operativo: lo que necesita cualquier pantalla del panel. */
export interface Panel {
  ahora: number;
  usuario: { nombre: string; rol: Rol };
  demo: boolean;
  config: Config;
  tarifas: Tarifa[];
  enPlaya: Ticket[];
  abonados: Abonado[];
  abonadosEnPlaya: EstadiaAbonado[];
  /** Ingresos leídos por la cámara que esperan que la cabina elija "Ticket" o "Sin cargo" */
  pendientes: LecturaPendiente[];
  /** Tickets marcados "se fue sin pagar" / "lectura errónea" que esperan la decisión del dueño */
  paraRevisar: ParaRevisar[];
  /** Salidas con patente parecida a un auto de la playa, para confirmar */
  sugerencias: Sugerencia[];
  caja: Caja | null;
  ultimoCierre: Caja | null;
  hoy: { recaudado: number; cobros: number; ingresos: number; promedioMin: number };
  actividad: Actividad[];
  ultimosIngresos: Ticket[];
  eventos: EventoCamara[];
  proximoTicket: number;
}

export interface Historial {
  desde: string;
  hasta: string;
  tickets: Ticket[];
  cajas: Caja[];
  total: number;
  porMedio: Partial<Record<Medio, number>>;
  /** Cuotas de abonados cobradas en el período (aparte de los tickets) */
  abonos: number;
  cantAbonos: number;
  gastos: number;
  cantGastos: number;
  promedioMin: number;
  /** Todo lo que entró o salió en el período: tickets, abonados, sin cargo, anulados y lecturas sin resolver */
  movimientos: MovPlaya[];
}
