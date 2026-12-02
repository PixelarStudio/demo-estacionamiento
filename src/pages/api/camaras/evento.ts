/**
 * Recibe las lecturas de patente de las cámaras LPR (vía el puente de la cabina).
 *
 *   POST /api/camaras/evento
 *   Authorization: Bearer <CAMERA_TOKEN>
 *   { "camara": "entrada" | "salida", "patente": "AB123CD", "confianza": 0.97,
 *     "fotoUrl": "https://...", "eventoId": "id-unico-del-puente", "ts": 1732800000000 }
 *
 * Responde con el resultado (ticket creado, salida liberada o alerta).
 * Si el puente reenvía el mismo eventoId, no se duplica.
 */
import type { APIRoute } from 'astro';
import { z } from 'astro/zod';
import { tokenCamaraValido as tokenValido } from '../../../lib/server/camaras';
import { db } from '../../../lib/server/db';
import { ErrorNegocio, procesarEventoCamara } from '../../../lib/server/servicio';

const Evento = z.object({
  camara: z.enum(['entrada', 'salida']),
  patente: z.string().min(1).max(12),
  confianza: z.number().min(0).max(1).optional(),
  fotoUrl: z.url({ protocol: /^https$/ }).max(500).optional(),
  eventoId: z.string().min(1).max(100).optional(),
  ts: z.number().int().positive().optional(),
});

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

export const POST: APIRoute = async ({ request }) => {
  if (!tokenValido(request.headers.get('authorization'))) return json({ error: 'No autorizado' }, 401);

  let datos: z.infer<typeof Evento>;
  try {
    datos = Evento.parse(await request.json());
  } catch {
    return json({ error: 'Datos inválidos' }, 400);
  }

  // Si el puente estuvo sin internet, manda la hora real de la lectura (se acepta hasta 24 h atrás)
  const ahora = Date.now();
  const ts = datos.ts && datos.ts <= ahora + 60_000 && datos.ts >= ahora - 86_400_000 ? datos.ts : ahora;

  try {
    const evento = await procesarEventoCamara(db(), {
      camara: datos.camara,
      patente: datos.patente,
      confianza: datos.confianza,
      fotoUrl: datos.fotoUrl,
      externoId: datos.eventoId,
      ahora: ts,
    });
    return json({ ok: true, evento });
  } catch (e) {
    if (e instanceof ErrorNegocio) return json({ error: e.message }, 409);
    console.error(e);
    return json({ error: 'Error interno' }, 500);
  }
};

export const ALL: APIRoute = () => json({ error: 'Método no permitido' }, 405);
