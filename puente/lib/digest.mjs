// Autenticación HTTP Digest (RFC 7616, MD5 + qop=auth), la que usan por defecto las cámaras Dahua.
import { createHash, randomBytes } from 'node:crypto';

const md5 = (s) => createHash('md5').update(s).digest('hex');

/** Lee los parámetros de un encabezado `WWW-Authenticate: Digest ...` */
export function leerDesafio(header) {
  if (!header || !/^Digest\s/i.test(header)) return null;
  const params = {};
  for (const m of header.slice(7).matchAll(/(\w+)=(?:"([^"]*)"|([^\s,]+))/g)) params[m[1].toLowerCase()] = m[2] ?? m[3];
  return params;
}

/** Arma el encabezado `Authorization` para un desafío Digest. */
export function respuestaDigest({ desafio, usuario, clave, metodo, uri, nc = 1, cnonce = randomBytes(8).toString('hex') }) {
  const { realm, nonce, opaque } = desafio;
  const qop = desafio.qop?.split(',').map((q) => q.trim()).includes('auth') ? 'auth' : undefined;
  const ha1 = md5(`${usuario}:${realm}:${clave}`);
  const ha2 = md5(`${metodo}:${uri}`);
  const ncHex = nc.toString(16).padStart(8, '0');
  const response = qop ? md5(`${ha1}:${nonce}:${ncHex}:${cnonce}:${qop}:${ha2}`) : md5(`${ha1}:${nonce}:${ha2}`);
  const partes = [`username="${usuario}"`, `realm="${realm}"`, `nonce="${nonce}"`, `uri="${uri}"`, `response="${response}"`, 'algorithm=MD5'];
  if (qop) partes.push(`qop=${qop}`, `nc=${ncHex}`, `cnonce="${cnonce}"`);
  if (opaque) partes.push(`opaque="${opaque}"`);
  return `Digest ${partes.join(', ')}`;
}

/** Valida del lado servidor (lo usa la cámara falsa para comportarse como una real). */
export function validarDigest({ header, usuario, clave, metodo, realm, nonce }) {
  const p = leerDesafio(header);
  if (!p || p.username !== usuario || p.realm !== realm || p.nonce !== nonce) return false;
  const ha1 = md5(`${usuario}:${realm}:${clave}`);
  const ha2 = md5(`${metodo}:${p.uri}`);
  const esperado = p.qop ? md5(`${ha1}:${nonce}:${p.nc}:${p.cnonce}:${p.qop}:${ha2}`) : md5(`${ha1}:${nonce}:${ha2}`);
  return esperado === p.response;
}

/**
 * fetch con Digest: primer pedido sin credenciales, y si la cámara responde 401 se repite con la respuesta al desafío.
 * Si la cámara acepta Basic (algunas lo tienen habilitado), también funciona.
 */
export async function fetchDigest(url, { usuario, clave, metodo = 'GET', signal } = {}) {
  const u = new URL(url);
  const uri = u.pathname + u.search;
  const primero = await fetch(u, { method: metodo, signal });
  if (primero.status !== 401) return primero;
  await primero.body?.cancel();
  const header = primero.headers.get('www-authenticate') ?? '';
  const desafio = leerDesafio(header);
  const authorization = desafio
    ? respuestaDigest({ desafio, usuario, clave, metodo, uri })
    : /^Basic/i.test(header)
      ? 'Basic ' + Buffer.from(`${usuario}:${clave}`).toString('base64')
      : null;
  if (!authorization) return primero;
  return fetch(u, { method: metodo, headers: { Authorization: authorization }, signal });
}
