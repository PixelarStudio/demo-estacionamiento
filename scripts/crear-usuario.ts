/**
 * Crea un usuario o le cambia la contraseña.
 *   npm run usuario -- --usuario ana --nombre "Ana" --rol operador --password "una-clave-larga"
 */
import { parseArgs } from 'node:util';
import { crearDb } from '../src/db';
import { crearUsuario } from '../src/db/semilla';

const { values: v } = parseArgs({
  options: { usuario: { type: 'string' }, nombre: { type: 'string' }, rol: { type: 'string', default: 'operador' }, password: { type: 'string' } },
});
if (!v.usuario || !v.password) throw new Error('Faltan --usuario y --password');
if (v.password.length < 8) throw new Error('La contraseña debe tener al menos 8 caracteres.');
if (v.rol !== 'admin' && v.rol !== 'operador') throw new Error('--rol debe ser admin u operador');

const db = crearDb(process.env.TURSO_DATABASE_URL, process.env.TURSO_AUTH_TOKEN);
await crearUsuario(db, { usuario: v.usuario, nombre: v.nombre || v.usuario, rol: v.rol, password: v.password });
console.log(`✔ Usuario "${v.usuario}" (${v.rol}) listo`);
