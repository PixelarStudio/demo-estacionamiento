import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { migrate } from 'drizzle-orm/libsql/migrator';
import { crearDb, type DB } from '../../db';
import { crearUsuario, sembrarBase } from '../../db/semilla';
import * as svc from './servicio';
import { pareceLaMisma } from '../patente';
import { hashPassword, verificarPassword } from './password';

let db: DB;
let dir: string;
let admin: number;
const T0 = Date.UTC(2026, 10, 28, 13, 0); // 10:00 en Argentina

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'estac-test-'));
  db = crearDb(`file:${join(dir, 'test.db')}`);
  await migrate(db, { migrationsFolder: 'drizzle' });
  await sembrarBase(db);
  admin = await crearUsuario(db, { usuario: 'admin', nombre: 'Admin', rol: 'admin', password: 'clave-de-prueba' });
});
afterAll(() => {
  db.$client.close();
  try {
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  } catch {
    // En Windows el archivo puede quedar tomado unos instantes; es una carpeta temporal
  }
});

describe('circuito completo', () => {
  it('ingreso → no se duplica → cobro a pie → salida por cámara → cierre de caja', async () => {
    const ticket = (await svc.ingresar(db, { patente: 'ab 123 cd', origen: 'manual', usuarioId: admin, ahora: T0 })).ticket!;
    expect(ticket.patente).toBe('AB123CD');
    expect(ticket.estado).toBe('en_playa');

    await expect(svc.ingresar(db, { patente: 'AB123CD', origen: 'camara', usuarioId: null, ahora: T0 + 1000 })).rejects.toThrow(/ya está en la playa/);
    await expect(svc.cobrar(db, { ticketId: ticket.id, medio: 'efectivo', saleYa: false, usuarioId: admin, ahora: T0 })).rejects.toThrow(/caja está cerrada/);

    await svc.abrirCaja(db, { saldoInicial: 10000, usuarioId: admin, ahora: T0 });
    await expect(svc.abrirCaja(db, { saldoInicial: 0, usuarioId: admin })).rejects.toThrow(/Ya hay una caja abierta/);

    // 2 h 15 min → 1 h + 3 fracciones (la última pasa la tolerancia) = $7500
    const pagado = await svc.cobrar(db, { ticketId: ticket.id, medio: 'efectivo', saleYa: false, usuarioId: admin, ahora: T0 + 135 * 60_000 });
    expect(pagado.monto).toBe(7500);
    expect(pagado.estado).toBe('pagado');
    await expect(svc.cobrar(db, { ticketId: ticket.id, medio: 'efectivo', saleYa: true, usuarioId: admin })).rejects.toThrow(/ya fue cobrado/);

    const ev = await svc.procesarEventoCamara(db, { camara: 'salida', patente: 'AB123CD', externoId: 'ev-1', ahora: T0 + 137 * 60_000 });
    expect(ev.alerta).toBe(false);
    expect((await svc.obtenerTicket(db, ticket.id))?.estado).toBe('cerrado');
    const repetido = await svc.procesarEventoCamara(db, { camara: 'salida', patente: 'AB123CD', externoId: 'ev-1' });
    expect(repetido.duplicado).toBe(true);

    await svc.registrarMovimiento(db, { tipo: 'gasto', concepto: 'Limpieza', monto: 1500, medio: 'efectivo', usuarioId: admin, ahora: T0 + 3_600_000 });
    const caja = await svc.cerrarCaja(db, { contado: 16000, usuarioId: admin, ahora: T0 + 4 * 3_600_000 });
    expect(caja.cierre?.esperado).toBe(10000 + 7500 - 1500);
    expect(caja.cierre?.diferencia).toBe(0);

    const h = await svc.historial(db, '2026-11-28', '2026-11-28');
    expect(h.total).toBe(7500);
    expect(h.cajas).toHaveLength(1);
  });

  it('ticket automático (lo predeterminado, sin barrera): la cámara crea el ticket y la salida avisa si no pagó', async () => {
    expect((await svc.obtenerConfig(db)).camaraConfirma).toBe(false);
    const e1 = await svc.procesarEventoCamara(db, { camara: 'entrada', patente: 'AE904LM', ahora: T0 });
    expect(e1.mensaje).toMatch(/Ingreso registrado/);
    const doble = await svc.procesarEventoCamara(db, { camara: 'entrada', patente: 'AE904LM', ahora: T0 + 30_000 });
    expect(doble.alerta).toBe(false); // lectura repetida, no alarma
    const sinPagar = await svc.procesarEventoCamara(db, { camara: 'salida', patente: 'AE904LM', ahora: T0 + 3_600_000 });
    expect(sinPagar.alerta).toBe(true);
    expect(sinPagar.mensaje).toMatch(/SALIDA SIN PAGO/);
    const invalida = await svc.procesarEventoCamara(db, { camara: 'entrada', patente: '??', ahora: T0 });
    expect(invalida.alerta).toBe(true);
  });
});

