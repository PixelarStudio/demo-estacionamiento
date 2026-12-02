import type { AstroCookies } from 'astro';
import { and, eq, gt, lt } from 'drizzle-orm';
import { auditoria, sesiones, usuarios } from '../../db/schema';
import { db } from './db';
import { HASH_RELLENO, nuevoToken, sha256, verificarPassword } from './password';

export const COOKIE = 'estac_sesion';
const DIA = 86_400_000;
const DURACION = 30 * DIA; // se renueva sola mientras se use
const MAX_INTENTOS = 5;
const BLOQUEO = 10 * 60_000;

export interface Usuario {
  id: number;
  usuario: string;
  nombre: string;
  rol: 'admin' | 'operador';
}

export async function iniciarSesion(usuario: string, pass: string, userAgent: string | null) {
  const ahora = Date.now();
  const u = await db().query.usuarios.findFirst({ where: eq(usuarios.usuario, usuario.trim().toLowerCase()) });

  if (!u || !u.activo) {
    await verificarPassword(pass, HASH_RELLENO); // mismo tiempo de respuesta
    return { ok: false as const, error: 'Usuario o contraseña incorrectos.' };
  }
  if (u.bloqueadoHasta && u.bloqueadoHasta > ahora) {
    const min = Math.ceil((u.bloqueadoHasta - ahora) / 60_000);
    return { ok: false as const, error: `Demasiados intentos. Probá de nuevo en ${min} min.` };
  }
  if (!(await verificarPassword(pass, u.hashPassword))) {
    const intentos = u.intentosFallidos + 1;
    const bloquear = intentos >= MAX_INTENTOS;
    await db()
      .update(usuarios)
      .set({ intentosFallidos: bloquear ? 0 : intentos, bloqueadoHasta: bloquear ? ahora + BLOQUEO : null })
      .where(eq(usuarios.id, u.id));
    if (bloquear) await db().insert(auditoria).values({ usuarioId: u.id, accion: 'login_bloqueado', creadoEn: ahora });
    return { ok: false as const, error: 'Usuario o contraseña incorrectos.' };
  }

  const token = nuevoToken();
  await db().batch([
    db().update(usuarios).set({ intentosFallidos: 0, bloqueadoHasta: null }).where(eq(usuarios.id, u.id)),
    db().insert(sesiones).values({ id: sha256(token), usuarioId: u.id, expiraEn: ahora + DURACION, creadoEn: ahora, userAgent: userAgent?.slice(0, 200) }),
    db().delete(sesiones).where(lt(sesiones.expiraEn, ahora)),
  ]);
  return { ok: true as const, token, expira: ahora + DURACION };
}

export async function validarSesion(token: string | undefined): Promise<{ usuario: Usuario; renovar?: number } | null> {
  if (!token) return null;
  const ahora = Date.now();
  const id = sha256(token);
  const fila = await db()
    .select({ id: usuarios.id, usuario: usuarios.usuario, nombre: usuarios.nombre, rol: usuarios.rol, activo: usuarios.activo, expiraEn: sesiones.expiraEn })
    .from(sesiones)
    .innerJoin(usuarios, eq(usuarios.id, sesiones.usuarioId))
    .where(and(eq(sesiones.id, id), gt(sesiones.expiraEn, ahora)))
    .get();
  if (!fila || !fila.activo) return null;
  const { expiraEn, activo: _a, ...usuario } = fila;
  // Renovación deslizante: si quedan menos de 15 días, se extiende
  if (expiraEn - ahora < 15 * DIA) {
    const nueva = ahora + DURACION;
    await db().update(sesiones).set({ expiraEn: nueva }).where(eq(sesiones.id, id));
    return { usuario, renovar: nueva };
  }
  return { usuario };
}

export async function cerrarSesion(token: string | undefined) {
  if (token) await db().delete(sesiones).where(eq(sesiones.id, sha256(token)));
}

export function ponerCookie(cookies: AstroCookies, token: string, expira: number) {
  cookies.set(COOKIE, token, {
    httpOnly: true,
    secure: import.meta.env.PROD,
    sameSite: 'lax',
    path: '/',
    expires: new Date(expira),
  });
}

export function borrarCookie(cookies: AstroCookies) {
  cookies.delete(COOKIE, { path: '/' });
}
