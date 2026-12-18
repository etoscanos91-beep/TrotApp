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

## Íconos

- La app y la página usan íconos de línea (Lucide, licencia ISC) en cuadritos azul marino con el dibujo en hueso, en lugar de emojis.
- `public/iconos.js` cambia cada emoji del código por su ícono al mostrarse. Para cambiar un ícono, edita la lista `EMOJI` de ese archivo.
- Los colores están en las variables `--tile`, `--tile-ink` e `--icon-accent` (en `app.css` y en `index.html`).
- El caballo usa la silueta del logo de la diseñadora (`/brand/head-dark.png`).

## Cómo funciona

- **Publicación:** cada cambio que llega a `main` en GitHub se publica solo en Cloudflare.
- **Datos:** Supabase guarda usuarios, caballos, bitácora, equipo, reproducción y fotos.
  Cada tabla tiene reglas (RLS) para que cada quien solo vea los caballos que le corresponden.
- **Invitaciones:** el dueño crea un enlace único por persona y lo comparte por WhatsApp.
- **Equipo y administradores:** el dueño marca quién del equipo "puede administrar" (editar la ficha,
  invitar o quitar gente, borrar archivos). Solo el dueño decide quién administra y solo él borra el caballo.
- **Dejar de ver un caballo:** al final de la Ficha, el dueño tiene "Eliminar caballo" (borra todo, también fotos y archivos)
  y quien es parte del equipo tiene "Salir del equipo" (el caballo deja de aparecerle; la información no se borra).
- **Archivos:** recetas, radiografías y estudios por caballo, en una carpeta privada de Supabase (`horse-docs`).
- **Contactos:** la pestaña Contactos junta a toda la gente que trabaja con tus caballos (con su WhatsApp).
- **Ranchos:** cada caballo puede tener su rancho o pensión; en Caballos se ven agrupados por lugar.

## Pensión: alimentación y personal

- **Pensiones** (pestaña Inicio → 🏡 Pensiones): quien administra una pensión la crea y agrega los caballos que administra.
- **Dieta por caballo** (pestaña Alimentación de cada caballo): mañana, mediodía, tarde, suplementos e indicaciones.
  La captura el administrador de la pensión; un interruptor decide si el dueño del caballo la ve.
- **Entregas de alimento**: “Llegó alimento” y “Se acabó”, con foto de evidencia (carpeta privada `feed-photos`).
  Desde un “Se acabó”, el administrador avisa al dueño por WhatsApp con la foto.
- **Personal**: el trabajador pide acceso con el código o enlace de la pensión; el administrador aprueba, rechaza o da de baja.
  El personal ve la dieta de todos los caballos de la pensión y registra entregas, pero no ve archivos ni datos de contacto de los dueños.
- **Bitácora del personal** (caballo → pestaña Bitácora en la vista de la pensión, o el botón + Registrar):
  el personal aprobado y el administrador de la pensión escriben en la bitácora de los caballos que viven ahí.
  Ven los registros abiertos a todo el equipo (no los “solo para algunos” ni los ocultos al dueño).
  Lo que escriben lo ven el dueño y todo el equipo; no lo pueden ocultar. Solo editan o borran lo suyo.
  Base de datos: `supabase/migrations/20261220000000_bitacora_personal_pension.sql`.
- **Inicio del personal**: quien trabaja en una pensión (caballerango) ve en su Inicio la pensión y qué come cada caballo;
  en Caballos aparecen en “En la pensión donde trabajo”. Ya no hay “Cargar ejemplo” en el Inicio (solo en Cuenta, con confirmación).
- **El personal cambia la dieta**: botón ✏️ Cambiar en la alimentación de cada caballo, con “¿Quién lo pidió o por qué?”.
  El administrador recibe un aviso 🔔 y todos ven el historial “🕓 Cambios a la dieta”. El personal no puede ocultar la dieta al dueño.
  Base de datos: `supabase/migrations/20261223000000_dieta_personal.sql`.
- **Base de datos:** `supabase/migrations/20261217000000_pension_alimentacion.sql`. Para quitarlo: `supabase/deshacer/`.
- **Logo del lugar**: el administrador de la pensión, rancho o hípico sube su logo desde la pantalla del lugar (carpeta pública `place-logos`).
  Sale junto al nombre en la lista de ranchos, la Ficha, Contactos, Alimentación y la hoja QR; si no hay logo, sigue la casita 🏡.
  Base de datos: `supabase/migrations/20261218000000_logos_lugares.sql`.

## Menú ☰, configuración y reportes

