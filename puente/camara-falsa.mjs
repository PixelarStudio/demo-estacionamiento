#!/usr/bin/env node
// Cámara Dahua SIMULADA, para probar el puente sin tener la cámara.
// Se comporta como la real según la documentación de Dahua: pide usuario y clave (Digest),
// responde en /cgi-bin/snapManager.cgi?action=attachFileProc con un flujo multipart sin fin,
// manda "Heartbeat" periódicos y, por cada auto, el texto del evento seguido de la foto JPEG.
//
//   node puente/camara-falsa.mjs
//     → levanta "entrada" en el puerto 8081 y "salida" en el 8082 (usuario admin, clave admin123)
//     → en la consola:  e AB123CD   (auto entrando)     s AB123CD   (auto saliendo)
//                       e           (auto sin patente)  e AB12?CD   (lectura dudosa)
//                       corte e     (la cámara de entrada se "desenchufa" 15 s)
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { validarDigest } from './lib/digest.mjs';

const BOUNDARY = 'myboundary';
// JPEG mínimo válido (1×1 gris), para que el flujo traiga una imagen de verdad
const JPEG = Buffer.from(
  'ffd8ffe000104a46494600010100000100010000ffdb004300080606070605080707070909080a0c140d0c0b0b0c1912130f141d1a1f1e1d1a1c1c20242e2720222c231c1c2837292c30313434341f27393d38323c2e333432ffc0000b080001000101011100ffc4001f0000010501010101010100000000000000000102030405060708090a0bffc400b5100002010303020403050504040000017d01020300041105122131410613516107227114328191a1082342b1c11552d1f02433627282090a161718191a25262728292a3435363738393a434445464748494a535455565758595a636465666768696a737475767778797a838485868788898a92939495969798999aa2a3a4a5a6a7a8a9aab2b3b4b5b6b7b8b9bac2c3c4c5c6c7c8c9cad2d3d4d5d6d7d8d9dae1e2e3e4e5e6e7e8e9eaf1f2f3f4f5f6f7f8f9faffda0008010100003f00fbd3ffd9',
  'hex',
);

function parte(tipo, cuerpo) {
  const b = Buffer.isBuffer(cuerpo) ? cuerpo : Buffer.from(cuerpo);
  return Buffer.concat([Buffer.from(`--${BOUNDARY}\r\nContent-Type: ${tipo}\r\nContent-Length: ${b.length}\r\n\r\n`), b, Buffer.from('\r\n')]);
}

export function textoEvento({ patente, id, confianza = 92 }) {
  const ahora = Math.floor(Date.now() / 1000);
  return [
    'Events[0].EventBaseInfo.Code=TrafficJunction',
    'Events[0].EventBaseInfo.Action=Pulse',
    'Events[0].EventBaseInfo.Index=0',
    `Events[0].EventID=${id}`,
    `Events[0].GroupID=${id}`,
    'Events[0].CountInGroup=1',
    `Events[0].UTC=${ahora}`,
    'Events[0].Lane=1',
    `Events[0].TrafficCar.PlateNumber=${patente}`,
    'Events[0].TrafficCar.PlateColor=White',
    'Events[0].TrafficCar.VehicleColor=Gray',
    `Events[0].Object.Text=${patente}`,
    `Events[0].Object.Confidence=${confianza}`,
    'Events[0].Object.ObjectType=Plate',
    '',
  ].join('\r\n');
}

/**
 * @param o { nombre, puerto, usuario, clave, trozos: true para mandar los datos cortados en pedazos chicos (como la red real) }
 */
