// Envía al sistema las lecturas guardadas en la cola, en orden, reintentando si no hay conexión.

const esperar = (ms, signal) =>
  new Promise((r) => {
    const t = setTimeout(r, ms);
    signal?.addEventListener('abort', () => (clearTimeout(t), r()), { once: true });
  });

/** Un intento de envío. Devuelve { tipo: 'ok'|'rechazado'|'reintentar', ... } */
export async function enviarLectura(sistema, item, { signal } = {}) {
  const url = sistema.url.replace(/\/$/, '') + '/api/camaras/evento';
  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sistema.token}` },
      body: JSON.stringify(item),
      signal: signal ?? AbortSignal.timeout(15_000),
    });
  } catch (e) {
    return { tipo: 'reintentar', detalle: `sin conexión con el sistema (${e.cause?.code ?? e.name})` };
  }
  const cuerpo = await res.json().catch(() => ({}));
  if (res.ok) return { tipo: 'ok', evento: cuerpo.evento };
  // Token mal configurado: no se descarta nada, se espera a que lo corrijan
  if (res.status === 401) return { tipo: 'reintentar', detalle: 'el sistema rechazó la clave del puente (CAMERA_TOKEN)', grave: true };
  // Datos que el sistema nunca va a aceptar: se descartan para no trabar la cola
  if (res.status === 400 || res.status === 409) return { tipo: 'rechazado', detalle: cuerpo.error ?? `error ${res.status}` };
  return { tipo: 'reintentar', detalle: `el sistema respondió ${res.status}` };
}

/**
 * Sube la foto de una lectura que el sistema pidió revisar (patente no legible, salida dudosa).
 * Devuelve true si el sistema la guardó.
 */
export async function enviarFoto(sistema, eventoId, jpeg) {
  try {
    const res = await fetch(sistema.url.replace(/\/$/, '') + '/api/camaras/foto', {
      method: 'POST',
      headers: { 'Content-Type': 'image/jpeg', 'X-Evento-Id': eventoId, Authorization: `Bearer ${sistema.token}` },
      body: jpeg,
      signal: AbortSignal.timeout(20_000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Vacía la cola mientras haya conexión. Se despierta con `avisar()` cuando llega una lectura nueva.
 * `alPedirFoto(item)`: el sistema pidió la foto de esa lectura para revisarla.
 */
export function crearEnviador({ cola, sistema, log, signal, alPedirFoto }) {
  let despertar = () => {};
  let espera = 1000;

  async function bucle() {
    while (!signal?.aborted) {
      const item = cola.primero();
      if (!item) {
        await new Promise((r) => {
          despertar = r;
          signal?.addEventListener('abort', r, { once: true });
        });
        continue;
      }
      const r = await enviarLectura(sistema, item);
      if (r.tipo === 'ok') {
        cola.quitarPrimero();
        espera = 1000;
        const ev = r.evento ?? {};
        const demora = Date.now() - item.ts > 60_000 ? ` (leída a las ${new Date(item.ts).toLocaleTimeString('es-AR')}, enviada al volver la conexión)` : '';
        log(ev.alerta ? 'ALERTA' : 'ok', `${item.camara.toUpperCase()} ${item.patente || '(sin lectura)'} → ${ev.mensaje ?? 'recibida'}${ev.duplicado ? ' [ya estaba registrada]' : ''}${demora}`);
        if (ev.pedirFoto) alPedirFoto?.(item);
      } else if (r.tipo === 'rechazado') {
        cola.quitarPrimero();
        log('ALERTA', `${item.camara.toUpperCase()} ${item.patente} rechazada por el sistema: ${r.detalle}`);
      } else {
        log(r.grave ? 'ERROR' : 'aviso', `${r.detalle}. ${cola.largo} lectura(s) guardadas; reintento en ${espera / 1000} s`);
        await esperar(espera, signal);
        espera = Math.min(espera * 2, 30_000);
      }
    }
  }

  return { iniciar: bucle, avisar: () => despertar() };
}
