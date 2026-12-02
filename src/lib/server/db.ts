import { TURSO_AUTH_TOKEN, TURSO_DATABASE_URL } from 'astro:env/server';
import { createClient } from '@libsql/client/web';
import { drizzle } from 'drizzle-orm/libsql/web';
import * as schema from '../../db/schema';
import type { DB } from '../../db'; // solo el tipo: no importa el cliente de Node

// En Vercel se usa el cliente web de Turso (HTTP, sin binarios nativos): el cliente de Node carga
// un módulo nativo que Vercel no siempre incluye en la función y hace fallar todas las páginas.
// El archivo ./local.db queda solo para desarrollo; en producción ese código ni se compila.
const esArchivo = !TURSO_DATABASE_URL || TURSO_DATABASE_URL.startsWith('file:');
const local = import.meta.env.DEV && esArchivo ? await import('../../db') : null;

let instancia: DB | undefined;

/** Conexión única por proceso. El token de Turso vive solo en el servidor. */
export function db(): DB {
  if (instancia) return instancia;
  if (local) return (instancia = local.crearDb(TURSO_DATABASE_URL));
  if (!TURSO_DATABASE_URL) throw new Error('Falta TURSO_DATABASE_URL en las variables de entorno');
  instancia = drizzle(createClient({ url: TURSO_DATABASE_URL, authToken: TURSO_AUTH_TOKEN || undefined }), { schema }) as unknown as DB;
  return instancia;
}