export function crearCamaraFalsa({ nombre = 'camara', puerto = 0, usuario = 'admin', clave = 'admin123', trozos = true, log = () => {} } = {}) {
  const realm = `Login to SIMULADOR-${nombre.toUpperCase()}`;
  const nonce = randomBytes(16).toString('hex');
  const clientes = new Set();
  let id = 1000;
  let apagadaHasta = 0;

  const escribir = (res, buf) => {
    if (!trozos) return res.write(buf);
    // Corta el envío en pedazos irregulares para ejercitar el lector del puente
    for (let i = 0; i < buf.length; ) {
      const n = 1 + Math.floor(Math.random() * 40);
      res.write(buf.subarray(i, i + n));
      i += n;
    }
  };

  const servidor = createServer((req, res) => {
    if (Date.now() < apagadaHasta) return req.socket.destroy();
    const url = new URL(req.url, 'http://x');
    if (!validarDigest({ header: req.headers.authorization, usuario, clave, metodo: req.method, realm, nonce })) {
      res.writeHead(401, { 'WWW-Authenticate': `Digest realm="${realm}", qop="auth", nonce="${nonce}", opaque="${randomBytes(8).toString('hex')}"` });
      return res.end();
    }
    if (url.pathname === '/cgi-bin/snapManager.cgi' && url.searchParams.get('action') === 'attachFileProc') {
      res.writeHead(200, { 'Content-Type': `multipart/x-mixed-replace; boundary=${BOUNDARY}`, Connection: 'close' });
      const seg = Number(url.searchParams.get('heartbeat') ?? 5);
      const latido = setInterval(() => escribir(res, parte('text/plain', 'Heartbeat')), seg * 1000);
      const cliente = { res, latido };
      clientes.add(cliente);
      log(`[${nombre}] puente conectado`);
      req.on('close', () => (clearInterval(latido), clientes.delete(cliente)));
      return;
    }
    res.writeHead(400, { 'Content-Type': 'text/plain' });
    res.end('Error\r\nBad Request!\r\n');
  });

  return {
    servidor,
    escuchar: () => new Promise((r) => servidor.listen(puerto, '127.0.0.1', () => r(servidor.address().port))),
    get conectados() {
      return clientes.size;
    },
    /** Simula un auto pasando. patente '' = auto sin patente */
    disparar(patente, opciones = {}) {
      const ev = textoEvento({ patente, id: ++id, ...opciones });
      for (const { res } of clientes) {
        escribir(res, parte('text/plain', ev));
        escribir(res, parte('image/jpeg', JPEG));
      }
      return clientes.size;
    },
    /** Simula que la cámara se desenchufa durante `ms` */
    cortar(ms) {
      apagadaHasta = Date.now() + ms;
      for (const c of clientes) (clearInterval(c.latido), c.res.socket?.destroy());
      clientes.clear();
    },
    cerrar: () => new Promise((r) => (servidor.closeAllConnections?.(), servidor.close(() => r()))),
  };
}

// ───────────────────────── uso por consola ─────────────────────────
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const camaras = {
    e: crearCamaraFalsa({ nombre: 'entrada', puerto: 8081, log: console.log }),
    s: crearCamaraFalsa({ nombre: 'salida', puerto: 8082, log: console.log }),
  };
  await camaras.e.escuchar();
  await camaras.s.escuchar();
  console.log('Cámaras simuladas: entrada → 127.0.0.1:8081 · salida → 127.0.0.1:8082 (usuario admin / clave admin123)');
  console.log('Comandos:  e AB123CD  ·  s AB123CD  ·  e (sin patente)  ·  corte e  ·  salir');
  const rl = createInterface({ input: process.stdin });
  rl.on('line', (linea) => {
    const [cmd, arg = ''] = linea.trim().split(/\s+/);
    if (cmd === 'salir') process.exit(0);
    if (cmd === 'corte' && camaras[arg]) {
      camaras[arg].cortar(15_000);
      return console.log(`Cámara ${arg === 'e' ? 'entrada' : 'salida'} desenchufada por 15 s`);
    }
    if (!camaras[cmd]) return console.log('Comando no reconocido');
    const n = camaras[cmd].disparar(arg.toUpperCase());
    console.log(n ? `→ ${cmd === 'e' ? 'ENTRADA' : 'SALIDA'} ${arg.toUpperCase() || '(sin patente)'}` : '(ningún puente conectado todavía)');
  });
}
