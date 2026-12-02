/**
 * Esquema de la base (Turso / libSQL).
 * - Montos en pesos enteros.
 * - Fechas como milisegundos desde 1970 (UTC). Se muestran siempre en hora de Argentina.
 */
import { sql } from 'drizzle-orm';
import { blob, index, integer, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

export const ROLES = ['admin', 'operador'] as const;
/** 'revisar' = el operador lo sacó de la playa (se fue sin pagar / lectura errónea) y espera que el dueño lo confirme */
export const ESTADOS_TICKET = ['en_playa', 'pagado', 'cerrado', 'anulado', 'revisar'] as const;
export const MOTIVOS_REVISAR = ['sin_pagar', 'lectura_erronea'] as const;
export const ORIGENES = ['manual', 'camara'] as const;
export const TIPOS_MOV = ['cobro', 'ingreso', 'retiro', 'gasto'] as const;
export const MEDIOS_PAGO = ['efectivo', 'tarjeta', 'transferencia'] as const;
export const CAMARAS = ['entrada', 'salida'] as const;
/** abonado = paga cuota mensual · exento = no paga nunca (dueño, familia, contratista, cortesía) */
export const TIPOS_ABONADO = ['abonado', 'exento'] as const;
/** Cómo terminó una lectura de la cámara que esperaba confirmación en la cabina */
export const RESOLUCIONES = ['ticket', 'sin_cargo', 'descartada', 'salio'] as const;

export const usuarios = sqliteTable('usuarios', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  usuario: text('usuario').notNull().unique(),
  nombre: text('nombre').notNull(),
  hashPassword: text('hash_password').notNull(),
  rol: text('rol', { enum: ROLES }).notNull(),
  activo: integer('activo', { mode: 'boolean' }).notNull().default(true),
  intentosFallidos: integer('intentos_fallidos').notNull().default(0),
  bloqueadoHasta: integer('bloqueado_hasta'),
  creadoEn: integer('creado_en').notNull(),
});

/** El id es el SHA-256 del token de la cookie: si se filtra la base, las sesiones no se pueden usar. */
export const sesiones = sqliteTable(
  'sesiones',
  {
    id: text('id').primaryKey(),
    usuarioId: integer('usuario_id').notNull().references(() => usuarios.id, { onDelete: 'cascade' }),
    expiraEn: integer('expira_en').notNull(),
    creadoEn: integer('creado_en').notNull(),
    userAgent: text('user_agent'),
  },
  (t) => [index('ix_sesiones_usuario').on(t.usuarioId)],
);

export const tarifas = sqliteTable('tarifas', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  codigo: text('codigo').notNull().unique(),
  precioHora: integer('precio_hora').notNull(),
  activa: integer('activa', { mode: 'boolean' }).notNull().default(true),
  orden: integer('orden').notNull().default(0),
});

/** Fila única (id = 1). */
export const configuracion = sqliteTable('configuracion', {
  id: integer('id').primaryKey(),
  capacidad: integer('capacidad').notNull().default(28),
  primerCorteMin: integer('primer_corte_min').notNull().default(60),
  fraccionMin: integer('fraccion_min').notNull().default(30),
  toleranciaMin: integer('tolerancia_min').notNull().default(9),
  estadiaHoras: integer('estadia_horas').notNull().default(5),
  ventanaSalidaMin: integer('ventana_salida_min').notNull().default(4),
  negocio: text('negocio').notNull().default('Estacionamiento'),
  direccion: text('direccion').notNull().default(''),
  telefono: text('telefono').notNull().default(''),
  pie: text('pie').notNull().default('Muchas gracias por elegirnos'),
  imprimirFoto: integer('imprimir_foto', { mode: 'boolean' }).notNull().default(true),
  // Abonados: días que se le sigue reconociendo la cuota después del vencimiento
  abonoGraciaDias: integer('abono_gracia_dias').notNull().default(5),
  // Abonado vencido (pasada la gracia): true = entra con ticket común · false = entra como abonado y se avisa
  abonoVencidoCobra: integer('abono_vencido_cobra', { mode: 'boolean' }).notNull().default(false),
  // Patente desconocida en la cámara de entrada: true = la cabina elige (ticket o sin cargo) · false = ticket automático
  camaraConfirma: integer('camara_confirma', { mode: 'boolean' }).notNull().default(true),
});

