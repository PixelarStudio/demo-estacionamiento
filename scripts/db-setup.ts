/**
 * Crea/actualiza las tablas y carga los datos iniciales.
 *
 *   npm run db:setup            → tablas + configuración + tarifas (+ admin si hay SEED_ADMIN_*)
 *   npm run db:setup -- --demo  → además carga los datos de ejemplo genéricos (usuarios dueno/socio/playa, clave 1234)
 */
import { parseArgs } from 'node:util';
import { migrate } from 'drizzle-orm/libsql/migrator';
import { crearDb } from '../src/db';
import { crearUsuario, sembrarBase, sembrarDemo } from '../src/db/semilla';

const { values } = parseArgs({ options: { demo: { type: 'boolean', default: false } } });
const url = process.env.TURSO_DATABASE_URL;
const db = crearDb(url, process.env.TURSO_AUTH_TOKEN);

console.log(`Base: ${url ? url.replace(/\?.*$/, '') : 'file:local.db (local)'}`);
await migrate(db, { migrationsFolder: 'drizzle' });
console.log('✔ Tablas al día');
await sembrarBase(db);
console.log('✔ Configuración y tarifas');

const { SEED_ADMIN_USUARIO, SEED_ADMIN_PASSWORD, SEED_ADMIN_NOMBRE } = process.env;
if (SEED_ADMIN_USUARIO && SEED_ADMIN_PASSWORD) {
  if (SEED_ADMIN_PASSWORD.length < 8) throw new Error('SEED_ADMIN_PASSWORD debe tener al menos 8 caracteres.');
  await crearUsuario(db, { usuario: SEED_ADMIN_USUARIO, nombre: SEED_ADMIN_NOMBRE || SEED_ADMIN_USUARIO, rol: 'admin', password: SEED_ADMIN_PASSWORD });
  console.log(`✔ Administrador "${SEED_ADMIN_USUARIO}"`);
}

if (values.demo) {
  await sembrarDemo(db);
  console.log('✔ Datos de demo (usuarios dueno / socio / playa · clave 1234)');
}
