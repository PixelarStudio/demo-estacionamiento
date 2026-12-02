import { TURSO_AUTH_TOKEN, TURSO_DATABASE_URL } from 'astro:env/server';
import { crearDb, type DB } from '../../db';

let instancia: DB | undefined;

/** Conexión única por proceso. El token de Turso vive solo en el servidor. */
export function db(): DB {
  instancia ??= crearDb(TURSO_DATABASE_URL, TURSO_AUTH_TOKEN);
  return instancia;
}
