// node --test puente/test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LectorMultipart, boundaryDe } from '../lib/multipart.mjs';
import { leerEventos, esHeartbeat } from '../lib/dahua.mjs';
import { leerDesafio, respuestaDigest, validarDigest, fetchDigest } from '../lib/digest.mjs';
import { Cola } from '../lib/cola.mjs';
import { crearCamaraFalsa, textoEvento } from '../camara-falsa.mjs';

const aqui = dirname(fileURLToPath(import.meta.url));
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
async function hasta(cond, ms = 10_000, msg = 'condición') {
  const fin = Date.now() + ms;
  while (Date.now() < fin) {
    if (await cond()) return;
    await esperar(50);
  }
  throw new Error(`Tiempo agotado esperando: ${msg}`);
}

// ───────────── piezas ─────────────

test('multipart: arma las partes aunque lleguen cortadas byte a byte', () => {
  const partes = [];
  const lector = new LectorMultipart('myboundary', (p) => partes.push(p));
  const jpeg = Buffer.from([0xff, 0xd8, 0x0d, 0x0a, 0x2d, 0x2d, 0xff, 0xd9]); // incluye \r\n-- dentro de la imagen
  const flujo = Buffer.concat([
    Buffer.from('--myboundary\r\nContent-Type: text/plain\r\nContent-Length: 9\r\n\r\nHeartbeat\r\n'),
    Buffer.from(`--myboundary\r\nContent-Type: image/jpeg\r\nContent-Length: ${jpeg.length}\r\n\r\n`),
    jpeg,
    Buffer.from('\r\n--myboundary\r\nContent-Type: text/plain\r\nContent-Length: 5\r\n\r\nhola!'),
  ]);
  for (const b of flujo) lector.empujar(Buffer.from([b]));
  assert.equal(partes.length, 3);
  assert.equal(partes[0].cuerpo.toString(), 'Heartbeat');
  assert.deepEqual(partes[1].cuerpo, jpeg);
  assert.equal(partes[2].tipo, 'text/plain');
  assert.equal(boundaryDe('multipart/x-mixed-replace; boundary=myboundary'), 'myboundary');
  assert.equal(boundaryDe('multipart/x-mixed-replace;boundary="--abc"'), '--abc');
});

test('multipart: partes sin Content-Length', () => {
  const partes = [];
  const lector = new LectorMultipart('b', (p) => partes.push(p.cuerpo.toString()));
  lector.empujar(Buffer.from('--b\r\nContent-Type: text/plain\r\n\r\nuno\r\n--b\r\nContent-Type: text/plain\r\n\r\ndos\r\n--b'));
  assert.deepEqual(partes, ['uno', 'dos']);
});

test('dahua: lee la patente, la confianza y descarta latidos y eventos ajenos', () => {
  const [l] = leerEventos(textoEvento({ patente: 'AB123CD', id: 7, confianza: 92 }));
  assert.equal(l.patente, 'AB123CD');
  assert.equal(l.confianza, 0.92);
  assert.equal(l.idCamara, '7');
  assert.ok(esHeartbeat('Heartbeat\r\n'));
  assert.deepEqual(leerEventos('Events[0].EventBaseInfo.Code=VideoMotion\nEvents[0].Object.Text=X'), []);
  // Variantes de campo según firmware
  assert.equal(leerEventos('Events[0].EventBaseInfo.Code=TrafficJunction\nEvents[0].Object.Text=AC589CX')[0].patente, 'AC589CX');
  assert.equal(leerEventos('Code=TrafficJunction\nPlateNumber=HJK250')[0].patente, 'HJK250');
  // Auto sin patente o ilegible: lectura vacía (el sistema lo marca para cargar a mano)
  assert.equal(leerEventos('Events[0].EventBaseInfo.Code=TrafficJunction\nEvents[0].TrafficCar.PlateNumber=Unknown')[0].patente, '');
  assert.equal(leerEventos('Events[0].EventBaseInfo.Code=TrafficJunction\nEvents[0].TrafficCar.PlateNumber=')[0].patente, '');
  // Eventos con inicio y fin: se toma solo uno
  assert.deepEqual(leerEventos('Events[0].EventBaseInfo.Code=TrafficJunction\nEvents[0].EventBaseInfo.Action=Stop\nEvents[0].Object.Text=AB123CD'), []);
});

