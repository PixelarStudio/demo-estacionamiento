/**
 * Acciones del panel (llamadas desde las islas de React).
 * Cada una valida la sesión y los datos de entrada; la lógica vive en lib/server/servicio.ts.
 */
import { ActionError, defineAction, type ActionAPIContext } from 'astro:actions';
import { DEMO_MODE } from 'astro:env/server';
import { z } from 'astro/zod';
import { db } from '../lib/server/db';
import * as svc from '../lib/server/servicio';
import { sembrarDemo } from '../db/semilla';
import { patenteAlAzar } from '../lib/patente';
import { sumarDias } from '../lib/abonos';
import { isoDia } from '../lib/formato';

const MEDIO = z.enum(['efectivo', 'tarjeta', 'transferencia']);

/** Datos de un "sin cargo": quién es, por qué y hasta cuándo. */
const SIN_CARGO = z.object({
  nombre: z.string().trim().max(80),
  motivo: z.string().trim().min(2).max(60),
  alcance: z.enum(['hoy', 'hasta', 'siempre']),
  hasta: z.iso.date().nullable().optional(),
});

/** Un operador puede dejar sin cargo hasta 30 días; más tiempo o "siempre" lo decide solo un administrador (el dueño). */
const MAX_DIAS_SIN_CARGO_OPERADOR = 30;
function exigirPermisoSinCargo(rol: 'admin' | 'operador', datos: z.infer<typeof SIN_CARGO>) {
  if (datos.alcance === 'hasta' && !datos.hasta) throw new ActionError({ code: 'BAD_REQUEST', message: 'Elegí hasta qué fecha no paga.' });
  if (rol === 'admin') return;
  if (datos.alcance === 'siempre')
    throw new ActionError({ code: 'FORBIDDEN', message: 'Solo un administrador puede dejar una patente sin cargo para siempre. Elegí "Solo esta vez" o "Hasta una fecha".' });
  if (datos.alcance === 'hasta' && datos.hasta! > sumarDias(isoDia(Date.now()), MAX_DIAS_SIN_CARGO_OPERADOR))
    throw new ActionError({ code: 'FORBIDDEN', message: `Un operador puede dejar sin cargo hasta ${MAX_DIAS_SIN_CARGO_OPERADOR} días. Para más tiempo, pedíselo al administrador.` });
}

function exigirUsuario(ctx: ActionAPIContext, soloAdmin = false) {
  const u = ctx.locals.usuario;
  if (!u) throw new ActionError({ code: 'UNAUTHORIZED', message: 'La sesión venció. Volvé a ingresar.' });
  if (soloAdmin && u.rol !== 'admin') throw new ActionError({ code: 'FORBIDDEN', message: 'Solo un administrador puede hacer esto.' });
  return u;
}

/** Traduce los errores del negocio a errores de acción con mensaje claro. */
async function ejecutar<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof svc.ErrorNegocio) throw new ActionError({ code: e.codigo, message: e.message });
    if (e instanceof ActionError) throw e;
    console.error(e);
    throw new ActionError({ code: 'INTERNAL_SERVER_ERROR', message: 'No se pudo completar la operación. Probá de nuevo.' });
  }
}

const panel = (ctx: ActionAPIContext) => {
  const u = exigirUsuario(ctx);
  return svc.obtenerPanel(db(), { nombre: u.nombre, rol: u.rol }, DEMO_MODE);
};

