/**
 * Datos iniciales.
 * - sembrarBase: configuración y tarifas por defecto (si no existen).
 * - sembrarDemo: borra la operación y carga datos de ejemplo GENÉRICOS, relativos a la hora actual.
 */
import { eq, inArray } from 'drizzle-orm';
import type { DB } from './index';
import { abonadoPatentes, abonados, cajas, configuracion, estadiasAbonado, eventosCamara, lecturasPendientes, movimientosCaja, tarifas, tickets, usuarios } from './schema';
import { hashPassword } from '../lib/server/password';
import { sumarDias, sumarMeses } from '../lib/abonos';
import { isoDia } from '../lib/formato';
import { calcularCobro } from '../lib/tarifa';

export const CONFIG_DEMO = {
  capacidad: 28,
  primerCorteMin: 60,
  fraccionMin: 30,
  toleranciaMin: 9,
  estadiaHoras: 5,
  ventanaSalidaMin: 4,
  negocio: 'Demo-Estacionamiento',
  direccion: 'Calle Ejemplo 123 - Ciudad',
  telefono: '011 0000-0000',
  pie: 'Muchas gracias por elegirnos\nLunes a Viernes de 07:30 a 19:30\nSábados de 08:15 a 14:00',
  imprimirFoto: true,
  abonoGraciaDias: 5,
  abonoVencidoCobra: false,
  // Sin barrera: el ticket se crea solo y queda en la cabina hasta que el cliente vuelve a pagar
  camaraConfirma: false,
};

export const USUARIOS_DEMO = [
  { usuario: 'dueno', nombre: 'Dueño', rol: 'admin' as const },
  { usuario: 'socio', nombre: 'Socio', rol: 'admin' as const },
  { usuario: 'playa', nombre: 'Operador playa', rol: 'operador' as const },
];
export const PASSWORD_DEMO = '1234';

export async function sembrarBase(db: DB) {
  const cfg = await db.select({ id: configuracion.id }).from(configuracion).where(eq(configuracion.id, 1)).get();
  // Ticket automático por defecto: la playa no tiene barrera (ver CONFIG_DEMO)
  if (!cfg) await db.insert(configuracion).values({ id: 1, camaraConfirma: false });
  const hay = await db.select({ id: tarifas.id }).from(tarifas).limit(1).get();
  if (!hay)
    await db.insert(tarifas).values([
      { codigo: 'AUTO', precioHora: 3000, orden: 1 },
      { codigo: 'PICK-UP', precioHora: 3000, orden: 2 },
      { codigo: 'BICICLETA', precioHora: 3000, orden: 3 },
    ]);
}

export async function crearUsuario(db: DB, u: { usuario: string; nombre: string; rol: 'admin' | 'operador'; password: string }) {
  const usuario = u.usuario.trim().toLowerCase();
  const hashPasswordValor = await hashPassword(u.password);
  const existe = await db.select({ id: usuarios.id }).from(usuarios).where(eq(usuarios.usuario, usuario)).get();
  if (existe) {
    await db.update(usuarios).set({ nombre: u.nombre, rol: u.rol, hashPassword: hashPasswordValor, activo: true }).where(eq(usuarios.id, existe.id));
    return existe.id;
  }
  const fila = await db.insert(usuarios).values({ usuario, nombre: u.nombre, rol: u.rol, hashPassword: hashPasswordValor, creadoEn: Date.now() }).returning({ id: usuarios.id }).get();
  return fila.id;
}