test('digest: la respuesta calculada es la que valida el servidor (vector RFC 2617)', () => {
  const desafio = leerDesafio('Digest realm="testrealm@host.com", qop="auth,auth-int", nonce="dcd98b7102dd2f0e8b11d0f600bfb0c093", opaque="5ccc069c403ebaf9f0171e9517f40e41"');
  const h = respuestaDigest({ desafio, usuario: 'Mufasa', clave: 'Circle Of Life', metodo: 'GET', uri: '/dir/index.html', nc: 1, cnonce: '0a4f113b' });
  assert.match(h, /response="6629fae49393a05397450978507c4ef1"/);
  assert.ok(validarDigest({ header: h, usuario: 'Mufasa', clave: 'Circle Of Life', metodo: 'GET', realm: 'testrealm@host.com', nonce: 'dcd98b7102dd2f0e8b11d0f600bfb0c093' }));
  assert.ok(!validarDigest({ header: h, usuario: 'Mufasa', clave: 'otra', metodo: 'GET', realm: 'testrealm@host.com', nonce: 'dcd98b7102dd2f0e8b11d0f600bfb0c093' }));
});

test('cola: sobrevive a un reinicio y tolera una línea cortada', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cola-'));
  const archivo = join(dir, 'cola.jsonl');
  const c = new Cola(archivo);
  c.agregar({ n: 1 });
  c.agregar({ n: 2 });
  c.quitarPrimero();
  writeFileSync(archivo, readFileSync(archivo, 'utf8') + '{"n":3'); // apagón a mitad de escritura
  const c2 = new Cola(archivo);
  assert.equal(c2.largo, 1);
  assert.equal(c2.primero().n, 2);
});

test('cámara falsa: rechaza clave incorrecta y acepta la correcta', async () => {
  const cam = crearCamaraFalsa({ nombre: 'entrada', clave: 'secreta' });
  const puerto = await cam.escuchar();
  const url = `http://127.0.0.1:${puerto}/cgi-bin/snapManager.cgi?action=attachFileProc&channel=1&heartbeat=1&Flags[0]=Event&Events=[TrafficJunction]`;
  const mal = await fetchDigest(url, { usuario: 'admin', clave: 'mala' });
  assert.equal(mal.status, 401);
  const bien = await fetchDigest(url, { usuario: 'admin', clave: 'secreta' });
  assert.equal(bien.status, 200);
  await bien.body.cancel();
  await cam.cerrar();
});

// ───────────── recorrido completo ─────────────

