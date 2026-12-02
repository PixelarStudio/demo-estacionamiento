# Puente de cámaras (cabina)

Programa que corre en la PC de la cabina. Escucha las cámaras lectoras de patentes Dahua y manda cada lectura al sistema.

```
Cámara entrada ─┐  red local            internet (HTTPS + clave)
                ├──────────► PUENTE ──────────────────────────► /api/camaras/evento ─► ticket / salida / alerta
Cámara salida ──┘   (PoE)    cola en disco si se corta internet
```

- La cámara hace el reconocimiento de la patente. El puente no procesa video, solo recibe el texto del evento y la foto.
- Cada lectura se guarda en disco (`datos/cola.jsonl`) **antes** de mandarse. Si se corta internet, se envía al volver, en orden y con la hora real de la lectura. El sistema acepta hasta 24 h de atraso.
- Si la cámara se desconecta, o pasan 3 latidos sin datos, el puente se reconecta solo.
- Un auto sin patente o con lectura ilegible llega igual al sistema, que lo marca como **Lectura dudosa · Cargar a mano**.
- Requisito: Node.js 22 o más nuevo. No usa dependencias.

## 1. Probarlo sin cámaras (simulacro)

```bash
npm run test:puente            # pruebas automáticas, incluido el corte de internet y la cámara desenchufada
npm run puente:camara-falsa    # dos cámaras Dahua simuladas en 127.0.0.1:8081 (entrada) y :8082 (salida)
```

Con las cámaras falsas abiertas, en otra terminal:

1. Levantar el sistema con un `CAMERA_TOKEN` en el `.env` (`npm run dev`).
2. Copiar `config.ejemplo.json` como `config.json`. Poner `url: "http://localhost:4321"`, el mismo token, `host: "127.0.0.1"`, puertos 8081 y 8082, usuario `admin` y clave `admin123`.
3. Ejecutar `npm run puente`.
4. En la consola de las cámaras falsas, escribir `e AB123CD`, `s AB123CD`, `e` (sin patente) o `corte e`.

## 2. Configurar la cámara Dahua (interfaz web de la cámara)

> Pasos según la documentación de Dahua para la línea ITC. Los nombres exactos de los menús pueden cambiar con el firmware: **verificar con la cámara real**.

1. **Red:** dar a cada cámara una IP fija en la red de la cabina, por ejemplo `192.168.1.108` para la entrada y `.109` para la salida. Hay que cambiar la clave de fábrica.
2. **Usuario para el puente:** en *Sistema › Cuenta*, crear el usuario `puente` con permisos solo de visualización y eventos. No usar `admin`.
3. **Región de patentes:** en *Snapshot › Plate Algorithm* (o similar), elegir Argentina o Latinoamérica. Hay que confirmar que lea las Mercosur (`AB 123 CD`) y las viejas (`ABC 123`).
4. **Zoom y foco:** en *Live › Zoom & Focus*, encuadrar el carril de modo que la patente ocupe aproximadamente el 15–20 % del ancho. La distancia de captura es de 3 a 8 m.
5. **Regla de captura:** en *Rule Config*, dibujar la línea de disparo sobre el carril, con el sentido de A hacia B cuando el auto se acerca. Excluir zonas con autos estacionados.
6. **Autos sin patente:** activar *Capture Unlicensed Vehicles* si existe. Así el puente recibe el evento con la patente vacía y el sistema avisa.
7. **Probar de noche:** con el infrarrojo, la lectura cambia. Hay que ajustar la exposición si hace falta.

## 3. Instalar en la PC de la cabina

1. Instalar Node.js LTS y copiar la carpeta `puente/`.
2. Crear `puente/config.json` a partir de `config.ejemplo.json` con la URL del sistema, el `CAMERA_TOKEN` y las IP y claves de las cámaras. **Este archivo tiene claves: no se sube al repositorio** (está en `.gitignore`).
3. Ejecutar `node puente/puente.mjs probar`. Tiene que decir **Todo en orden**.
4. Dejarlo corriendo siempre. Se puede usar el Programador de tareas de Windows: *al iniciar sesión*, `node C:\...\puente\puente.mjs`, con reinicio si falla. La PC no debe suspenderse.

## 4. Diagnóstico con la cámara real

```bash
node puente/puente.mjs --capturar
```

Guarda en `datos/captura-entrada.txt` y `datos/captura-salida.txt` el texto exacto que manda cada cámara. Si el firmware usa otros nombres de campo para la patente, se ven ahí y se agregan en `lib/dahua.mjs` (`CAMPOS_PATENTE`).

Archivos en `datos/`:

| Archivo | Qué es |
|---|---|
| `puente.log` | Registro de todo: lecturas, envíos, cortes y reconexiones |
| `cola.jsonl` | Lecturas pendientes de enviar (vacío si todo está al día) |
| `fotos/` | Foto de cada lectura, como respaldo local. Se borran solas a los 30 días (`diasFotos`) |

## Pendiente (antes de la instalación real)

- **Probar con una cámara real del modelo elegido.** Hoy el formato está tomado de la documentación de Dahua y probado con la cámara simulada.

## Lecturas a revisar (hecho)

- **Patente no legible o auto sin patente:** el sistema crea igual el ticket, con la hora de la cámara y N° propio ("SIN PATENTE"), y lo deja marcado para corregir la patente.
- **Foto:** cuando una lectura hay que revisarla (patente no legible, salida que no coincide), el sistema responde `pedirFoto` y el puente sube esa foto a `POST /api/camaras/foto`. Así se ve desde el celular. Las demás fotos quedan solo en la cabina (no se sube una por auto). En el sistema se borran a los 30 días.
- **Salida con patente parecida** (O/0, B/8, un carácter ilegible): el sistema sugiere el auto de la playa para que la cabina lo confirme.
