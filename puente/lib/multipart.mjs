// Lector incremental de `multipart/x-mixed-replace`: la cámara manda un flujo sin fin de partes
// (texto con el evento, JPEG con la foto, "Heartbeat"). Los pedazos de red pueden cortar una parte
// en cualquier byte, así que se acumula hasta tener la parte completa.

const CRLF = Buffer.from('\r\n');
const FIN_ENCABEZADOS = Buffer.from('\r\n\r\n');

export function boundaryDe(contentType) {
  const m = /boundary=("?)([^";]+)\1/i.exec(contentType ?? '');
  return m ? m[2] : null;
}

export class LectorMultipart {
  /** @param {string} boundary  @param {(parte: {tipo: string, cuerpo: Buffer}) => void} alRecibir */
  constructor(boundary, alRecibir) {
    this.marca = Buffer.from('--' + boundary.replace(/^--/, ''));
    this.alRecibir = alRecibir;
    this.buf = Buffer.alloc(0);
  }

  empujar(trozo) {
    this.buf = this.buf.length ? Buffer.concat([this.buf, trozo]) : Buffer.from(trozo);
    for (;;) {
      const ini = this.buf.indexOf(this.marca);
      if (ini < 0) {
        // Basura sin marca (no debería pasar): se descarta salvo la cola, que podría ser media marca
        if (this.buf.length > this.marca.length) this.buf = this.buf.subarray(this.buf.length - this.marca.length);
        return;
      }
      const finEnc = this.buf.indexOf(FIN_ENCABEZADOS, ini);
      if (finEnc < 0) return; // faltan encabezados
      const encabezados = {};
      for (const linea of this.buf.subarray(ini + this.marca.length, finEnc).toString('latin1').split('\r\n')) {
        const i = linea.indexOf(':');
        if (i > 0) encabezados[linea.slice(0, i).trim().toLowerCase()] = linea.slice(i + 1).trim();
      }
      const desde = finEnc + FIN_ENCABEZADOS.length;
      const largo = Number.parseInt(encabezados['content-length'] ?? '', 10);
      let hasta;
      let siguiente;
      if (Number.isFinite(largo) && largo >= 0) {
        if (this.buf.length < desde + largo) return; // cuerpo incompleto
        hasta = desde + largo;
        siguiente = hasta;
      } else {
        // Sin Content-Length: la parte termina donde empieza la próxima marca
        const prox = this.buf.indexOf(this.marca, desde);
        if (prox < 0) return;
        hasta = prox;
        siguiente = prox;
      }
      let cuerpo = this.buf.subarray(desde, hasta);
      if (!Number.isFinite(largo) && cuerpo.subarray(-2).equals(CRLF)) cuerpo = cuerpo.subarray(0, -2);
      this.buf = this.buf.subarray(siguiente);
      this.alRecibir({ tipo: (encabezados['content-type'] ?? '').toLowerCase(), cuerpo: Buffer.from(cuerpo) });
    }
  }
}