- **Menú (las 3 rayitas arriba a la derecha)** en la app y en la página. Lo arma `public/app/menu.js`.
  - Arriba: tu nombre, tu correo y **tu perfil con “Cambiar”**: pasas de Dueño a Pensión (o a cualquier otro) en un toque.
    Al cambiar, el inicio y el menú muestran primero lo de ese perfil. Los permisos de cada caballo no cambian.
  - **Para tu perfil**: atajos distintos para dueño, criador, veterinario, herrero, entrenador, caballerango, pensión, organizador y aficionado.
  - **Todo TrotApp**: Inicio, Caballos, Eventos, Reportes, Pensiones, Contactos y Avisos.
  - **Tu cuenta**: Mi cuenta, Configuración, Página de TrotApp y Cerrar sesión.
  - Sin cuenta: Entrar, Crear cuenta (`#/crear-cuenta`) y Ver eventos.
- **Configuración** (`#/configuracion`): cambiar contraseña, instalar en el celular y datos de ejemplo.
- **Aficionado**: el perfil “Otro” ahora se llama así (para quien solo le gustan los caballos y ve eventos). En la base sigue guardado como `otro`.
- **Reportes** (`#/reportes`, lo arma `public/app/reportes.js`): resumen de un mes de “Mis caballos” o de una pensión:
  registros de la bitácora por tipo, entregas de alimento, dinero de la pensión (solo quien lo puede ver), lo que tocaba y no se registró,
  y lo que toca el mes siguiente. Botones para imprimir / guardar PDF y mandar el resumen por WhatsApp. Solo lee datos: no necesita SQL nuevo.

## Perfiles de cuenta

- **Al crear la cuenta** cada persona elige cómo usa TrotApp: dueño, criador, veterinario, herrero, entrenador,
  caballerango, pensión/rancho/hípico, organizador de eventos u otro. Se cambia en **Cuenta**.
- Las cuentas que ya existían ven una pantalla “¿Cómo usas TrotApp?” la primera vez (pueden decir “Ahora no”).
- **Qué cambia por perfil:** el orden de los accesos del inicio, el mensaje cuando aún no hay caballos,
  “Caballos que atiendo” para veterinarios, herreros, entrenadores y caballerangos, la lista de yeguas con su estado
  para criadores, y el papel que ya viene elegido al dar de alta un caballo.
- Es solo una etiqueta: **no da ni quita permisos** (eso lo sigue decidiendo el papel en el equipo de cada caballo).
  Servirá más adelante para planes distintos por perfil.
- Base de datos: `supabase/migrations/20261221000000_perfiles_cuenta.sql`. Para quitarlo: `supabase/deshacer/`.

## Módulo de Eventos (en construcción)

Agenda y competencias ecuestres: descubrir eventos, publicar convocatorias, inscribirse con cupos y lista de espera.

- **Base de datos:** `supabase/migrations/20261215000000_eventos_mvp.sql` (todo con prefijo `ev_`, más `notifications`).
  Solo agrega tablas nuevas; no cambia nada de caballos. Para quitarlo: `supabase/deshacer/`.
- **Modelo flexible:** disciplina → evento → grupo (categoría) → cupo (lado). Una disciplina nueva es solo una fila en `ev_disciplines`.
- **Cupos seguros:** la app nunca escribe inscripciones directo; usa funciones (`ev_register`, `ev_cancel`, `ev_accept_offer`…)
  que bloquean el grupo y el cupo, así nadie se queda con el mismo último lugar. El orden de espera lo pone el reloj de la base.
- **Organizadores:** cualquiera crea su perfil y publica de inmediato. Para bloquear a alguien:
  Table Editor → `ev_organizers` → `approved` = false. Para volver a pedir aprobación a los nuevos,
  corre `supabase/deshacer/20261216000000_eventos_organizadores_libres_deshacer.sql`.
- **Inscripción con requisitos y pago** (por ejemplo un caladero que pide registro, 4 fotos del caballo y el pago de la entrada):
  - En cada grupo el organizador elige qué fotos o documentos pide (Requisitos y pago) y si se paga subiendo el comprobante.
    Si pide algo, la aprobación es manual siempre.
  - Quien inscribe aparta su lugar y sube todo desde su celular (`#/inscripcion/<id>`, lo arma `public/app/eventos-expediente.js`),
    luego lo manda a revisión. El organizador aprueba o pide corrección marcando los archivos que no sirven.
  - Al aprobar: queda confirmada con folio (TA-000123), pago marcado y constancia para imprimir.
  - Si el caballo está en TrotApp y lo inscribe otra persona (jinete, arrendador), **el dueño ve la inscripción y recibe los mismos avisos**.
  - Grupos y horarios: el organizador asigna grupo, hora y orden y los publica; les llega un aviso y salen en el “Rol de competencia” del evento.
  - Preparado para cobrar en línea más adelante: cada inscripción guarda su monto y una columna de comisión (`platform_fee`).
  - Base de datos: `supabase/migrations/20261224000000_eventos_expediente.sql` (carpeta privada `event-entry-docs`).
    Si algún día vuelves a correr `eventos_mvp.sql`, corre este después. Para quitarlo: `supabase/deshacer/`.
- **Pruebas:** `bash supabase/pruebas/correr_pruebas.sh` corre todo en un Postgres local (incluye 50 inscripciones simultáneas).