describe('ficha desde la caja', () => {
  it('por ticket: el ticket con quién cobró y las visitas de esa patente; por abonado: cuotas y visitas', async () => {
    const config = await svc.obtenerConfig(db);
    // AB123CD es del circuito completo (pagó $7500 con el admin y salió por cámara)
    const ticketId = (await svc.historial(db, '2026-11-28', '2026-11-28')).tickets.find((t) => t.patente === 'AB123CD')!.id;
    const f = await svc.fichaDominio(db, { ticketId }, config);
    expect(f.ticket).toMatchObject({ id: ticketId, patente: 'AB123CD', monto: 7500, estado: 'cerrado', cobradoPor: 'Admin', medio: 'efectivo' });
    expect(f.abonado).toBeNull();
    expect(f.visitas[0]).toMatchObject({ clave: `T-${ticketId}`, tipo: 'ticket', monto: 7500 });
    expect(f.visitas.every((v) => v.patente === 'AB123CD')).toBe(true);
    await expect(svc.fichaDominio(db, { ticketId: 999_999 }, config)).rejects.toThrow(/No se encontró/);

    // Abonado con cuota cobrada y una entrada por cámara
    const T = Date.UTC(2026, 11, 2, 13, 0);
    const id = await svc.guardarAbonado(db, { nombre: 'Abonado Ficha', telefono: '', notas: '', cuotaMensual: 50000, vigenteHasta: '2026-12-31', patentes: ['AD777FF'], usuarioId: admin });
    await svc.procesarEventoCamara(db, { camara: 'entrada', patente: 'AD777FF', ahora: T });
    await svc.abrirCaja(db, { saldoInicial: 0, usuarioId: admin, ahora: T });
    await svc.cobrarAbono(db, { abonadoId: id, meses: 1, medio: 'transferencia', usuarioId: admin, ahora: T + 1000 });
    await svc.cerrarCaja(db, { contado: 0, usuarioId: admin, ahora: T + 2000 });
    const fa = await svc.fichaDominio(db, { abonadoId: id }, config, T + 3000);
    expect(fa.ticket).toBeNull();
    expect(fa.abonado).toMatchObject({ nombre: 'Abonado Ficha', patentes: ['AD777FF'], estado: 'al_dia', adentro: 'AD777FF' });
    expect(fa.cuotas).toHaveLength(1);
    expect(fa.cuotas[0]).toMatchObject({ monto: 50000, medio: 'transferencia', por: 'Admin' });
    expect(fa.visitas).toEqual([expect.objectContaining({ tipo: 'abonado', patente: 'AD777FF', adentro: true, monto: 0 })]);
    await svc.procesarEventoCamara(db, { camara: 'salida', patente: 'AD777FF', ahora: T + 4000 });
  });
});

