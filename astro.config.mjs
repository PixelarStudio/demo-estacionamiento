// @ts-check
import { defineConfig, envField } from 'astro/config';
import react from '@astrojs/react';
import tailwindcss from '@tailwindcss/vite';
import vercel from '@astrojs/vercel';

// https://astro.build/config
export default defineConfig({
  // Todo se renderiza en el servidor: hay login y datos privados en cada página.
  output: 'server',
  adapter: vercel({ maxDuration: 15 }),
  integrations: [react()],
  vite: { plugins: [tailwindcss()] },
  security: { checkOrigin: true },
  devToolbar: { enabled: false },
  env: {
    schema: {
      // Turso (en local, si no se define, se usa el archivo ./local.db)
      TURSO_DATABASE_URL: envField.string({ context: 'server', access: 'secret', optional: true }),
      TURSO_AUTH_TOKEN: envField.string({ context: 'server', access: 'secret', optional: true }),
      // Token que usa el puente de la cabina para mandar lecturas de las cámaras LPR
      CAMERA_TOKEN: envField.string({ context: 'server', access: 'secret', optional: true }),
      // Modo demo: muestra usuarios de prueba, simulador de cámaras y botón para reiniciar datos
      DEMO_MODE: envField.boolean({ context: 'server', access: 'public', default: false }),
    },
  },
});