test('recorrido completo: cámara → puente → sistema, con corte de internet y cámara desenchufada', { timeout: 90_000 }, async () => {
  const TOKEN = 'token-de-prueba-del-puente-1234567890';
  // "Sistema" mínimo que responde como /api/camaras/evento
  const recibidos = [];
  const fotos = []; // fotos que el "sistema" pidió y el puente subió
  let caido = false;
  const sistema = createServer((req, res) => {
    const partes = [];
    req.on('data', (d) => partes.push(d));
    req.on('end', () => {
      if (caido) return req.socket.destroy(); // simula corte de internet
      if (req.headers.authorization !== `Bearer ${TOKEN}`) return res.writeHead(401).end('{"error":"No autorizado"}');
      if (req.url === '/api/camaras/foto') {
        fotos.push({ eventoId: req.headers['x-evento-id'], tipo: req.headers['content-type'], jpeg: Buffer.concat(partes) });
        return res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"ok":true}');
      }
      const datos = JSON.parse(Buffer.concat(partes).toString() || '{}');
      if (!datos.camara) return res.writeHead(400).end('{"error":"Datos inválidos"}');
      const duplicado = recibidos.some((r) => r.eventoId === datos.eventoId);
      if (!duplicado) recibidos.push(datos);
      // Como el sistema real: pide la foto de las lecturas a revisar (patente no legible)
      const dudosa = !datos.patente || datos.patente === '?';
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ ok: true, evento: { mensaje: 'registrado', alerta: dudosa, duplicado, pedirFoto: dudosa } }));
    });
  });
  await new Promise((r) => sistema.listen(0, '127.0.0.1', r));
  const urlSistema = `http://127.0.0.1:${sistema.address().port}`;

  const entrada = crearCamaraFalsa({ nombre: 'entrada', clave: 'clave-e' });
  const salida = crearCamaraFalsa({ nombre: 'salida', clave: 'clave-s' });
  const pE = await entrada.escuchar();
  const pS = await salida.escuchar();

  const dir = mkdtempSync(join(tmpdir(), 'puente-'));
  const rutaConfig = join(dir, 'config.json');
  writeFileSync(
    rutaConfig,
    JSON.stringify({
      sistema: { url: urlSistema, token: TOKEN },
      camaras: [
        { nombre: 'entrada', host: '127.0.0.1', puerto: pE, usuario: 'admin', clave: 'clave-e', latidoSeg: 1 },
        { nombre: 'salida', host: '127.0.0.1', puerto: pS, usuario: 'admin', clave: 'clave-s', latidoSeg: 1 },
      ],
    }),
  );

  // 0) "probar" valida todo antes de arrancar
  const probar = spawn(process.execPath, [join(aqui, '..', 'puente.mjs'), 'probar', '--config', rutaConfig]);
  let salidaProbar = '';
  probar.stdout.on('data', (d) => (salidaProbar += d));
  const codigo = await new Promise((r) => probar.on('exit', r));
  assert.equal(codigo, 0, salidaProbar);
  assert.match(salidaProbar, /Todo en orden/);

  const puente = spawn(process.execPath, [join(aqui, '..', 'puente.mjs'), '--config', rutaConfig, '--capturar']);
  let consola = '';
  puente.stdout.on('data', (d) => (consola += d));
  puente.stderr.on('data', (d) => (consola += d));
  try {
    await hasta(() => entrada.conectados === 1 && salida.conectados === 1, 10_000, 'puente conectado a las dos cámaras');

    // 1) Entrada y salida normales
    entrada.disparar('AB123CD');
    salida.disparar('AC589CX');
    await hasta(() => recibidos.length === 2, 5000, 'dos lecturas en el sistema');
    assert.deepEqual(recibidos.map((r) => [r.camara, r.patente]).sort(), [['entrada', 'AB123CD'], ['salida', 'AC589CX']]);
    assert.equal(recibidos[0].confianza, 0.92);

    // 2) Auto sin patente: llega igual, marcado para cargar a mano
    entrada.disparar('');
    await hasta(() => recibidos.length === 3, 5000, 'lectura sin patente');
    assert.equal(recibidos[2].patente, '?');
    // El sistema pidió la foto para revisarla: el puente la sube (y solo esa, no la de cada auto)
    await hasta(() => fotos.length === 1, 8000, 'foto de la lectura dudosa subida al sistema');
    assert.equal(fotos[0].eventoId, recibidos[2].eventoId);
    assert.equal(fotos[0].tipo, 'image/jpeg');
    assert.ok(fotos[0].jpeg[0] === 0xff && fotos[0].jpeg[1] === 0xd8, 'es un JPEG');

    // 3) Se corta internet: las lecturas quedan guardadas y se envían al volver, con su hora real
    caido = true;
    const antesDelCorte = Date.now();
    entrada.disparar('AE904LM');
    entrada.disparar('HJK250');
    await hasta(() => /2 lectura\(s\) guardadas/.test(consola), 8000, 'aviso de lecturas guardadas');
    const cola = readFileSync(join(dir, 'datos', 'cola.jsonl'), 'utf8').trim().split('\n');
    assert.equal(cola.length, 2);
    await esperar(1500);
    caido = false;
    const vuelveInternet = Date.now();
    await hasta(() => recibidos.length === 5, 40_000, 'lecturas pendientes enviadas al volver la conexión');
    assert.deepEqual(recibidos.slice(3).map((r) => r.patente), ['AE904LM', 'HJK250']); // en orden
    // La hora enviada es la de la lectura (durante el corte), no la del reenvío
    const ts = recibidos[3].ts;
    assert.ok(Math.abs(ts - antesDelCorte) < 1000 && ts < vuelveInternet - 1000, `conserva la hora de la lectura (${ts - antesDelCorte} ms)`);
    assert.equal(readFileSync(join(dir, 'datos', 'cola.jsonl'), 'utf8').trim(), '');

    // 4) Se desenchufa la cámara de salida: el puente se reconecta solo y sigue leyendo
    salida.cortar(2500);
    await hasta(() => salida.conectados === 0, 3000, 'cámara desconectada');
    await hasta(() => salida.conectados === 1, 40_000, 'reconexión automática');
    salida.disparar('AF771GH');
    await hasta(() => recibidos.length === 6, 5000, 'lectura después de reconectar');
    assert.equal(fotos.length, 1, 'no sube fotos de lecturas normales');

    // Fotos guardadas localmente y captura de diagnóstico
    assert.ok(readdirSync(join(dir, 'datos', 'fotos')).length >= 5);
    assert.match(readFileSync(join(dir, 'datos', 'captura-entrada.txt'), 'utf8'), /TrafficCar\.PlateNumber=AB123CD/);
    assert.ok(existsSync(join(dir, 'datos', 'puente.log')));
  } finally {
    puente.kill();
    await entrada.cerrar();
    await salida.cerrar();
    sistema.closeAllConnections();
    sistema.close();
  }
  if (process.env.VER_CONSOLA) console.log(consola);
});