describe('abonados mensuales', () => {
  const T1 = Date.UTC(2026, 11, 1, 13, 0); // 01/12/2026 10:00 en Argentina

  it('entra y sale sin ticket, ocupa lugar y no se duplica', async () => {
    const id = await svc.guardarAbonado(db, { nombre: 'Abonado A', telefono: '', notas: '', cuotaMensual: 90000, vigenteHasta: '2026-12-20', patentes: ['ab 100 cd', 'XYZ999'], usuarioId: admin });
    const r = await svc.ingresar(db, { patente: 'AB100CD', origen: 'manual', usuarioId: admin, ahora: T1 });
    expect(r.ticket).toBeNull();
    expect(r.abono?.estado).toBe('al_dia');
    expect(r.avisoAbono).toBeNull();
    await expect(svc.ingresar(db, { patente: 'AB100CD', origen: 'camara', usuarioId: null, ahora: T1 + 5000 })).rejects.toThrow(/ya está en la playa/);

    const panel = await svc.obtenerPanel(db, { nombre: 'Admin', rol: 'admin' }, false, T1 + 10_000);
    expect(panel.abonadosEnPlaya.map((e) => e.patente)).toContain('AB100CD');
    expect(panel.abonados.find((a) => a.id === id)?.adentro).toBe('AB100CD');

    const repetida = await svc.procesarEventoCamara(db, { camara: 'entrada', patente: 'AB100CD', ahora: T1 + 30_000 });
    expect(repetida.alerta).toBe(false);
    const salida = await svc.procesarEventoCamara(db, { camara: 'salida', patente: 'AB100CD', ahora: T1 + 3_600_000 });
    expect(salida.mensaje).toMatch(/salida registrada/);
    expect(salida.alerta).toBe(false);
    expect((await svc.obtenerPanel(db, { nombre: 'Admin', rol: 'admin' }, false, T1 + 3_700_000)).abonadosEnPlaya).toHaveLength(0);
  });

  it('una patente no puede ser de dos abonados', async () => {
    await expect(
      svc.guardarAbonado(db, { nombre: 'Otro', telefono: '', notas: '', cuotaMensual: 1, vigenteHasta: null, patentes: ['XYZ999'], usuarioId: admin }),
    ).rejects.toThrow(/ya está cargada en el abonado Abonado A/);
  });

  it('vencido: por cámara entra sin ticket con alerta; si el negocio lo elige, entra con ticket común', async () => {
    await svc.guardarAbonado(db, { nombre: 'Abonado B', telefono: '', notas: '', cuotaMensual: 80000, vigenteHasta: '2026-11-01', patentes: ['AC555DD'], usuarioId: admin });
    const ev = await svc.procesarEventoCamara(db, { camara: 'entrada', patente: 'AC555DD', ahora: T1 });
    expect(ev.alerta).toBe(true);
    expect(ev.mensaje).toMatch(/VENCIDA/);
    await svc.procesarEventoCamara(db, { camara: 'salida', patente: 'AC555DD', ahora: T1 + 60_000 });

    const config = await svc.obtenerConfig(db);
    await svc.guardarAjustes(db, { config: { ...config, abonoVencidoCobra: true }, precios: [], usuarioId: admin });
    const r = await svc.ingresar(db, { patente: 'AC555DD', origen: 'manual', usuarioId: admin, ahora: T1 + 120_000 });
    expect(r.ticket?.patente).toBe('AC555DD');
    expect(r.avisoAbono).toMatch(/Entra con ticket común/);
    await svc.guardarAjustes(db, { config: { ...config, abonoVencidoCobra: false }, precios: [], usuarioId: admin });
  });

  it('cobrar la cuota entra a la caja y extiende el vencimiento corrido', async () => {
    const config = await svc.obtenerConfig(db);
    const id = (await svc.listarAbonados(db, config, T1)).find((a) => a.nombre === 'Abonado A')!.id;
    await expect(svc.cobrarAbono(db, { abonadoId: id, meses: 1, medio: 'efectivo', usuarioId: admin, ahora: T1 })).rejects.toThrow(/caja está cerrada/);

    await svc.abrirCaja(db, { saldoInicial: 0, usuarioId: admin, ahora: T1 });
    const pago = await svc.cobrarAbono(db, { abonadoId: id, meses: 2, medio: 'efectivo', usuarioId: admin, ahora: T1 });
    expect(pago).toMatchObject({ desde: '2026-12-21', hasta: '2027-02-20', monto: 180000 });

    const panel = await svc.obtenerPanel(db, { nombre: 'Admin', rol: 'admin' }, false, T1 + 1000);
    expect(panel.caja?.movimientos.some((m) => m.abonadoId === id && m.monto === 180000)).toBe(true);
    expect(panel.abonados.find((a) => a.id === id)?.vigenteHasta).toBe('2027-02-20');

    const caja = await svc.cerrarCaja(db, { contado: 180000, usuarioId: admin, ahora: T1 + 2000 });
    expect(caja.cierre?.diferencia).toBe(0);
    const h = await svc.historial(db, '2026-12-01', '2026-12-01');
    expect(h.abonos).toBe(180000);
  });

  it('dado de baja: entra como cualquier auto, con ticket', async () => {
    const config = await svc.obtenerConfig(db);
    const b = (await svc.listarAbonados(db, config, T1)).find((a) => a.nombre === 'Abonado A')!;
    await svc.cambiarActivoAbonado(db, { id: b.id, activo: false, usuarioId: admin });
    const r = await svc.ingresar(db, { patente: 'XYZ999', origen: 'manual', usuarioId: admin, ahora: T1 + 5 * 3_600_000 });
    expect(r.ticket).not.toBeNull();
    expect(r.abono).toBeNull();
  });
});

