// Conexión permanente a una cámara Dahua: se suscribe a los eventos de patente y avisa cada lectura.
// Si la cámara se apaga, se desconecta o deja de mandar "Heartbeat", se reconecta sola.
import { createWriteStream } from 'node:fs';
import { fetchDigest } from './digest.mjs';
import { boundaryDe, LectorMultipart } from './multipart.mjs';
import { esHeartbeat, leerEventos } from './dahua.mjs';

const esperar = (ms, signal) =>
  new Promise((r) => {
    const t = setTimeout(r, ms);
    signal?.addEventListener('abort', () => (clearTimeout(t), r()), { once: true });
  });

export function urlEventos(cam) {
  const base = `${cam.https ? 'https' : 'http'}://${cam.host}:${cam.puerto ?? 80}`;
  const eventos = (cam.eventos ?? ['TrafficJunction']).join(',');
  const latido = cam.latidoSeg ?? 5;
  return `${base}/cgi-bin/snapManager.cgi?action=attachFileProc&channel=${cam.canal ?? 1}&heartbeat=${latido}&Flags[0]=Event&Events=[${eventos}]`;
}

/**
 * @param cam      { nombre: 'entrada'|'salida', host, puerto, usuario, clave, canal, latidoSeg, eventos }
 * @param opciones { alLeer(lectura), alFoto(jpeg), alEstado(estado, detalle), capturar: ruta|null, signal }
 */
export async function escucharCamara(cam, { alLeer, alFoto, alEstado, capturar, signal }) {
  const latidoMs = (cam.latidoSeg ?? 5) * 1000;
  let espera = 1000;
  const archivoCaptura = capturar ? createWriteStream(capturar, { flags: 'a' }) : null;

  while (!signal?.aborted) {
    const ctrl = new AbortController();
    const cortar = () => ctrl.abort();
    signal?.addEventListener('abort', cortar, { once: true });
    let vigia;
    try {
      alEstado('conectando', `${cam.host}:${cam.puerto ?? 80}`);
      const res = await fetchDigest(urlEventos(cam), { usuario: cam.usuario, clave: cam.clave, signal: ctrl.signal });
      if (res.status === 401) throw new Error('Usuario o clave de la cámara incorrectos (401)');
      if (!res.ok) throw new Error(`La cámara respondió ${res.status}`);
      const boundary = boundaryDe(res.headers.get('content-type')) ?? 'myboundary';
      alEstado('conectada', `boundary=${boundary}`);
      espera = 1000;

      // Si pasan 3 latidos sin recibir nada, la conexión quedó colgada: se corta y se reconecta
      let ultimo = Date.now();
      vigia = setInterval(() => {
        if (Date.now() - ultimo > latidoMs * 3) {
          alEstado('sin-latido', `${Math.round((Date.now() - ultimo) / 1000)} s sin datos`);
          ctrl.abort();
        }
      }, latidoMs);

      const lector = new LectorMultipart(boundary, ({ tipo, cuerpo }) => {
        ultimo = Date.now();
        if (tipo.startsWith('image/')) return alFoto?.(cuerpo);
        const texto = cuerpo.toString('utf8');
        if (esHeartbeat(texto)) return;
        archivoCaptura?.write(`\n===== ${new Date().toISOString()} · ${cam.nombre} · ${tipo}\n${texto}\n`);
        for (const lectura of leerEventos(texto)) alLeer(lectura);
      });
      for await (const trozo of res.body) {
        ultimo = Date.now();
        lector.empujar(trozo);
      }
      throw new Error('La cámara cerró la conexión');
    } catch (e) {
      if (signal?.aborted) break;
      alEstado('error', e.name === 'AbortError' ? 'conexión cortada' : (e.cause?.code ?? e.message));
    } finally {
      clearInterval(vigia);
      signal?.removeEventListener('abort', cortar);
    }
    alEstado('reintento', `en ${espera / 1000} s`);
    await esperar(espera, signal);
    espera = Math.min(espera * 2, 30_000);
  }
  archivoCaptura?.end();
}
