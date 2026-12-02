import type { AstroGlobal } from 'astro';
import { DEMO_MODE } from 'astro:env/server';
import { db } from './db';
import { obtenerPanel } from './servicio';

/** Foto inicial del panel para una página (el middleware ya garantizó la sesión). */
export async function cargarPanel(Astro: AstroGlobal) {
  const u = Astro.locals.usuario!;
  return obtenerPanel(db(), { nombre: u.nombre, rol: u.rol }, DEMO_MODE);
}
