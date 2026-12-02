/**
 * El puente sube la foto de una lectura que el sistema pidió revisar (patente no legible, salida dudosa).
 *
 *   POST /api/camaras/foto
 *   Authorization: Bearer <CAMERA_TOKEN>
 *   X-Evento-Id: <eventoId de la lectura>
 *   Content-Type: image/jpeg
 *   <bytes de la foto>
 *
 * Solo acepta fotos de lecturas que el sistema pidió (no se guarda una foto por cada auto).
 */
import type { APIRoute } from 'astro';
import { db } from '../../../lib/server/db';
import { tokenCamaraValido } from '../../../lib/server/camaras';
import { ErrorNegocio, guardarFotoLectura } from '../../../lib/server/servicio';

const MAX_BYTES = 1_500_000;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

export const POST: APIRoute = async ({ request }) => {
  if (!tokenCamaraValido(request.headers.get('authorization'))) return json({ error: 'No autorizado' }, 401);
  const externoId = request.headers.get('x-evento-id')?.trim() ?? '';
  if (!externoId || externoId.length > 100) return json({ error: 'Falta X-Evento-Id' }, 400);
  if (!/^image\/jpe?g$/i.test(request.headers.get('content-type') ?? '')) return json({ error: 'Solo fotos JPEG' }, 400);
  const jpeg = Buffer.from(await request.arrayBuffer());
  if (!jpeg.length || jpeg.length > MAX_BYTES) return json({ error: 'Foto vacía o demasiado grande' }, 400);
  // Un JPEG empieza con FF D8
  if (jpeg[0] !== 0xff || jpeg[1] !== 0xd8) return json({ error: 'El archivo no es un JPEG' }, 400);
  try {
    await guardarFotoLectura(db(), { externoId, jpeg });
    return json({ ok: true });
  } catch (e) {
    if (e instanceof ErrorNegocio) return json({ error: e.message }, 404);
    console.error(e);
    return json({ error: 'Error interno' }, 500);
  }
};

export const ALL: APIRoute = () => json({ error: 'Método no permitido' }, 405);