export const cajas = sqliteTable(
  'cajas',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    abiertaPorId: integer('abierta_por_id').notNull().references(() => usuarios.id),
    abiertaEn: integer('abierta_en').notNull(),
    saldoInicial: integer('saldo_inicial').notNull(),
    cerradaPorId: integer('cerrada_por_id').references(() => usuarios.id),
    cerradaEn: integer('cerrada_en'),
    efectivoEsperado: integer('efectivo_esperado'),
    efectivoContado: integer('efectivo_contado'),
    diferencia: integer('diferencia'),
  },
  (t) => [
    // Solo puede haber una caja abierta a la vez
    uniqueIndex('ux_caja_abierta').on(sql`(${t.cerradaEn} IS NULL)`).where(sql`${t.cerradaEn} IS NULL`),
    index('ix_cajas_cerrada').on(t.cerradaEn),
  ],
);

export const tickets = sqliteTable(
  'tickets',
  {
    id: integer('id').primaryKey({ autoIncrement: true }), // = N° de ticket
    patente: text('patente').notNull(),
    tarifaId: integer('tarifa_id').notNull().references(() => tarifas.id),
    ingresoEn: integer('ingreso_en').notNull(),
    ingresoOrigen: text('ingreso_origen', { enum: ORIGENES }).notNull(),
    ingresoUsuarioId: integer('ingreso_usuario_id').references(() => usuarios.id),
    estado: text('estado', { enum: ESTADOS_TICKET }).notNull(),
    pagadoEn: integer('pagado_en'),
    salidaLimiteEn: integer('salida_limite_en'),
    salidaEn: integer('salida_en'),
    salidaOrigen: text('salida_origen', { enum: ORIGENES }),
    minutos: integer('minutos'),
    horasCobradas: real('horas_cobradas'),
    precioHora: integer('precio_hora'),
    monto: integer('monto'),
    cajaId: integer('caja_id').references(() => cajas.id),
    medioPago: text('medio_pago', { enum: MEDIOS_PAGO }),
    cobradoPorId: integer('cobrado_por_id').references(() => usuarios.id),
    fotoIngresoUrl: text('foto_ingreso_url'),
    fotoSalidaUrl: text('foto_salida_url'),
    anuladoMotivo: text('anulado_motivo'),
    anuladoPorId: integer('anulado_por_id').references(() => usuarios.id),
    // Marcado por el operador para que lo revise el dueño (queda guardado aunque después se anule o se reabra)
    revisarMotivo: text('revisar_motivo', { enum: MOTIVOS_REVISAR }),
    revisarNota: text('revisar_nota'),
    revisarPorId: integer('revisar_por_id').references(() => usuarios.id),
    revisarEn: integer('revisar_en'),
    // Patente no legible / auto sin patente: el ticket sale igual con N° propio ("SP" + N°) y queda para corregir
    patenteLeida: text('patente_leida'),
    patenteARevisar: integer('patente_a_revisar', { mode: 'boolean' }).notNull().default(false),
  },
  (t) => [
    index('ix_tickets_estado').on(t.estado),
    index('ix_tickets_patente').on(t.patente),
    index('ix_tickets_pagado').on(t.pagadoEn),
    index('ix_tickets_ingreso').on(t.ingresoEn),
    // Historial y panel filtran por ingreso O pagado O salida O marcado: cada columna necesita su índice
    index('ix_tickets_salida').on(t.salidaEn),
    index('ix_tickets_revisar_en').on(t.revisarEn).where(sql`${t.revisarEn} IS NOT NULL`),
    // Patentes a corregir: casi siempre 0 o 1 ticket, el índice parcial lo lee sin recorrer la tabla
    index('ix_tickets_patente_a_revisar').on(t.ingresoEn).where(sql`${t.patenteARevisar} = 1`),
    // Una patente no puede estar dos veces en la playa (evita duplicados entre cámara y carga manual)
    uniqueIndex('ux_ticket_activo').on(t.patente).where(sql`${t.estado} IN ('en_playa', 'pagado')`),
  ],
);