describe('ingresos por confirmar y vehículos sin cargo', () => {
  const T2 = Date.UTC(2026, 11, 2, 13, 0); // 02/12/2026 10:00 en Argentina
  beforeAll(async () => {
    // Modo "la cabina confirma" (opcional en Ajustes)
    await svc.guardarAjustes(db, { config: { ...(await svc.obtenerConfig(db)), camaraConfirma: true }, precios: [], usuarioId: admin });
  });
  it('con ticket automático, "No paga" pasa el ticket de la cámara a sin cargo y la próxima vez entra solo', async () => {
    const config = await svc.obtenerConfig(db);
    await svc.guardarAjustes(db, { config: { ...config, camaraConfirma: false }, precios: [], usuarioId: admin });
    const ev = await svc.procesarEventoCamara(db, { camara: 'entrada', patente: 'AH300HI', ahora: T2 });
    expect(ev.ticketId).not.toBeNull();
    await svc.ticketASinCargo(db, { ticketId: ev.ticketId!, datos: { nombre: 'Electricista de la obra', motivo: 'Contratista', alcance: 'siempre' }, usuarioId: admin, ahora: T2 + 60_000 });
    await svc.procesarEventoCamara(db, { camara: 'salida', patente: 'AH300HI', ahora: T2 + 3_600_000 });
    const vuelve = await svc.procesarEventoCamara(db, { camara: 'entrada', patente: 'AH300HI', ahora: T2 + 7_200_000 });
    expect(vuelve.ticketId).toBeNull();
    expect(vuelve.mensaje).toMatch(/Sin cargo · Electricista de la obra/);
    await svc.procesarEventoCamara(db, { camara: 'salida', patente: 'AH300HI', ahora: T2 + 7_300_000 });
    await svc.guardarAjustes(db, { config: { ...config, camaraConfirma: true }, precios: [], usuarioId: admin });
  });
  const pendienteDe = async (patente: string, ahora: number) =>
    (await svc.obtenerPanel(db, { nombre: 'Admin', rol: 'admin' }, false, ahora)).pendientes.find((l) => l.patente === patente);

  it('patente desconocida: no hay ticket hasta que la cabina elige; el ticket lleva la hora de la cámara', async () => {
    const ev = await svc.procesarEventoCamara(db, { camara: 'entrada', patente: 'AA111BB', fotoUrl: 'https://ejemplo.com/f.jpg', ahora: T2 });
    expect(ev.ticketId).toBeNull();
    expect(ev.mensaje).toMatch(/Por confirmar/);
    const l = (await pendienteDe('AA111BB', T2 + 1000))!;
    expect(l.leidaEn).toBe(T2);

    // Mientras espera: ocupa lugar, no se puede cargar a mano y una segunda lectura no duplica
    const panel = await svc.obtenerPanel(db, { nombre: 'Admin', rol: 'admin' }, false, T2 + 1000);
    expect(panel.enPlaya.some((t) => t.patente === 'AA111BB')).toBe(false);
    await expect(svc.ingresar(db, { patente: 'AA111BB', origen: 'manual', usuarioId: admin, ahora: T2 + 2000 })).rejects.toThrow(/espera confirmación/);
    expect((await svc.procesarEventoCamara(db, { camara: 'entrada', patente: 'AA111BB', ahora: T2 + 20_000 })).mensaje).toMatch(/Lectura repetida/);

    // El operador elige "Ticket" 3 minutos después: el ingreso queda a la hora de la lectura
    const r = await svc.resolverIngreso(db, { id: l.id, decision: 'ticket', usuarioId: admin, ahora: T2 + 180_000 });
    expect(r.ticket?.ingresoEn).toBe(T2);
    expect(r.ticket?.origen).toBe('camara');
    expect(r.ticket?.fotoUrl).toBe('https://ejemplo.com/f.jpg');
    await expect(svc.resolverIngreso(db, { id: l.id, decision: 'ticket', usuarioId: admin })).rejects.toThrow(/ya lo resolvió/);
    expect(await pendienteDe('AA111BB', T2 + 200_000)).toBeUndefined();
  });

  it('sin cargo "siempre": la próxima vez la cámara lo reconoce sola, sin ticket ni confirmación', async () => {
    await svc.procesarEventoCamara(db, { camara: 'entrada', patente: 'AH200DU', ahora: T2 });
    const l = (await pendienteDe('AH200DU', T2))!;
    const r = await svc.resolverIngreso(db, { id: l.id, decision: 'sin_cargo', sinCargo: { nombre: 'Luis', motivo: 'Dueño', alcance: 'siempre' }, usuarioId: admin, ahora: T2 + 5000 });
    expect(r.ticket).toBeNull();
    expect(r.estadia).toMatchObject({ tipo: 'exento', nombre: 'Luis', entradaEn: T2 });

    const sale = await svc.procesarEventoCamara(db, { camara: 'salida', patente: 'AH200DU', ahora: T2 + 3_600_000 });
    expect(sale.mensaje).toMatch(/Sin cargo · Luis · salida registrada/);
    expect(sale.alerta).toBe(false);

    // Al otro día vuelve: entra solo, sin ticket y sin preguntar
    const vuelve = await svc.procesarEventoCamara(db, { camara: 'entrada', patente: 'AH200DU', ahora: T2 + 86_400_000 });
    expect(vuelve.mensaje).toMatch(/Sin cargo · Luis \(Dueño\) · sin ticket/);
    expect(vuelve.ticketId).toBeNull();
    expect(await pendienteDe('AH200DU', T2 + 86_400_000)).toBeUndefined();
    const lista = await svc.listarAbonados(db, await svc.obtenerConfig(db), T2);
    expect(lista.find((a) => a.patentes.includes('AH200DU'))).toMatchObject({ tipo: 'exento', motivo: 'Dueño', exentoHasta: null, estado: 'exento' });
    await svc.procesarEventoCamara(db, { camara: 'salida', patente: 'AH200DU', ahora: T2 + 86_500_000 });
  });

  it('sin cargo "solo esta vez": al otro día vuelve a preguntar, y se reutiliza el mismo registro', async () => {
    await svc.procesarEventoCamara(db, { camara: 'entrada', patente: 'AC300CT', ahora: T2 });
    let l = (await pendienteDe('AC300CT', T2))!;
    await svc.resolverIngreso(db, { id: l.id, decision: 'sin_cargo', sinCargo: { nombre: 'Cristian', motivo: 'Capacitación', alcance: 'hoy' }, usuarioId: admin, ahora: T2 });
    await svc.procesarEventoCamara(db, { camara: 'salida', patente: 'AC300CT', ahora: T2 + 3_600_000 });

    const manana = T2 + 86_400_000;
    const ev = await svc.procesarEventoCamara(db, { camara: 'entrada', patente: 'AC300CT', ahora: manana });
    expect(ev.mensaje).toMatch(/Por confirmar/);
    l = (await pendienteDe('AC300CT', manana))!;
    const hasta = '2026-12-10';
    await svc.resolverIngreso(db, { id: l.id, decision: 'sin_cargo', sinCargo: { nombre: 'Cristian', motivo: 'Capacitación', alcance: 'hasta', hasta }, usuarioId: admin, ahora: manana });
    const registros = (await svc.listarAbonados(db, await svc.obtenerConfig(db), manana)).filter((a) => a.patentes.includes('AC300CT'));
    expect(registros).toHaveLength(1);
    expect(registros[0].exentoHasta).toBe(hasta);
  });

  it('una patente de abonado al día no se puede pasar a sin cargo desde la cabina', async () => {
    await svc.guardarAbonado(db, { nombre: 'Abonado C', telefono: '', notas: '', cuotaMensual: 90000, vigenteHasta: '2026-12-31', patentes: ['AD400AB'], usuarioId: admin });
    await expect(
      svc.ingresarSinCargo(db, { patente: 'AD400AB', datos: { nombre: 'X', motivo: 'Cortesía', alcance: 'hoy' }, usuarioId: admin, ahora: T2 }),
    ).rejects.toThrow(/es del abonado Abonado C/);
  });

  it('un ticket ya emitido se puede pasar a sin cargo: se anula y la estadía sigue desde la misma hora', async () => {
    const t = (await svc.ingresar(db, { patente: 'AE500PR', origen: 'manual', usuarioId: admin, ahora: T2 })).ticket!;
    const e = await svc.ticketASinCargo(db, { ticketId: t.id, datos: { nombre: 'Proveedor bebidas', motivo: 'Proveedor', alcance: 'hoy' }, usuarioId: admin, ahora: T2 + 600_000 });
    expect(e.entradaEn).toBe(T2);
    expect((await svc.obtenerTicket(db, t.id))?.estado).toBe('anulado');
    await svc.procesarEventoCamara(db, { camara: 'salida', patente: 'AE500PR', ahora: T2 + 1_200_000 });
  });

  it('salió sin que nadie confirmara el ingreso: alerta y queda en el histórico', async () => {
    await svc.procesarEventoCamara(db, { camara: 'entrada', patente: 'AF600ZZ', ahora: T2 });
    const sale = await svc.procesarEventoCamara(db, { camara: 'salida', patente: 'AF600ZZ', ahora: T2 + 1_800_000 });
    expect(sale.alerta).toBe(true);
    expect(sale.mensaje).toMatch(/sin confirmar/);
    expect(await pendienteDe('AF600ZZ', T2 + 1_900_000)).toBeUndefined();
  });

  it('el histórico de movimientos muestra todo lo que entró, con su identificación', async () => {
    const h = await svc.historial(db, '2026-12-02', '2026-12-02');
    const por = (p: string) => h.movimientos.filter((m) => m.patente === p);
    expect(por('AA111BB')).toMatchObject([{ tipo: 'ticket', registro: 'Admin', origenEntrada: 'camara' }]);
    expect(por('AH200DU')[0]).toMatchObject({ tipo: 'sin_cargo', quien: 'Luis · Dueño', monto: 0, minutos: 60 });
    expect(por('AC300CT')[0]).toMatchObject({ tipo: 'sin_cargo', quien: 'Cristian · Capacitación' });
    expect(por('AE500PR').map((m) => m.tipo).sort()).toEqual(['anulado', 'sin_cargo']);
    expect(por('AE500PR').find((m) => m.tipo === 'sin_cargo')?.nota).toMatch(/Era el ticket N°/);
    expect(por('AF600ZZ')).toMatchObject([{ tipo: 'sin_confirmar', minutos: 30 }]);
    expect(new Set(h.movimientos.map((m) => m.clave)).size).toBe(h.movimientos.length);
    // Lo sin cargo no suma a la facturación
    expect(h.tickets.some((t) => t.patente === 'AH200DU')).toBe(false);
  });

  it('"No paga" de un operador: cada entrada del auto, aunque después entre solo por cámara, dice quién lo autorizó', async () => {
    const operador = await crearUsuario(db, { usuario: 'op1', nombre: 'Operador Uno', rol: 'operador', password: 'clave-de-prueba' });
    const config = await svc.obtenerConfig(db);
    await svc.guardarAjustes(db, { config: { ...config, camaraConfirma: false }, precios: [], usuarioId: admin });
    const ev = await svc.procesarEventoCamara(db, { camara: 'entrada', patente: 'AA900AM', ahora: T2 + 1000 });
    await svc.ticketASinCargo(db, { ticketId: ev.ticketId!, datos: { nombre: 'Amigo', motivo: 'Cortesía', alcance: 'hasta', hasta: '2026-12-05' }, usuarioId: operador, ahora: T2 + 2000 });
    await svc.procesarEventoCamara(db, { camara: 'salida', patente: 'AA900AM', ahora: T2 + 600_000 });
    await svc.procesarEventoCamara(db, { camara: 'entrada', patente: 'AA900AM', ahora: T2 + 3_600_000 }); // vuelve: entra solo
    await svc.guardarAjustes(db, { config: { ...config, camaraConfirma: true }, precios: [], usuarioId: admin });

    const movs = (await svc.historial(db, '2026-12-02', '2026-12-02')).movimientos.filter((m) => m.patente === 'AA900AM');
    expect(movs.map((m) => m.tipo).sort()).toEqual(['anulado', 'sin_cargo', 'sin_cargo']);
    expect(movs.every((m) => m.autorizo === 'Operador Uno')).toBe(true);
    const lista = await svc.listarAbonados(db, config, T2);
    expect(lista.find((a) => a.patentes.includes('AA900AM'))?.autorizadoPor).toBe('Operador Uno');
  });

  it('descartar una lectura falsa la saca de la cabina y queda registrada', async () => {
    await svc.procesarEventoCamara(db, { camara: 'entrada', patente: 'AG700XX', ahora: T2 });
    const l = (await pendienteDe('AG700XX', T2))!;
    await svc.resolverIngreso(db, { id: l.id, decision: 'descartar', nota: 'Pasó por la vereda', usuarioId: admin, ahora: T2 + 1000 });
    const h = await svc.historial(db, '2026-12-02', '2026-12-02');
    expect(h.movimientos.find((m) => m.patente === 'AG700XX')).toMatchObject({ tipo: 'descartada', nota: 'Pasó por la vereda', registro: 'Admin' });
  });
});

