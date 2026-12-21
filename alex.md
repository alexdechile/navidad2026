# Árbol de la Vida · Navidad 2026

## Último Realizado
- **2026-12-20 (Pausa sincronizada en nube + Rendirse + Minichat IA de Cloudflare):**
  - **Pausa y reanudación (`⏸️`):** el jugador puede pausar en cualquier momento (oculta el árbol con blur y detiene el reloj) y guarda el estado tanto en `localStorage` como en Cloudflare KV (`/api/progress`) para retomar más tarde incluso desde otro dispositivo. También respalda silenciosamente al cerrar/ocultar la pestaña (si no estaba ya en pausa). El reset del Admin registra `resetAt` / `resetEpoch` en KV para invalidar automáticamente estados antiguos en `localStorage` y rechazar con `409` cualquier escritura de pestañas viejas en caché, mostrando siempre la pantalla de bienvenida.
  - **Favicon SVG (`favicon.svg`):** ícono navideño circular con pino, estrella dorada y 5 esferas luminosas, más cache-busting `?v=20261220c` en `index.html`.
  - **Rendirse (`🏳️`):** antes de rendirse, el juego motiva a seguir o pedir Desquite y abre el chat de ayuda. Al confirmar rendición, revela todas las caras del árbol y registra al jugador como `Se rindió` al final del ranking (cuenta para desbloquear el `9/9`; un Desquite completado sobrescribe ese registro y rendirse nunca pisa una victoria previa).
  - **Minichat con Cloudflare Workers AI (`💬`):** nuevo binding `[ai]` en `worker/wrangler.toml` y endpoint `POST /api/help-chat` usando `@cf/meta/llama-3.1-8b-instruct-fast` (con fallback a `@cf/meta/llama-3.2-3b-instruct` y fallback offline en frontend). Responde dudas de reglas, puntos y estrategia sin recibir jamás las posiciones del tablero. Incluye sugerencia suave no intrusiva al acumular 3 errores.
- **2026-12-17 (Invitados reales de la familia + Worker actualizado a 9):**
  - Configurados los 9 enlaces personales con los nombres de la familia (`emi`, `alex`, `pipe`, `vivi`, `vicky`, `lo`, `xime`, `mandi`, `en`) en `config.js`.
  - Actualizado `TOTAL_PLAYERS = "9"` en `worker/wrangler.toml` y redesplegado el Cloudflare Worker para que el ranking secreto se revele automáticamente cuando los 9 hayan jugado.
- **2026-12-17 (Todos los personajes completos + Intro 10s + Revelación final):**
  - Completados todos los nombres en `config.js`: `#1 Emi`, `#2 Alex`, `#3 Pipe`, `#4 Vivi`, `#5 Vicky`, `#6 Lo`, `#8 Xime`, `#9 Mandi`, `#10 En` (+ Bebé Travieso y 2 colados).
  - Aumentado el tiempo de memorización inicial tras cerrar el modal de bienvenida a **10 segundos** (`INTRO_PREVIEW_SECONDS: 10`).
  - Al terminar la partida, se revelan **todas las caras en su lugar** con **bolitas más grandes, redondas y uniformes** (`10.2%`, `aspect-ratio: 1/1`), con sus nombres visibles y botón **👀 Ver árbol** en el modal de victoria.
- **2026-12-17 (Ajuste personajes + Reset solo Admin + Pantalla completa):**
  - Eliminado `#7` (estaba duplicado con `#3`), conservando intactos los números originales (`#1`, `#2`, `#3`, `#4`, `#5`, `#6`, `#8`, `#9`, `#10` + Bebé + 2 colados = **12 burbujas**, **10 reales**).
  - El botón de reset con personajes fijos (`🔁`) ahora es **solo visible para el Administrador** (se quitó el botón extra de mezclar del HUD).
  - Agregada **pantalla completa** automática al tocar "¡Comenzar a jugar!" (en navegadores compatibles) más botón `⛶` en la barra superior.
- **2026-12-17 (Personajes + Galería en Admin + Botones de Reset):**
  - Cargados 8 nombres de personajes en `config.js` (`#1 Emi`, `#4 Vivi`, `#5 Vicky`, `#6 Lo`, `#7 Pipe`, `#8 Xime`, `#9 Mandi`, `#10 En`; pendientes `#2` y `#3`).
  - Nueva pestaña **👥 Personajes** en el Panel Administrador con la foto circular de cada cara junto a su número y nombre para verificar quién es quién.
  - Agregados 2 botones extra en la barra superior: **🔁 Reiniciar juego (personajes fijos)** y **🎲 Nuevo juego (mezclar personajes con intro de 3s)**, junto al **🔄 Desquite** existente.