export const movimientosCaja = sqliteTable(
  'movimientos_caja',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    cajaId: integer('caja_id').notNull().references(() => cajas.id),
    tipo: text('tipo', { enum: TIPOS_MOV }).notNull(),
    concepto: text('concepto').notNull(),
    monto: integer('monto').notNull(),
    medio: text('medio', { enum: MEDIOS_PAGO }).notNull(),
    ticketId: integer('ticket_id').references(() => tickets.id),
    abonadoId: integer('abonado_id').references(() => abonados.id), // cobro de cuota mensual
    usuarioId: integer('usuario_id').references(() => usuarios.id),
    creadoEn: integer('creado_en').notNull(),
  },
  (t) => [
    index('ix_mov_caja').on(t.cajaId),
    index('ix_mov_creado').on(t.creadoEn),
    // Ficha del abonado: sus últimas cuotas
    index('ix_mov_abonado').on(t.abonadoId, t.creadoEn).where(sql`${t.abonadoId} IS NOT NULL`),
  ],
);

/* ---------- Abonados mensuales y vehículos sin cargo ---------- */

export const abonados = sqliteTable('abonados', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  tipo: text('tipo', { enum: TIPOS_ABONADO }).notNull().default('abonado'),
  nombre: text('nombre').notNull(),
  telefono: text('telefono').notNull().default(''),
  notas: text('notas').notNull().default(''),
  cuotaMensual: integer('cuota_mensual').notNull(),
  // Último día cubierto por la cuota, 'YYYY-MM-DD' en hora de Argentina (inclusive). null = nunca pagó
  vigenteHasta: text('vigente_hasta'),
  // Solo sin cargo: por qué no paga (Dueño, Familia, Contratista, Cortesía…)
  motivo: text('motivo').notNull().default(''),
  // Solo sin cargo: último día sin cargo (inclusive). null = siempre
  exentoHasta: text('exento_hasta'),
  // Solo sin cargo: usuario que lo autorizó (queda en cada entrada del histórico, aunque después entre solo por cámara)
  autorizadoPorId: integer('autorizado_por_id').references(() => usuarios.id),
  activo: integer('activo', { mode: 'boolean' }).notNull().default(true),
  creadoEn: integer('creado_en').notNull(),
});

/** Un abonado puede tener más de un auto. Una patente pertenece a un solo abonado. */
export const abonadoPatentes = sqliteTable(
  'abonado_patentes',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    abonadoId: integer('abonado_id').notNull().references(() => abonados.id, { onDelete: 'cascade' }),
    patente: text('patente').notNull(),
  },
  (t) => [uniqueIndex('ux_abonado_patente').on(t.patente), index('ix_abonado_patentes_abonado').on(t.abonadoId)],
);

/** Entradas y salidas de abonados y vehículos sin cargo: quedan registradas pero no generan ticket ni cobro. */
export const estadiasAbonado = sqliteTable(
  'estadias_abonado',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    abonadoId: integer('abonado_id').notNull().references(() => abonados.id),
    // Cómo entró (se guarda aparte por si después cambian el tipo del registro)
    tipo: text('tipo', { enum: TIPOS_ABONADO }).notNull().default('abonado'),
    // Si se pasó a sin cargo un ticket ya emitido, el N° del ticket anulado
    ticketAnuladoId: integer('ticket_anulado_id').references(() => tickets.id),
    patente: text('patente').notNull(),
    entradaEn: integer('entrada_en').notNull(),
    entradaOrigen: text('entrada_origen', { enum: ORIGENES }).notNull(),
    entradaUsuarioId: integer('entrada_usuario_id').references(() => usuarios.id),
    salidaEn: integer('salida_en'),
    salidaOrigen: text('salida_origen', { enum: ORIGENES }),
    fotoEntradaUrl: text('foto_entrada_url'),
    fotoSalidaUrl: text('foto_salida_url'),
    // Entró con la cuota vencida (queda para el control)
    conCuotaVencida: integer('con_cuota_vencida', { mode: 'boolean' }).notNull().default(false),
  },
  (t) => [
    index('ix_estadias_entrada').on(t.entradaEn),
    index('ix_estadias_salida').on(t.salidaEn),
    // Ficha de la patente y del abonado: sus últimas entradas
    index('ix_estadias_patente').on(t.patente, t.entradaEn),
    index('ix_estadias_abonado').on(t.abonadoId, t.entradaEn),
    // Una patente no puede estar dos veces adentro
    uniqueIndex('ux_estadia_abierta').on(t.patente).where(sql`${t.salidaEn} IS NULL`),
  ],
);

