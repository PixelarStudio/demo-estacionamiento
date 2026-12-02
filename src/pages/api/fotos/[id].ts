/** Foto de una lectura a revisar. Solo para usuarios con sesión (cabina, dueño). */
import type { APIRoute } from 'astro';
import { db } from '../../../lib/server/db';
import { obtenerFotoLectura } from '../../../lib/server/servicio';

export const GET: APIRoute = async ({ params, locals }) => {
  if (!locals.usuario) return new Response('No autorizado', { status: 401 });
  const id = params.id ?? '';
  if (!id || id.length > 100) return new Response('No encontrada', { status: 404 });
  const datos = await obtenerFotoLectura(db(), id);
  // Todavía no llegó (el puente la manda unos segundos después de la lectura) o ya se borró (30 días)
  if (!datos) return new Response('No encontrada', { status: 404 });
  return new Response(new Uint8Array(datos), { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=86400' } });
};
