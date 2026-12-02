# TrotApp 🐴

App para el manejo y control de caballos: ficha de identidad, equipo de trabajo por caballo,
bitácora (veterinario, herraje, vacunas, desparasitación), pendientes y control reproductivo.

## Estructura

- `public/index.html` — landing page (con lista de espera conectada a Supabase)
- `public/app/` — la app (MVP), una web app que se instala en el celular
  - `app.js` — toda la lógica (sin compilación)
  - `app.css` — estilos
  - `vendor/` — librería de Supabase (supabase-js 2.119.1)
- `supabase/migrations/` — tablas, permisos y reglas de seguridad de la base de datos
- `wrangler.jsonc` — configuración de Cloudflare Workers (publica la carpeta `public`)

## Cómo funciona

- **Publicación:** cada cambio que llega a `main` en GitHub se publica solo en Cloudflare.
- **Datos:** Supabase guarda usuarios, caballos, bitácora, equipo, reproducción y fotos.
  Cada tabla tiene reglas (RLS) para que cada quien solo vea los caballos que le corresponden.
- **Invitaciones:** el dueño crea un enlace único por persona y lo comparte por WhatsApp.
