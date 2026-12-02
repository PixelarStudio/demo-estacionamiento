import { randomBytes, scrypt, timingSafeEqual, createHash, type ScryptOptions } from 'node:crypto';

/** Contraseñas con scrypt (incluido en Node, sin dependencias nativas). */
const N = 2 ** 15, R = 8, P = 1, LARGO = 64;
const MAXMEM = 128 * N * R * 2;

function derivar(pass: string, sal: Buffer, n: number, r: number, p: number): Promise<Buffer> {
  const opts: ScryptOptions = { N: n, r, p, maxmem: MAXMEM };
  return new Promise((ok, mal) => scrypt(pass.normalize('NFKC'), sal, LARGO, opts, (e, k) => (e ? mal(e) : ok(k))));
}

export async function hashPassword(pass: string) {
  const sal = randomBytes(16);
  const k = await derivar(pass, sal, N, R, P);
  return `scrypt$${N}$${R}$${P}$${sal.toString('base64url')}$${k.toString('base64url')}`;
}

export async function verificarPassword(pass: string, guardado: string) {
  const [alg, n, r, p, sal, hash] = guardado.split('$');
  if (alg !== 'scrypt' || !sal || !hash) return false;
  const esperado = Buffer.from(hash, 'base64url');
  const k = await derivar(pass, Buffer.from(sal, 'base64url'), +n, +r, +p);
  return k.length === esperado.length && timingSafeEqual(k, esperado);
}

/** Hash de relleno para que "usuario inexistente" tarde lo mismo que "contraseña incorrecta". */
export const HASH_RELLENO = 'scrypt$32768$8$1$AAAAAAAAAAAAAAAAAAAAAA$' + 'A'.repeat(86);

export const nuevoToken = () => randomBytes(32).toString('base64url');
export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
