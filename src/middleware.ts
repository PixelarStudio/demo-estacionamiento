import { defineMiddleware } from 'astro:middleware';
import { COOKIE, ponerCookie, validarSesion } from './lib/server/auth';

const PUBLICAS = ['/login'];
const SOLO_ADMIN = ['/historial', '/ajustes'];

export const onRequest = defineMiddleware(async (ctx, next) => {
  const { pathname } = ctx.url;
  const esApiCamaras = pathname.startsWith('/api/camaras'); // se autentica con token propio
  const esAsset = pathname.startsWith('/_astro') || pathname.startsWith('/fonts') || /\.(svg|ico|png|webmanifest|txt)$/.test(pathname);

  ctx.locals.usuario = null;
  if (!esApiCamaras && !esAsset) {
    const token = ctx.cookies.get(COOKIE)?.value;
    const sesion = await validarSesion(token);
    if (sesion) {
      ctx.locals.usuario = sesion.usuario;
      if (sesion.renovar && token) ponerCookie(ctx.cookies, token, sesion.renovar);
    }
  }

  const esPagina = !esApiCamaras && !esAsset && !pathname.startsWith('/_actions') && !pathname.startsWith('/api');
  if (esPagina) {
    const u = ctx.locals.usuario;
    if (!u && !PUBLICAS.includes(pathname)) return ctx.redirect('/login', 302);
    if (u && pathname === '/login') return ctx.redirect('/', 302);
    if (u && u.rol !== 'admin' && SOLO_ADMIN.some((p) => pathname.startsWith(p))) return ctx.redirect('/', 302);
  }

  const res = await next();
  // Cabeceras de seguridad y privacidad
  res.headers.set('X-Content-Type-Options', 'nosniff');
  res.headers.set('X-Frame-Options', 'DENY');
  res.headers.set('Referrer-Policy', 'same-origin');
  res.headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (esPagina || pathname.startsWith('/_actions') || pathname.startsWith('/api')) res.headers.set('Cache-Control', 'no-store');
  return res;
});