export async function sembrarDemo(db: DB, ahora = Date.now()) {
  await sembrarBase(db);

  // Usuarios de prueba (se crean solo si faltan, para no cerrar sesiones abiertas)
  const ids: Record<string, number> = {};
  for (const u of USUARIOS_DEMO) {
    const f = await db.select({ id: usuarios.id }).from(usuarios).where(eq(usuarios.usuario, u.usuario)).get();
    ids[u.usuario] = f?.id ?? (await crearUsuario(db, { ...u, password: PASSWORD_DEMO }));
  }
  const op = ids.playa, socio = ids.socio;

  // Limpia la operación (respetando las claves foráneas)
  await db.delete(eventosCamara);
  await db.delete(lecturasPendientes);
  await db.delete(movimientosCaja);
  await db.delete(estadiasAbonado);
  await db.delete(tickets);
  await db.delete(cajas);
  await db.delete(abonadoPatentes);
  await db.delete(abonados);
  // Los datos del negocio (nombre, dirección, teléfonos, pie del ticket) se conservan si ya se cargaron
  const actual = await db.select().from(configuracion).where(eq(configuracion.id, 1)).get();
  const { negocio, direccion, telefono, pie, ...reglas } = CONFIG_DEMO;
  const propios = actual && actual.negocio !== CONFIG_DEMO.negocio && actual.negocio !== 'Estacionamiento';
  await db.update(configuracion).set(propios ? reglas : CONFIG_DEMO).where(eq(configuracion.id, 1));
  const listaTarifas = await db.select().from(tarifas).all();
  await db.update(tarifas).set({ precioHora: 3000, activa: true }).where(inArray(tarifas.id, listaTarifas.map((t) => t.id)));
  const auto = listaTarifas.find((t) => t.codigo === 'AUTO') ?? listaTarifas[0];
  const pickup = listaTarifas.find((t) => t.codigo === 'PICK-UP') ?? auto;

  const P = 3000;
  const hace = (min: number) => ahora - min * 60_000;
  const medios = ['efectivo', 'tarjeta', 'efectivo', 'transferencia', 'efectivo', 'tarjeta', 'efectivo'] as const;

  // Caja de ayer, cerrada
  const ayer = ahora - 86_400_000;
  const caja1 = await db.insert(cajas).values({ abiertaPorId: op, abiertaEn: ayer - 9 * 3_600_000, saldoInicial: 20000 }).returning({ id: cajas.id }).get();
  const movs1: (typeof movimientosCaja.$inferInsert)[] = [];
  const ayerTks: [string, number, number][] = [['AB123CD', 380, 90], ['AF120KD', 360, 529], ['HJK250', 300, 180], ['AD680ZQ', 240, 9], ['AC384QC', 200, 135], ['AE443UB', 150, 28]];
  for (const [i, [patente, haceMin, est]] of ayerTks.entries()) {
    const ing = ayer - haceMin * 60_000, sal = ing + est * 60_000, r = calcularCobro(ing, sal, P, CONFIG_DEMO);
    const medio = i % 3 === 1 ? 'tarjeta' : 'efectivo';
    const id = 270 + i;
    await db.insert(tickets).values({ id, patente, tarifaId: auto.id, ingresoEn: ing, ingresoOrigen: 'manual', ingresoUsuarioId: op, estado: 'cerrado', pagadoEn: sal, salidaEn: sal, salidaOrigen: 'manual', minutos: r.minutos, horasCobradas: r.horas, precioHora: P, monto: r.monto, medioPago: medio, cajaId: caja1.id, cobradoPorId: op });
    movs1.push({ cajaId: caja1.id, tipo: 'cobro', concepto: `Ticket N° ${id} · ${patente}`, monto: r.monto, medio, ticketId: id, usuarioId: op, creadoEn: sal });
  }
  movs1.push({ cajaId: caja1.id, tipo: 'gasto', concepto: 'Artículos de limpieza', monto: 4500, medio: 'efectivo', usuarioId: op, creadoEn: ayer - 2 * 3_600_000 });
  await db.insert(movimientosCaja).values(movs1);
  const esp1 = movs1.filter((m) => m.medio === 'efectivo').reduce((a, m) => a + (m.tipo === 'cobro' ? m.monto : -m.monto), 20000);
  await db.update(cajas).set({ cerradaEn: ayer, cerradaPorId: socio, efectivoEsperado: esp1, efectivoContado: esp1, diferencia: 0 }).where(eq(cajas.id, caja1.id));

  // Caja de hoy, abierta
  const caja2 = await db.insert(cajas).values({ abiertaPorId: op, abiertaEn: hace(330), saldoInicial: 20000 }).returning({ id: cajas.id }).get();
  const movs2: (typeof movimientosCaja.$inferInsert)[] = [];
  const hoyTks: [string, number, number][] = [['AD524UF', 320, 50], ['AA429EH', 300, 69], ['KJT580', 280, 135], ['AG771PL', 240, 95], ['AB903RT', 200, 40], ['NFX204', 170, 150], ['AE118CD', 110, 62]];
  for (const [i, [patente, haceMin, est]] of hoyTks.entries()) {
    const ing = hace(haceMin), sal = ing + est * 60_000, r = calcularCobro(ing, sal, P, CONFIG_DEMO);
    const id = 280 + i;
    await db.insert(tickets).values({ id, patente, tarifaId: auto.id, ingresoEn: ing, ingresoOrigen: i % 2 ? 'camara' : 'manual', ingresoUsuarioId: i % 2 ? null : op, estado: 'cerrado', pagadoEn: sal, salidaEn: sal, salidaOrigen: i % 2 ? 'camara' : 'manual', minutos: r.minutos, horasCobradas: r.horas, precioHora: P, monto: r.monto, medioPago: medios[i], cajaId: caja2.id, cobradoPorId: op });
    movs2.push({ cajaId: caja2.id, tipo: 'cobro', concepto: `Ticket N° ${id} · ${patente}`, monto: r.monto, medio: medios[i], ticketId: id, usuarioId: op, creadoEn: sal });
  }
  movs2.push({ cajaId: caja2.id, tipo: 'gasto', concepto: 'Bidón de agua', monto: 3500, medio: 'efectivo', usuarioId: op, creadoEn: hace(150) });

  // Vehículos en playa ahora
  const enPlaya: [string, number][] = [['AF512KD', 312], ['AE904LM', 245], ['HJK251', 190], ['AD680ZR', 140], ['AC589CX', 96], ['GPD909', 71], ['AA430EH', 52], ['KJH771', 38], ['AG207RT', 24], ['AE331PB', 11]];
  for (const [i, [patente, min]] of enPlaya.entries()) {
    await db.insert(tickets).values({ id: 290 + i, patente, tarifaId: i === 3 ? pickup.id : auto.id, ingresoEn: hace(min), ingresoOrigen: i % 3 === 0 ? 'camara' : 'manual', ingresoUsuarioId: i % 3 === 0 ? null : op, estado: 'en_playa' });
  }

  // Uno que pagó a pie y está por salir
  const ingN = hace(82), pagN = hace(2), rN = calcularCobro(ingN, pagN, P, CONFIG_DEMO);
  await db.insert(tickets).values({ id: 300, patente: 'NHT618', tarifaId: auto.id, ingresoEn: ingN, ingresoOrigen: 'manual', ingresoUsuarioId: op, estado: 'pagado', pagadoEn: pagN, salidaLimiteEn: pagN + CONFIG_DEMO.ventanaSalidaMin * 60_000, minutos: rN.minutos, horasCobradas: rN.horas, precioHora: P, monto: rN.monto, medioPago: 'efectivo', cajaId: caja2.id, cobradoPorId: op });
  movs2.push({ cajaId: caja2.id, tipo: 'cobro', concepto: 'Ticket N° 300 · NHT618', monto: rN.monto, medio: 'efectivo', ticketId: 300, usuarioId: op, creadoEn: pagN });

  // Abonados mensuales (datos genéricos): al día, en gracia, vencido y uno con dos autos que está adentro
  const hoy = isoDia(ahora);
  const CUOTA = 90000;
  const listaAbonados: { nombre: string; telefono: string; vigenteHasta: string | null; patentes: string[] }[] = [
    { nombre: 'Abonado Ejemplo 1', telefono: '11 0000-0001', vigenteHasta: sumarDias(sumarMeses(hoy, 1), -10), patentes: ['AE210KP'] },
    { nombre: 'Abonado Ejemplo 2', telefono: '11 0000-0002', vigenteHasta: sumarDias(hoy, -2), patentes: ['AB777TR'] },
    { nombre: 'Abonado Ejemplo 3', telefono: '', vigenteHasta: sumarDias(hoy, -20), patentes: ['NKL432'] },
    { nombre: 'Abonado Ejemplo 4', telefono: '11 0000-0004', vigenteHasta: sumarDias(sumarMeses(hoy, 1), -3), patentes: ['AF038LM', 'AD915QS'] },
  ];
  const idsAb: number[] = [];
  for (const a of listaAbonados) {
    const { id } = await db.insert(abonados).values({ nombre: a.nombre, telefono: a.telefono, cuotaMensual: CUOTA, vigenteHasta: a.vigenteHasta, creadoEn: ahora - 40 * 86_400_000 }).returning({ id: abonados.id }).get();
    await db.insert(abonadoPatentes).values(a.patentes.map((patente) => ({ abonadoId: id, patente })));
    idsAb.push(id);
  }
  // El abonado 4 pagó hoy y está adentro con uno de sus autos
  movs2.push({ cajaId: caja2.id, tipo: 'cobro', concepto: `Abono Abonado Ejemplo 4 · 1 mes · hasta ${listaAbonados[3].vigenteHasta!.split('-').reverse().join('/')}`, monto: CUOTA, medio: 'transferencia', abonadoId: idsAb[3], usuarioId: op, creadoEn: hace(200) });
  await db.insert(estadiasAbonado).values([
    { abonadoId: idsAb[3], patente: 'AF038LM', entradaEn: hace(180), entradaOrigen: 'camara' },
    { abonadoId: idsAb[0], patente: 'AE210KP', entradaEn: hace(300), entradaOrigen: 'camara', salidaEn: hace(60), salidaOrigen: 'camara' },
  ]);
  await db.insert(movimientosCaja).values(movs2);

  // Vehículos sin cargo: un proveedor (siempre, está adentro) y un contratista por una semana
  const { id: idProveedor } = await db
    .insert(abonados)
    .values({ tipo: 'exento', nombre: 'Proveedor (reparto)', motivo: 'Proveedor', cuotaMensual: 0, autorizadoPorId: ids.dueno, creadoEn: ahora - 60 * 86_400_000 })
    .returning({ id: abonados.id })
    .get();
  await db.insert(abonadoPatentes).values({ abonadoId: idProveedor, patente: 'AH100PR' });
  const { id: idContratista } = await db
    .insert(abonados)
    .values({ tipo: 'exento', nombre: 'Electricista (obra)', motivo: 'Contratista', cuotaMensual: 0, exentoHasta: sumarDias(hoy, 6), autorizadoPorId: op, creadoEn: ahora - 86_400_000 })
    .returning({ id: abonados.id })
    .get();
  await db.insert(abonadoPatentes).values({ abonadoId: idContratista, patente: 'AG550CT' });
  await db.insert(estadiasAbonado).values([
    { abonadoId: idProveedor, tipo: 'exento', patente: 'AH100PR', entradaEn: hace(95), entradaOrigen: 'camara' },
    { abonadoId: idContratista, tipo: 'exento', patente: 'AG550CT', entradaEn: ayer - 4 * 3_600_000, entradaOrigen: 'camara', entradaUsuarioId: op, salidaEn: ayer - 3_600_000, salidaOrigen: 'camara' },
  ]);

  await db.insert(eventosCamara).values([
    { camara: 'entrada', patente: 'AH100PR', recibidoEn: hace(95), mensaje: 'Sin cargo · Proveedor (reparto) (Proveedor) · sin ticket', simulado: true },
    { camara: 'entrada', patente: 'AF512KD', recibidoEn: hace(312), ticketId: 290, mensaje: 'Ingreso registrado · Ticket N° 290', simulado: true },
    { camara: 'entrada', patente: 'AD680ZR', recibidoEn: hace(140), ticketId: 293, mensaje: 'Ingreso registrado · Ticket N° 293', simulado: true },
    { camara: 'entrada', patente: 'AA430EH', recibidoEn: hace(52), ticketId: 296, mensaje: 'Ingreso registrado · Ticket N° 296', simulado: true },
    { camara: 'entrada', patente: 'AE331PB', recibidoEn: hace(11), ticketId: 299, mensaje: 'Ingreso registrado · Ticket N° 299', simulado: true },
    { camara: 'entrada', patente: 'AF038LM', recibidoEn: hace(180), mensaje: 'Abonado · Abonado Ejemplo 4 · sin ticket', simulado: true },
    { camara: 'salida', patente: 'AE210KP', recibidoEn: hace(60), mensaje: 'Abonado · Abonado Ejemplo 1 · salida registrada', simulado: true },
  ]);
}
