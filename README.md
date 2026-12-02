# Demo-Estacionamiento

Sistema web para gestionar una playa de estacionamiento desde el celular, la tablet o la PC de la cabina.

- **Ingreso por patente** con N° de ticket correlativo y ticket térmico de 80 mm con código de barras (Code39).
- **Cobro automático** por fracción: primera hora, fracciones, tolerancia y tope de estadía configurables.
- **Pago a pie**: el cliente paga en la cabina y tiene unos minutos para salir. Si no sale a tiempo, aparece una alerta.
- **Caja**: apertura con saldo inicial, cobros por medio de pago, gastos, retiros y cierre con arqueo.
- **Roles**: los administradores cambian tarifas y ven el historial. Los operadores ingresan, cobran y manejan la caja.
- **Cámaras LPR** (Dahua / Hikvision): API para que las cámaras registren ingresos y salidas solas.
- Ocupación en vivo, historial de facturación por rango de fechas, tema claro y oscuro, y app instalable (PWA).

Proyecto de [Studio Pixelar](https://github.com/PixelarStudio). Los datos de la demo son genéricos.

## Stack

| Herramienta | Uso |
| --- | --- |
| [Astro 7](https://astro.build) | Páginas renderizadas en el servidor, middleware de sesión y Actions con validación (Zod) |
| React 19 (islas) + TypeScript | Pantallas interactivas: cobro en vivo, hojas modales y caja |
| [Turso](https://turso.tech) (libSQL) + Drizzle ORM | Base de datos con migraciones versionadas |
| Tailwind CSS 4 | Diseño responsive pensado primero para el celular |
| Vitest | Pruebas de la regla de cobro (contra cobros reales) y del circuito completo |
| Vercel | Hosting |

## Empezar en local

```bash
npm install
cp .env.example .env        # DEMO_MODE=true para la demo
npm run db:demo             # crea ./local.db con datos de ejemplo
npm run dev                 # http://localhost:4321
```

Usuarios de la demo (clave `1234`): `dueno` y `socio` (administradores), `playa` (operador).

| Script | Para qué |
| --- | --- |
| `npm run dev` | Servidor de desarrollo |
| `npm run build` | Compila para producción |
| `npm test` | Pruebas |
| `npm run check` | Verificación de tipos |
| `npm run db:generate` | Genera una migración nueva después de cambiar `src/db/schema.ts` |
| `npm run db:setup` | Aplica migraciones y carga la configuración inicial (y el admin si está `SEED_ADMIN_*`) |
| `npm run db:demo` | Igual que el anterior y además carga los datos de ejemplo (borra la operación) |
| `npm run usuario -- --usuario ana --nombre "Ana" --rol operador --password "..."` | Crea un usuario o le cambia la clave |

## Publicar en Vercel con Turso

1. Crear la base en Turso (conviene la región de São Paulo si está disponible):

   ```bash
   turso db create demo-estacionamiento
   turso db show demo-estacionamiento --url
   turso db tokens create demo-estacionamiento
   ```

2. Cargar las tablas y los datos desde tu PC, con `TURSO_DATABASE_URL` y `TURSO_AUTH_TOKEN` en el `.env`:

   ```bash
   npm run db:demo            # demo
   # o, para un cliente:  SEED_ADMIN_* en el .env  →  npm run db:setup
   ```

3. En Vercel: **Add New → Project →** importar el repo. El framework se detecta solo (Astro).
4. En **Settings → Environment Variables** cargar `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`, `DEMO_MODE` y, si hay cámaras, `CAMERA_TOKEN`.
5. En **Settings → Functions → Region**, elegir **São Paulo (gru1)** para que la respuesta sea rápida desde Argentina.

## Cámaras LPR

Las cámaras leen la patente y un **puente local** (un servicio chico en la PC de la cabina) manda cada lectura a la API. Así las cámaras no quedan expuestas a internet y, si se corta la conexión, las lecturas esperan en cola.

```http
POST /api/camaras/evento
Authorization: Bearer <CAMERA_TOKEN>
Content-Type: application/json

{ "camara": "entrada", "patente": "AB123CD", "confianza": 0.97,
  "eventoId": "id-unico", "ts": 1732800000000, "fotoUrl": "https://..." }
```

- **Entrada**: crea el ticket. Si el mismo auto se lee dos veces seguidas, la segunda lectura se ignora.
- **Salida**: si el ticket está pagado y dentro del tiempo, se cierra solo. Si no pagó, salió fuera de tiempo o no tenía ticket, se genera una alerta en el panel.
- Si el puente reenvía el mismo `eventoId`, la lectura no se duplica. `ts` permite cargar la hora real de lecturas que quedaron en cola.

Con `DEMO_MODE=true`, la pantalla **Cámaras** trae un simulador para probar todo esto sin hardware.

## Impresión

Los tickets están diseñados para papel térmico de 80 mm (área útil de 72 mm). Se imprimen desde el navegador con `window.print()`. En la PC de la cabina, Chrome o Edge abiertos con `--kiosk-printing` imprimen directo, sin mostrar el diálogo. Para imprimir desde el celular hace falta una impresora con Bluetooth o red, o el puente de la cabina.

## Seguridad y privacidad

- Contraseñas con **scrypt**. Bloqueo de 10 min después de 5 intentos fallidos. Ante un usuario inexistente, la respuesta tarda lo mismo que ante una contraseña incorrecta.
- Sesión en cookie `httpOnly` + `SameSite=Lax` (`Secure` en producción). En la base solo se guarda el **hash** del token.
- Todos los importes se calculan en el servidor. El navegador nunca define cuánto se cobra.
- El token de Turso y el de las cámaras viven solo en el servidor (`astro:env`, `access: secret`).
- Protección CSRF (`checkOrigin`), cabeceras `X-Frame-Options`, `nosniff`, `no-store` y `noindex`.
- Auditoría de anulaciones, cierres de caja y cambios de tarifas.
- Los datos de cada cliente (nombre, dirección y teléfono del negocio) se cargan en **Ajustes** y quedan en su base, nunca en el código.

## Estructura

```text
src/
  actions/        Acciones del panel (validación + permisos)
  components/     Islas de React (vistas, hojas, tickets impresos, store)
  db/             Esquema Drizzle, conexión y datos iniciales
  layouts/        Layout con barra lateral (PC/tablet) y barra inferior (celular)
  lib/            Regla de cobro, patentes, formatos (hora de Argentina) y tipos
  lib/server/     Autenticación, servicio del negocio y conexión
  pages/          Rutas: panel, login, logout y API de cámaras
drizzle/          Migraciones SQL
scripts/          Configuración de la base y alta de usuarios
```
