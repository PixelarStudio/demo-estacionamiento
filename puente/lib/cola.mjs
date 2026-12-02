// Cola persistente de lecturas pendientes de enviar al sistema.
// Cada lectura se guarda en disco ANTES de intentar mandarla: si se corta internet o se apaga la PC,
// no se pierde. Al volver, se envían en orden con su hora real. El eventoId evita duplicados en el sistema.
import { appendFileSync, existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';

export class Cola {
  constructor(archivo) {
    this.archivo = archivo;
    this.items = [];
    if (existsSync(archivo)) {
      for (const linea of readFileSync(archivo, 'utf8').split('\n')) {
        if (!linea.trim()) continue;
        try {
          this.items.push(JSON.parse(linea));
        } catch {
          // una línea cortada por un apagón: se ignora
        }
      }
    }
  }

  get largo() {
    return this.items.length;
  }

  agregar(item) {
    this.items.push(item);
    appendFileSync(this.archivo, JSON.stringify(item) + '\n');
  }

  primero() {
    return this.items[0];
  }

  quitarPrimero() {
    this.items.shift();
    // Se reescribe en un archivo aparte y se reemplaza: así un corte a mitad no deja la cola rota
    const tmp = this.archivo + '.tmp';
    writeFileSync(tmp, this.items.map((i) => JSON.stringify(i) + '\n').join(''));
    renameSync(tmp, this.archivo);
  }
}
