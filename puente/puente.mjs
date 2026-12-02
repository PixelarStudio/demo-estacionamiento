#!/usr/bin/env node
// Puente de la cabina: escucha las cámaras Dahua y manda cada patente al sistema.
//
//   node puente/puente.mjs                 → funciona normalmente (dejarlo siempre abierto)
//   node puente/puente.mjs probar          → verifica la conexión con cada cámara y con el sistema
//   node puente/puente.mjs --capturar      → además guarda el texto crudo que manda cada cámara (para diagnóstico)
//   node puente/puente.mjs --config otra.json
//
// Ver puente/README.md para la configuración.
import { randomUUID } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { escucharCamara } from './lib/camara.mjs';
import { Cola } from './lib/cola.mjs';
import { crearEnviador, enviarFoto, enviarLectura } from './lib/envio.mjs';

const aqui = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opcion = (n) => {
  const i = args.indexOf(n);
  return i >= 0 ? args[i + 1] : undefined;
};
const rutaConfig = resolve(opcion('--config') ?? join(aqui, 'config.json'));

function cargarConfig() {
  if (!existsSync(rutaConfig)) {
    console.error(`No existe ${rutaConfig}. Copiá puente/config.ejemplo.json como puente/config.json y completalo.`);
    process.exit(1);
  }
  const c = JSON.parse(readFileSync(rutaConfig, 'utf8'));
  const errores = [];
  if (!/^https?:\/\//.test(c.sistema?.url ?? '')) errores.push('sistema.url debe empezar con https://');
  if ((c.sistema?.token ?? '').length < 24) errores.push('sistema.token debe ser el CAMERA_TOKEN del sistema (24+ caracteres)');
  if (!Array.isArray(c.camaras) || c.camaras.length === 0) errores.push('falta la lista "camaras"');
  for (const cam of c.camaras ?? []) {
    if (!['entrada', 'salida'].includes(cam.nombre)) errores.push(`cámara con nombre "${cam.nombre}": debe ser "entrada" o "salida"`);
    if (!cam.host) errores.push(`cámara ${cam.nombre}: falta host (IP de la cámara)`);
    if (!cam.usuario || !cam.clave) errores.push(`cámara ${cam.nombre}: falta usuario o clave`);
  }
  if (errores.length) {
    console.error('Configuración incompleta:\n  - ' + errores.join('\n  - '));
    process.exit(1);
  }
  const base = dirname(rutaConfig);
  return {
    ...c,
    carpetaDatos: resolve(base, c.carpetaDatos ?? 'datos'),
    diasFotos: c.diasFotos ?? 30,
  };
}

const config = cargarConfig();
mkdirSync(config.carpetaDatos, { recursive: true });
const archivoLog = join(config.carpetaDatos, 'puente.log');

function log(nivel, texto) {
  const linea = `${new Date().toLocaleString('es-AR')}  ${nivel.padEnd(6)} ${texto}`;
  console.log(linea);
  try {
    appendFileSync(archivoLog, linea + '\n');
  } catch {}
}

// ───────────────────────── probar ─────────────────────────
if (args[0] === 'probar') {
  let ok = true;
  // 1) Sistema: se manda un pedido vacío; si la clave es correcta responde "Datos inválidos" (400) sin registrar nada
  const r = await enviarLectura(config.sistema, {});
  if (r.tipo === 'rechazado') log('ok', `Sistema ${config.sistema.url}: conectado y la clave del puente es correcta`);
  else {
    ok = false;
    log('ERROR', `Sistema ${config.sistema.url}: ${r.detalle ?? 'respuesta inesperada'}`);
  }
  // 2) Cámaras: se espera la conexión y un primer latido
  for (const cam of config.camaras) {
    const ctrl = new AbortController();
    const resultado = await new Promise((fin) => {
      const limite = setTimeout(() => fin({ ok: false, detalle: 'sin respuesta en 20 s (¿IP o puerto incorrectos? ¿está en la misma red?)' }), 20_000);
      escucharCamara(cam, {
        signal: ctrl.signal,
        alLeer: () => {},
        alEstado: (estado, detalle) => {
          if (estado === 'conectada') (clearTimeout(limite), fin({ ok: true, detalle }));
          if (estado === 'error') (clearTimeout(limite), fin({ ok: false, detalle }));
        },
      });
    });
    ctrl.abort();
    if (!resultado.ok) ok = false;
    log(resultado.ok ? 'ok' : 'ERROR', `Cámara ${cam.nombre} (${cam.host}): ${resultado.ok ? 'conectada y enviando eventos' : resultado.detalle}`);
  }
  log(ok ? 'ok' : 'ERROR', ok ? 'Todo en orden.' : 'Hay problemas: revisar los puntos marcados con ERROR.');
  process.exit(ok ? 0 : 1);
}

// ───────────────────────── funcionamiento normal ─────────────────────────
const fin = new AbortController();
const cola = new Cola(join(config.carpetaDatos, 'cola.jsonl'));
const capturar = args.includes('--capturar');
const carpetaFotos = join(config.carpetaDatos, 'fotos');

/** El sistema pidió la foto de una lectura (patente no legible, salida dudosa): se sube para verla desde el celular. */
async function subirFoto(item) {
  const ruta = join(carpetaFotos, `${item.eventoId}.jpg`);
  // La foto llega de la cámara justo después del texto de la lectura: se la espera unos segundos
  for (let i = 0; i < 20 && !existsSync(ruta); i++) await new Promise((r) => setTimeout(r, 250));
  if (!existsSync(ruta)) return log('aviso', `${item.camara.toUpperCase()}: no llegó la foto de la lectura para revisar`);
  const ok = await enviarFoto(config.sistema, item.eventoId, readFileSync(ruta));
  log(ok ? 'ok' : 'aviso', ok ? `${item.camara.toUpperCase()}: foto subida para revisar la patente` : `${item.camara.toUpperCase()}: no se pudo subir la foto (queda guardada en la cabina)`);
}
const enviador = crearEnviador({ cola, sistema: config.sistema, log, signal: fin.signal, alPedirFoto: (item) => void subirFoto(item) });
if (config.guardarFotos !== false) mkdirSync(carpetaFotos, { recursive: true });

// Fotos locales: solo como respaldo para revisar lecturas dudosas; se borran solas pasado el plazo
function limpiarFotos() {
  if (!existsSync(carpetaFotos)) return;
  const limite = Date.now() - config.diasFotos * 86_400_000;
  for (const f of readdirSync(carpetaFotos)) {
    const ruta = join(carpetaFotos, f);
    try {
      if (statSync(ruta).mtimeMs < limite) unlinkSync(ruta);
    } catch {}
  }
}
limpiarFotos();
setInterval(limpiarFotos, 6 * 3600_000).unref();

log('inicio', `Puente iniciado · ${config.camaras.length} cámara(s) · sistema ${config.sistema.url}${cola.largo ? ` · ${cola.largo} lectura(s) pendientes de enviar` : ''}`);

for (const cam of config.camaras) {
  let ultimaLectura = null; // la foto llega justo después del texto del evento
  escucharCamara(cam, {
    signal: fin.signal,
    capturar: capturar ? join(config.carpetaDatos, `captura-${cam.nombre}.txt`) : null,
    alEstado: (estado, detalle) => {
      if (estado === 'conectada') log('ok', `Cámara ${cam.nombre}: conectada`);
      else if (estado === 'error' || estado === 'sin-latido') log('aviso', `Cámara ${cam.nombre}: ${detalle}`);
    },
    alLeer: (lectura) => {
      const item = {
        camara: cam.nombre,
        patente: lectura.patente || '?', // sin lectura: el sistema crea un ticket SIN PATENTE y pide la foto
        ...(lectura.confianza !== undefined && { confianza: lectura.confianza }),
        eventoId: `${cam.nombre}-${randomUUID()}`,
        ts: Date.now(),
      };
      cola.agregar(item); // primero a disco, después a internet
      ultimaLectura = item;
      log('lect.', `${cam.nombre.toUpperCase()} leyó ${lectura.patente || '(patente no legible)'}${lectura.confianza !== undefined ? ` · confianza ${Math.round(lectura.confianza * 100)}%` : ''}`);
      enviador.avisar();
    },
    alFoto: (jpeg) => {
      if (config.guardarFotos === false || !ultimaLectura || Date.now() - ultimaLectura.ts > 5000) return;
      try {
        writeFileSync(join(carpetaFotos, `${ultimaLectura.eventoId}.jpg`), jpeg);
      } catch {}
      ultimaLectura = null;
    },
  });
}
enviador.iniciar();

for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => (log('fin', 'Puente detenido'), fin.abort(), setTimeout(() => process.exit(0), 300)));