/**
 * Patente desconocida leída por la cámara de entrada, esperando que la cabina elija
 * "Ticket" o "Sin cargo". La hora de ingreso es la de la lectura, no la del clic.
 */
export const lecturasPendientes = sqliteTable(
  'lecturas_pendientes',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    patente: text('patente').notNull(),
    leidaEn: integer('leida_en').notNull(),
    fotoUrl: text('foto_url'),
    // Dato para la cabina (p. ej. "Abonado X · cuota vencida")
    aviso: text('aviso'),
    resueltaEn: integer('resuelta_en'),
    resolucion: text('resolucion', { enum: RESOLUCIONES }),
    ticketId: integer('ticket_id').references(() => tickets.id),
    estadiaId: integer('estadia_id').references(() => estadiasAbonado.id),
    usuarioId: integer('usuario_id').references(() => usuarios.id),
    nota: text('nota'),
  },
  (t) => [
    index('ix_lecturas_leida').on(t.leidaEn),
    index('ix_lecturas_resuelta').on(t.resueltaEn),
    // Una patente no puede estar dos veces esperando
    uniqueIndex('ux_lectura_pendiente').on(t.patente).where(sql`${t.resueltaEn} IS NULL`),
  ],
);

export const eventosCamara = sqliteTable(
  'eventos_camara',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    camara: text('camara', { enum: CAMARAS }).notNull(),
    patente: text('patente').notNull(),
    confianza: real('confianza'),
    fotoUrl: text('foto_url'),
    recibidoEn: integer('recibido_en').notNull(),
    ticketId: integer('ticket_id').references(() => tickets.id),
    mensaje: text('mensaje').notNull(),
    alerta: integer('alerta', { mode: 'boolean' }).notNull().default(false),
    simulado: integer('simulado', { mode: 'boolean' }).notNull().default(false),
    // Id que manda el puente de la cabina: si reintenta el envío, no se duplica
    externoId: text('externo_id').unique(),
    // Salida con una patente parecida a la de un auto de la playa: se sugiere ese ticket para confirmarlo
    sugeridoTicketId: integer('sugerido_ticket_id').references(() => tickets.id),
    sugerenciaResultado: text('sugerencia_resultado', { enum: ['confirmada', 'descartada'] }),
    sugerenciaPorId: integer('sugerencia_por_id').references(() => usuarios.id),
  },
  (t) => [
    index('ix_eventos_recibido').on(t.recibidoEn),
    // Sugerencias de salida esperando que la cabina las confirme
    index('ix_eventos_sugerencia_pendiente').on(t.recibidoEn).where(sql`${t.sugeridoTicketId} IS NOT NULL AND ${t.sugerenciaResultado} IS NULL`),
  ],
);

/** Fotos de las lecturas que hay que revisar (patente no legible, salida dudosa). Se borran a los 30 días. */
export const fotosLectura = sqliteTable(
  'fotos_lectura',
  {
    externoId: text('externo_id').primaryKey(),
    datos: blob('datos', { mode: 'buffer' }).notNull(),
    creadoEn: integer('creado_en').notNull(),
  },
  (t) => [index('ix_fotos_creado').on(t.creadoEn)],
);

export const auditoria = sqliteTable(
  'auditoria',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    usuarioId: integer('usuario_id').references(() => usuarios.id),
    accion: text('accion').notNull(),
    detalle: text('detalle'),
    creadoEn: integer('creado_en').notNull(),
  },
  (t) => [index('ix_auditoria_creado').on(t.creadoEn)],
);