export const server = {
  panel: defineAction({ handler: (_i, ctx) => ejecutar(() => panel(ctx)) }),

  ingresar: defineAction({
    input: z.object({ patente: z.string().min(1).max(12), tarifaId: z.number().int().positive().optional() }),
    handler: (input, ctx) =>
      ejecutar(async () => {
        const u = exigirUsuario(ctx);
        const r = await svc.ingresar(db(), { ...input, origen: 'manual', usuarioId: u.id });
        return { ...r, panel: await panel(ctx) };
      }),
  }),

  /** Ingreso manual sin cargo: el operador tipea la patente de alguien que no paga. */
  ingresarSinCargo: defineAction({
    input: z.object({ patente: z.string().min(1).max(12), datos: SIN_CARGO }),
    handler: (input, ctx) =>
      ejecutar(async () => {
        const u = exigirUsuario(ctx);
        exigirPermisoSinCargo(u.rol, input.datos);
        const estadia = await svc.ingresarSinCargo(db(), { patente: input.patente, datos: input.datos, usuarioId: u.id });
        return { estadia, panel: await panel(ctx) };
      }),
  }),

  /** La cabina elige qué hacer con un ingreso que leyó la cámara: ticket, sin cargo o descartar la lectura. */
  resolverIngreso: defineAction({
    input: z.object({
      id: z.number().int().positive(),
      decision: z.enum(['ticket', 'sin_cargo', 'descartar']),
      tarifaId: z.number().int().positive().optional(),
      sinCargo: SIN_CARGO.optional(),
      nota: z.string().trim().max(200).optional(),
    }),
    handler: (input, ctx) =>
      ejecutar(async () => {
        const u = exigirUsuario(ctx);
        if (input.decision === 'sin_cargo') {
          if (!input.sinCargo) throw new ActionError({ code: 'BAD_REQUEST', message: 'Faltan los datos del sin cargo.' });
          exigirPermisoSinCargo(u.rol, input.sinCargo);
        }
        const r = await svc.resolverIngreso(db(), { ...input, usuarioId: u.id });
        return { ...r, panel: await panel(ctx) };
      }),
  }),

  /**
   * "No paga": pasar a sin cargo un ticket todavía sin cobrar. Sin barrera el ticket queda en la cabina,
   * así que lo puede hacer el operador en cualquier momento antes del cobro. Queda registrado con su usuario.
   */
  ticketASinCargo: defineAction({
    input: z.object({ ticketId: z.number().int().positive(), datos: SIN_CARGO }),
    handler: (input, ctx) =>
      ejecutar(async () => {
        const u = exigirUsuario(ctx);
        exigirPermisoSinCargo(u.rol, input.datos);
        const estadia = await svc.ticketASinCargo(db(), { ...input, usuarioId: u.id });
        return { estadia, panel: await panel(ctx) };
      }),
  }),

  cobrar: defineAction({
    input: z.object({ ticketId: z.number().int().positive(), medio: MEDIO, saleYa: z.boolean() }),
    handler: (input, ctx) =>
      ejecutar(async () => {
        const u = exigirUsuario(ctx);
        const ticket = await svc.cobrar(db(), { ...input, usuarioId: u.id });
        return { ticket, panel: await panel(ctx) };
      }),
  }),

  confirmarSalida: defineAction({
    input: z.object({ ticketId: z.number().int().positive() }),
    handler: (input, ctx) =>
      ejecutar(async () => {
        exigirUsuario(ctx);
        const ticket = await svc.confirmarSalida(db(), { ticketId: input.ticketId, origen: 'manual' });
        return { ticket, panel: await panel(ctx) };
      }),
  }),

  anular: defineAction({
    input: z.object({ ticketId: z.number().int().positive(), motivo: z.string().trim().min(3).max(200) }),
    handler: (input, ctx) =>
      ejecutar(async () => {
        const u = exigirUsuario(ctx, true);
        await svc.anular(db(), { ...input, usuarioId: u.id });
        return { panel: await panel(ctx) };
      }),
  }),

  /** Auto sin patente (o que no se puede leer): ticket con N° propio, para corregir la patente después. */
  ingresarSinPatente: defineAction({
    input: z.object({ tarifaId: z.number().int().positive().optional() }),
    handler: (input, ctx) =>
      ejecutar(async () => {
        const u = exigirUsuario(ctx);
        const ticket = await svc.ingresarSinPatente(db(), { origen: 'manual', usuarioId: u.id, tarifaId: input.tarifaId });
        return { ticket, panel: await panel(ctx) };
      }),
  }),

  /** Cualquier usuario: corrige la patente de un ticket abierto (queda registrado quién y qué cambió). */
  corregirPatente: defineAction({
    input: z.object({ ticketId: z.number().int().positive(), patente: z.string().trim().min(1).max(12) }),
    handler: (input, ctx) =>
      ejecutar(async () => {
        const u = exigirUsuario(ctx);
        const r = await svc.corregirPatente(db(), { ...input, usuarioId: u.id });
        return { ...r, panel: await panel(ctx) };
      }),
  }),

  /** Cualquier usuario: confirma o descarta la sugerencia de una salida con patente parecida. */
  resolverSugerencia: defineAction({
    input: z.object({ eventoId: z.number().int().positive(), decision: z.enum(['confirmar', 'descartar']) }),
    handler: (input, ctx) =>
      ejecutar(async () => {
        const u = exigirUsuario(ctx);
        const mensaje = await svc.resolverSugerencia(db(), { ...input, usuarioId: u.id });
        return { mensaje, panel: await panel(ctx) };
      }),
  }),

  /** Cualquier usuario: saca de la playa un ticket que no se va a cobrar y lo deja para que lo revise el dueño. */
  marcarRevisar: defineAction({
    input: z.object({ ticketId: z.number().int().positive(), motivo: z.enum(['sin_pagar', 'lectura_erronea']), nota: z.string().trim().max(200).optional() }),
    handler: (input, ctx) =>
      ejecutar(async () => {
        const u = exigirUsuario(ctx);
        await svc.marcarRevisar(db(), { ...input, usuarioId: u.id });
        return { panel: await panel(ctx) };
      }),
  }),

  /** Solo el dueño: confirma (se anula) o devuelve a la playa un ticket marcado para revisar. */
  resolverRevision: defineAction({
    input: z.object({ ticketId: z.number().int().positive(), decision: z.enum(['confirmar', 'reabrir']) }),
    handler: (input, ctx) =>
      ejecutar(async () => {
        const u = exigirUsuario(ctx, true);
        await svc.resolverRevision(db(), { ...input, usuarioId: u.id });
        return { panel: await panel(ctx) };
      }),
  }),

  abrirCaja: defineAction({
    input: z.object({ saldoInicial: z.number().int().min(0).max(100_000_000) }),
    handler: (input, ctx) =>
      ejecutar(async () => {
        const u = exigirUsuario(ctx);
        await svc.abrirCaja(db(), { saldoInicial: input.saldoInicial, usuarioId: u.id });
        return { panel: await panel(ctx) };
      }),
  }),

  movimiento: defineAction({
    input: z.object({
      tipo: z.enum(['ingreso', 'retiro', 'gasto']),
      concepto: z.string().trim().min(2).max(120),
      monto: z.number().int().positive().max(100_000_000),
      medio: MEDIO,
    }),
    handler: (input, ctx) =>
      ejecutar(async () => {
        const u = exigirUsuario(ctx);
        await svc.registrarMovimiento(db(), { ...input, usuarioId: u.id });
        return { panel: await panel(ctx) };
      }),
  }),

  cerrarCaja: defineAction({
    input: z.object({ contado: z.number().int().min(0).max(100_000_000) }),
    handler: (input, ctx) =>
      ejecutar(async () => {
        const u = exigirUsuario(ctx);
        const caja = await svc.cerrarCaja(db(), { contado: input.contado, usuarioId: u.id });
        return { caja, panel: await panel(ctx) };
      }),
  }),

  /** Cualquier usuario: la ficha del auto o del abonado de un cobro de la caja. */
  fichaDominio: defineAction({
    input: z
      .object({ ticketId: z.number().int().positive().optional(), abonadoId: z.number().int().positive().optional() })
      .refine((v) => (v.ticketId == null) !== (v.abonadoId == null), 'Falta el ticket o el abonado.'),
    handler: (input, ctx) =>
      ejecutar(async () => {
        exigirUsuario(ctx);
        const d = db();
        return svc.fichaDominio(d, input, await svc.obtenerConfig(d));
      }),
  }),

  historial: defineAction({
    input: z.object({ desde: z.iso.date(), hasta: z.iso.date() }),
    handler: (input, ctx) =>
      ejecutar(async () => {
        exigirUsuario(ctx, true);
        return svc.historial(db(), input.desde, input.hasta);
      }),
  }),

  guardarAjustes: defineAction({
    input: z.object({
      config: z.object({
        capacidad: z.number().int().min(1).max(2000),
        primerCorteMin: z.number().int().min(1).max(1440),
        fraccionMin: z.number().int().min(1).max(1440),
        toleranciaMin: z.number().int().min(0).max(120),
        estadiaHoras: z.number().int().min(0).max(24),
        ventanaSalidaMin: z.number().int().min(1).max(60),
        negocio: z.string().trim().min(1).max(80),
        direccion: z.string().trim().max(120),
        telefono: z.string().trim().max(60),
        pie: z.string().trim().max(300),
        imprimirFoto: z.boolean(),
        abonoGraciaDias: z.number().int().min(0).max(31),
        abonoVencidoCobra: z.boolean(),
        camaraConfirma: z.boolean(),
      }),
      precios: z.array(z.object({ id: z.number().int().positive(), precioHora: z.number().int().min(0).max(10_000_000) })).max(20),
    }),
    handler: (input, ctx) =>
      ejecutar(async () => {
        const u = exigirUsuario(ctx, true);
        await svc.guardarAjustes(db(), { ...input, usuarioId: u.id });
        return { panel: await panel(ctx) };
      }),
  }),

  /* ---------- Abonados ---------- */

  guardarAbonado: defineAction({
    input: z.object({
      id: z.number().int().positive().optional(),
      tipo: z.enum(['abonado', 'exento']).default('abonado'),
      nombre: z.string().trim().min(2).max(80),
      telefono: z.string().trim().max(40),
      notas: z.string().trim().max(300),
      cuotaMensual: z.number().int().min(0).max(100_000_000),
      vigenteHasta: z.iso.date().nullable(),
      motivo: z.string().trim().max(60).optional(),
      exentoHasta: z.iso.date().nullable().optional(),
      patentes: z.array(z.string().max(12)).min(1).max(5),
    }),
    handler: (input, ctx) =>
      ejecutar(async () => {
        const u = exigirUsuario(ctx, true);
        const id = await svc.guardarAbonado(db(), { ...input, usuarioId: u.id });
        return { id, panel: await panel(ctx) };
      }),
  }),

  activarAbonado: defineAction({
    input: z.object({ id: z.number().int().positive(), activo: z.boolean() }),
    handler: (input, ctx) =>
      ejecutar(async () => {
        const u = exigirUsuario(ctx, true);
        await svc.cambiarActivoAbonado(db(), { ...input, usuarioId: u.id });
        return { panel: await panel(ctx) };
      }),
  }),

  /** Cobrar la cuota lo puede hacer cualquier usuario con la caja abierta (se cobra en la cabina). */
  cobrarAbono: defineAction({
    input: z.object({ abonadoId: z.number().int().positive(), meses: z.number().int().min(1).max(12), medio: MEDIO }),
    handler: (input, ctx) =>
      ejecutar(async () => {
        const u = exigirUsuario(ctx);
        const pago = await svc.cobrarAbono(db(), { ...input, usuarioId: u.id });
        return { pago, panel: await panel(ctx) };
      }),
  }),

  salidaAbonado: defineAction({
    input: z.object({ estadiaId: z.number().int().positive() }),
    handler: (input, ctx) =>
      ejecutar(async () => {
        exigirUsuario(ctx);
        await svc.salidaAbonado(db(), { estadiaId: input.estadiaId, origen: 'manual' });
        return { panel: await panel(ctx) };
      }),
  }),

  /** Simulador de cámaras (solo en la demo). En la instalación real las lecturas llegan por /api/camaras/evento. */
  simularCamara: defineAction({
    input: z.object({ camara: z.enum(['entrada', 'salida']), patente: z.string().max(12).optional() }),
    handler: (input, ctx) =>
      ejecutar(async () => {
        exigirUsuario(ctx);
        if (!DEMO_MODE) throw new ActionError({ code: 'FORBIDDEN', message: 'El simulador solo está disponible en la demo.' });
        const evento = await svc.procesarEventoCamara(db(), { camara: input.camara, patente: input.patente || patenteAlAzar(), simulado: true });
        return { evento, panel: await panel(ctx) };
      }),
  }),

  reiniciarDemo: defineAction({
    handler: (_i, ctx) =>
      ejecutar(async () => {
        exigirUsuario(ctx, true);
        if (!DEMO_MODE) throw new ActionError({ code: 'FORBIDDEN', message: 'Solo disponible en la demo.' });
        await sembrarDemo(db());
        return { panel: await panel(ctx) };
      }),
  }),
};