describe('se fue sin pagar / lectura errónea (para revisar)', () => {
  const T3 = Date.UTC(2026, 11, 3, 13, 0); // 03/12/2026 10:00 en Argentina
  let op: number;
  beforeAll(async () => {
    op = await crearUsuario(db, { usuario: 'op2', nombre: 'Operador Dos', rol: 'operador', password: 'clave-de-prueba' });
  });
  const panelDe = (ahora: number) => svc.obtenerPanel(db, { nombre: 'Admin', rol: 'admin' }, false, ahora);

  it('el operador lo saca de la playa, el dueño lo ve con lo que debía y al confirmar queda anulado con los dos nombres', async () => {
    const t = (await svc.ingresar(db, { patente: 'AC100RV', origen: 'manual', usuarioId: op, ahora: T3 })).ticket!;
    await svc.marcarRevisar(db, { ticketId: t.id, motivo: 'sin_pagar', nota: 'Salió mientras cobraba otro', usuarioId: op, ahora: T3 + 60 * 60_000 });
    await expect(svc.marcarRevisar(db, { ticketId: t.id, motivo: 'sin_pagar', usuarioId: op })).rejects.toThrow(/todavía no se cobró/);

    const p = await panelDe(T3 + 61 * 60_000);
    expect(p.enPlaya.find((x) => x.id === t.id)).toBeUndefined(); // ya no ocupa lugar ni figura para cobrar
    expect(p.paraRevisar.find((r) => r.ticketId === t.id)).toMatchObject({ motivo: 'sin_pagar', por: 'Operador Dos', en: T3 + 60 * 60_000 });
    expect(p.paraRevisar.find((r) => r.ticketId === t.id)!.debia).toBeGreaterThan(0);

    // La cámara de salida lo ve después: anota la salida en ese ticket sin repetir la alarma
    const ev = await svc.procesarEventoCamara(db, { camara: 'salida', patente: 'AC100RV', ahora: T3 + 62 * 60_000 });
    expect(ev).toMatchObject({ alerta: false, ticketId: t.id });

    let mov = (await svc.historial(db, '2026-12-03', '2026-12-03')).movimientos.find((m) => m.clave === `T-${t.id}`)!;
    expect(mov.tipo).toBe('revisar');
    expect(mov.nota).toMatch(/Se fue sin pagar \(Salió mientras cobraba otro\) · marcó Operador Dos/);

    await svc.resolverRevision(db, { ticketId: t.id, decision: 'confirmar', usuarioId: admin, ahora: T3 + 70 * 60_000 });
    expect((await svc.obtenerTicket(db, t.id))?.estado).toBe('anulado');
    expect((await panelDe(T3 + 71 * 60_000)).paraRevisar.find((r) => r.ticketId === t.id)).toBeUndefined();
    mov = (await svc.historial(db, '2026-12-03', '2026-12-03')).movimientos.find((m) => m.clave === `T-${t.id}`)!;
    expect(mov.tipo).toBe('anulado');
    expect(mov.nota).toMatch(/marcó Operador Dos · confirmó Admin/);
    await expect(svc.resolverRevision(db, { ticketId: t.id, decision: 'reabrir', usuarioId: admin })).rejects.toThrow(/ya no está para revisar/);
  });

  it('el dueño lo puede devolver a la playa para cobrarlo, salvo que esa patente ya haya vuelto a entrar', async () => {
    const t = (await svc.ingresar(db, { patente: 'AC200RV', origen: 'manual', usuarioId: op, ahora: T3 })).ticket!;
    await svc.marcarRevisar(db, { ticketId: t.id, motivo: 'lectura_erronea', usuarioId: op, ahora: T3 + 1000 });
    await svc.resolverRevision(db, { ticketId: t.id, decision: 'reabrir', usuarioId: admin, ahora: T3 + 2000 });
    expect((await svc.obtenerTicket(db, t.id))?.estado).toBe('en_playa');
    const mov = (await svc.historial(db, '2026-12-03', '2026-12-03')).movimientos.find((m) => m.clave === `T-${t.id}`)!;
    expect(mov.nota).toMatch(/Lectura errónea · marcó Operador Dos · el dueño lo devolvió a la playa/);

    await svc.marcarRevisar(db, { ticketId: t.id, motivo: 'sin_pagar', usuarioId: op, ahora: T3 + 3000 });
    const nuevo = (await svc.ingresar(db, { patente: 'AC200RV', origen: 'manual', usuarioId: op, ahora: T3 + 4000 })).ticket!;
    await expect(svc.resolverRevision(db, { ticketId: t.id, decision: 'reabrir', usuarioId: admin })).rejects.toThrow(/ya tiene otro ticket abierto/);
    expect((await svc.obtenerTicket(db, t.id))?.estado).toBe('revisar');
    expect((await svc.obtenerTicket(db, nuevo.id))?.estado).toBe('en_playa');
  });
});

