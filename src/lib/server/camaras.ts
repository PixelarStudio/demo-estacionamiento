import { CAMERA_TOKEN } from 'astro:env/server';
import { timingSafeEqual } from 'node:crypto';

/** El puente de la cabina se identifica con CAMERA_TOKEN (Authorization: Bearer ...). */
export function tokenCamaraValido(header: string | null) {
  if (!CAMERA_TOKEN || CAMERA_TOKEN.length < 24) return false;
  const recibido = Buffer.from((header ?? '').replace(/^Bearer\s+/i, ''));
  const esperado = Buffer.from(CAMERA_TOKEN);
  return recibido.length === esperado.length && timingSafeEqual(recibido, esperado);
}
