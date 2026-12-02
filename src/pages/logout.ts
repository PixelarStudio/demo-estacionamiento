import type { APIRoute } from 'astro';
import { borrarCookie, cerrarSesion, COOKIE } from '../lib/server/auth';

export const POST: APIRoute = async ({ cookies, redirect }) => {
  await cerrarSesion(cookies.get(COOKIE)?.value);
  borrarCookie(cookies);
  return redirect('/login', 303);
};

export const GET: APIRoute = ({ redirect }) => redirect('/', 302);