- **2026-12-17 (Despliegue):** Publicado en producción:
  - **Frontend (GitHub Pages):** `https://alexdechile.github.io/navidad2026/`
  - **Backend Ranking (Cloudflare Worker + KV):** `https://navidad2026-api.alex-48c.workers.dev` (KV `RANKING_KV` conectado y `API_URL` configurado en `config.js`).
- **2026-12-17:** Animación introductoria de 3 segundos y ranking secreto hasta que todos jueguen:
  - Al cerrar el modal de bienvenida en una partida nueva, aparecen las 13 circunferencias con las caras visibles por 3 segundos (`INTRO_PREVIEW_SECONDS` en `config.js`) con cuenta regresiva; luego giran en 3D (`flipIntoTree`), se incorporan al árbol y recién ahí comienza el cronómetro y se habilitan los toques.
  - Ranking secreto por defecto (`RANKING_SECRET_UNTIL_ALL_PLAY` + `TOTAL_PLAYERS` en el Worker): mientras falten invitados por terminar, `/api/ranking` no entrega puntajes ni posiciones y el modal muestra solo el progreso (`X de Y`) y quiénes ya jugaron vs pendientes. El Panel Administrador sigue viendo los puntajes reales e incluye botón **🔓 Revelar ahora / 🔒 Volver a ocultar** por si el admin desea destaparlo manualmente.
- **2026-12-16:** Creación inicial completa del juego web interactivo para GitHub Pages y su backend ligero en Cloudflare Worker + KV:
  - Extracción exacta píxel a píxel de las 11 caras desde `arbol.webp` (10 personajes `personaje1`–`personaje10` + el `Bebé Travieso` con gorro navideño) y optimización de `arbol solo.jpeg` a `assets/arbol-base.webp`.
  - Generación de retratos pictóricos para los 2 personajes colados: **Viejo Pascuero** (`viejo-pascuero.webp`) y **Reno Colado** (`reno.webp`).
  - Implementación de la mecánica: 13 burbujas tocables (se cierra la anterior al abrir la siguiente), `+1` por personaje real nuevo, `-0.5` por repetir, `0` la primera vez en colados (`-0.5` si se repiten), trampa silenciosa del Bebé Travieso a mitad de partida y desquite manteniendo posiciones + 1 cambio nuevo.
  - Modal de bienvenida con reglas, cronómetro, persistencia local en `localStorage`, ranking en vivo, panel de administrador (`alex` / `lolo`) con generador de links de invitación y botón **💼 Si viene el jefe** (pantalla Excel por 5 segundos con pausa automática del reloj).

## ¿Qué hace esta App?
Juego web navideño por invitación montado sobre el cuadro del Árbol de la Vida. Cada invitado entra con su enlace personalizado (`?invitado=nombre`), toca las burbujas del árbol intentando descubrir a los 11 personajes reales sin repetir y en el menor tiempo posible, mientras esquiva a 2 personajes inventados (Viejo Pascuero y Reno) y a la travesura secreta del Bebé con gorro navideño que cambia de lugar una burbuja. Incluye modo camuflaje Excel de 5 segundos ("Si viene el jefe"), desquite, ranking compartido y panel administrador.

## Stack Técnico
- **Frontend (GitHub Pages):** HTML5, CSS3 (mobile-first, sin dependencias ni build) y JavaScript vanilla (`index.html`, `styles.css`, `config.js`, `app.js`). Audio sintético con WebAudio API.
- **Imágenes:** WebP optimizados en `assets/arbol-base.webp` y `assets/personajes/*.webp`.
- **Estado por jugador:** `localStorage` en el navegador de cada invitado.
- **Ranking compartido + Admin:** Cloudflare Worker (`worker/src/index.js`) + Cloudflare KV (`RANKING_KV`). Si `API_URL` en `config.js` está vacío, funciona automáticamente en modo local con `localStorage`.

## Cómo personalizar nombres
Edita `config.js`:
- `INVITED_PLAYERS`: cambia `slug` y `name` de los 9 invitados (el panel Admin genera los links automáticamente).
- `CHARACTERS`: cambia el `name` de `personaje1` a `personaje10` y del `Bebé Travieso`.

## Cómo publicar
1. **GitHub Pages:** sube el repo a GitHub y activa **Settings → Pages → Branch: `main` / root**.
2. **Cloudflare Worker (ranking compartido):**
   ```bash
   cd worker
   npx wrangler kv namespace create RANKING_KV
   # Pega el id generado en worker/wrangler.toml
   npx wrangler deploy
   ```
   Luego pega la URL del Worker en `API_URL` dentro de `config.js`.