describe('patentes parecidas', () => {
  it('reconoce confusiones de cámara y caracteres ilegibles, sin aceptar cualquier cosa', () => {
    expect(pareceLaMisma('A8123CD', 'AB123CD')).toBe(true); // B leída como 8
    expect(pareceLaMisma('AB12?CD', 'AB123CD')).toBe(true); // un carácter ilegible
    expect(pareceLaMisma('AB1Z3CD', 'AB123CD')).toBe(true); // 2 leída como Z
    expect(pareceLaMisma('AB124CD', 'AB123CD')).toBe(true); // un solo carácter distinto
    expect(pareceLaMisma('AB145CD', 'AB123CD')).toBe(false); // dos distintos
    expect(pareceLaMisma('AB123C', 'AB123CD')).toBe(false); // otro largo
    expect(pareceLaMisma('AB123CD', 'AB123CD')).toBe(false); // idéntica no es "parecida"
  });
});

describe('sin patente, corrección y sugerencias de salida', () => {
  const T4 = Date.UTC(2026, 11, 4, 13, 0); // 04/12/2026 10:00 en Argentina
  let op: number;
  beforeAll(async () => {
    op = await crearUsuario(db, { usuario: 'op3', nombre: 'Operador Tres', rol: 'operador', password: 'clave-de-prueba' });
    const config = await svc.obtenerConfig(db);
    await svc.guardarAjustes(db, { config: { ...config, camaraConfirma: false }, precios: [], usuarioId: admin });
  });

  it('patente no legible: el ticket sale igual con N° propio, la hora de la cámara y pide la foto', async () => {
    const ev = await svc.procesarEventoCamara(db, { camara: 'entrada', patente: 'AB12?CD', externoId: 'ev-sp-1', ahora: T4 });
    expect(ev).toMatchObject({ alerta: true, pedirFoto: true });
    const t = (await svc.obtenerTicket(db, ev.ticketId!))!;
    expect(t).toMatchObject({ patente: `SP${t.id}`, patenteLeida: 'AB12?CD', patenteARevisar: true, estado: 'en_playa', ingresoEn: T4, fotoUrl: '/api/fotos/ev-sp-1' });
    // Dos autos sin patente a la vez no chocan
    const otro = await svc.ingresarSinPatente(db, { origen: 'manual', usuarioId: op, ahora: T4 + 1000 });
    expect(otro.patente).toBe(`SP${otro.id}`);

    // La foto: solo se acepta la de una lectura que el sistema pidió
    await svc.guardarFotoLectura(db, { externoId: 'ev-sp-1', jpeg: Buffer.from([0xff, 0xd8, 1, 2]), ahora: T4 });
    expect((await svc.obtenerFotoLectura(db, 'ev-sp-1'))?.length).toBe(4);
    await expect(svc.guardarFotoLectura(db, { externoId: 'no-existe', jpeg: Buffer.from([0xff, 0xd8]) })).rejects.toThrow(/no tiene una foto pendiente/);

    // Se corrige con la foto: queda la patente real y deja de estar para revisar
    await svc.corregirPatente(db, { ticketId: t.id, patente: 'ab 123 cd', usuarioId: op, ahora: T4 + 60_000 });
    expect(await svc.obtenerTicket(db, t.id)).toMatchObject({ patente: 'AB123CD', patenteARevisar: false });
    // No se puede corregir a una patente que ya está adentro
    await expect(svc.corregirPatente(db, { ticketId: otro.id, patente: 'AB123CD', usuarioId: op })).rejects.toThrow(/ya está en la playa/);
    await expect(svc.corregirPatente(db, { ticketId: otro.id, patente: 'XX', usuarioId: op })).rejects.toThrow(/no es una patente válida/);
  });

  it('si la patente corregida es de un abonado, el ticket se anula y la estadía sigue sin ticket desde la misma hora', async () => {
    await svc.guardarAbonado(db, { nombre: 'Abonado Corregido', telefono: '', notas: '', cuotaMensual: 90000, vigenteHasta: '2026-12-31', patentes: ['AE777AB'], usuarioId: admin });
    const t = await svc.ingresarSinPatente(db, { origen: 'manual', usuarioId: op, ahora: T4 });
    const r = await svc.corregirPatente(db, { ticketId: t.id, patente: 'AE777AB', usuarioId: op, ahora: T4 + 60_000 });
    expect(r.convertido).toBe('Abonado Abonado Corregido');
    expect((await svc.obtenerTicket(db, t.id))?.estado).toBe('anulado');
    const mov = (await svc.historial(db, '2026-12-04', '2026-12-04')).movimientos.find((m) => m.patente === 'AE777AB' && m.tipo === 'abonado')!;
    expect(mov).toMatchObject({ entradaEn: T4, adentro: true, nota: `Era el ticket N° ${t.id}` });
  });

  it('salida con patente parecida: sugiere el auto; al confirmarlo se libera el ticket pagado', async () => {
    await svc.abrirCaja(db, { saldoInicial: 0, usuarioId: admin, ahora: T4 }).catch(() => {});
    const t = (await svc.ingresar(db, { patente: 'AF456GH', origen: 'manual', usuarioId: op, ahora: T4 })).ticket!;
    await svc.cobrar(db, { ticketId: t.id, medio: 'efectivo', saleYa: false, usuarioId: op, ahora: T4 + 3_600_000 });
    const ev = await svc.procesarEventoCamara(db, { camara: 'salida', patente: 'AF45?GH', ahora: T4 + 3_660_000 });
    expect(ev.mensaje).toMatch(/¿Es AF456GH/);
    const p = await svc.obtenerPanel(db, { nombre: 'Admin', rol: 'admin' }, false, T4 + 3_670_000);
    expect(p.sugerencias.find((s) => s.eventoId === ev.id)).toMatchObject({ ticketId: t.id, patente: 'AF456GH', estado: 'pagado' });

    const m = await svc.resolverSugerencia(db, { eventoId: ev.id, decision: 'confirmar', usuarioId: op });
    expect(m).toMatch(/liberado/);
    expect(await svc.obtenerTicket(db, t.id)).toMatchObject({ estado: 'cerrado', salidaEn: T4 + 3_660_000 });
    await expect(svc.resolverSugerencia(db, { eventoId: ev.id, decision: 'descartar', usuarioId: op })).rejects.toThrow(/ya se resolvió/);
    expect((await svc.obtenerPanel(db, { nombre: 'Admin', rol: 'admin' }, false, T4 + 3_700_000)).sugerencias.find((s) => s.eventoId === ev.id)).toBeUndefined();
  });

  it('sin una única coincidencia no sugiere nada; descartar deja todo como estaba', async () => {
    await svc.ingresar(db, { patente: 'AG100AA', origen: 'manual', usuarioId: op, ahora: T4 });
    await svc.ingresar(db, { patente: 'AG100AB', origen: 'manual', usuarioId: op, ahora: T4 });
    const ambigua = await svc.procesarEventoCamara(db, { camara: 'salida', patente: 'AG100A?', ahora: T4 + 1000 });
    expect(ambigua.mensaje).not.toMatch(/¿Es/);
    expect(ambigua.alerta).toBe(true);

    const t = (await svc.ingresar(db, { patente: 'AH222JK', origen: 'manual', usuarioId: op, ahora: T4 })).ticket!;
    const ev = await svc.procesarEventoCamara(db, { camara: 'salida', patente: 'AH2Z2JK', ahora: T4 + 2000 });
    expect(ev.mensaje).toMatch(/¿Es AH222JK/);
    await svc.resolverSugerencia(db, { eventoId: ev.id, decision: 'descartar', usuarioId: op });
    expect((await svc.obtenerTicket(db, t.id))?.estado).toBe('en_playa');
  });
});

describe('contraseñas', () => {
  it('se guardan con hash y se verifican', async () => {
    const h = await hashPassword('una clave segura');
    expect(h).not.toContain('una clave segura');
    expect(await verificarPassword('una clave segura', h)).toBe(true);
    expect(await verificarPassword('otra', h)).toBe(false);
  });
});
