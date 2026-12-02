import { createClient } from '@libsql/client';
import { drizzle } from 'drizzle-orm/libsql';
import * as schema from './schema';

/** Crea la conexión. Sin URL usa el archivo local ./local.db (desarrollo). */
export function crearDb(url?: string, authToken?: string) {
  const client = createClient({ url: url || 'file:local.db', authToken: authToken || undefined });
  return drizzle(client, { schema });
}

export type DB = ReturnType<typeof crearDb>;
export { schema };
