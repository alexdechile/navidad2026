// ============================================================================
// CONFIGURACIÓN DEL JUEGO - ÁRBOL DE LA VIDA NAVIDAD 2026
// Edita aquí los nombres de los personajes, invitados y la URL del Worker.
// ============================================================================

window.GAME_CONFIG = {
  // URL de tu Cloudflare Worker desplegado (ej: "https://navidad2026-api.tu-subdominio.workers.dev")
  // Si queda vacío (""), el juego funciona igual usando localStorage para pruebas locales.
  API_URL: "https://navidad2026-api.alex-48c.workers.dev",

  // Título del evento
  TITLE: "Árbol de la Vida · Navidad 2026",

  // Lista de invitados válidos para el parámetro ?invitado=...
  // Puedes cambiar estos nombres cuando quieras; los links del Panel Admin se actualizan solos.
  INVITED_PLAYERS: [
    { slug: "invitado1", name: "Invitado 1" },
    { slug: "invitado2", name: "Invitado 2" },
    { slug: "invitado3", name: "Invitado 3" },
    { slug: "invitado4", name: "Invitado 4" },
    { slug: "invitado5", name: "Invitado 5" },
    { slug: "invitado6", name: "Invitado 6" },
    { slug: "invitado7", name: "Invitado 7" },
    { slug: "invitado8", name: "Invitado 8" },
    { slug: "invitado9", name: "Invitado 9" },
    { slug: "alex", name: "Alex (Admin)" }
  ],

  // 11 personajes reales (10 personas + el bebé travieso) + 2 inventados = 13 burbujas
  // Cambia el campo "name" por los nombres reales cuando quieras.
  CHARACTERS: [
    { id: "p1", name: "personaje1", img: "assets/personajes/personaje1.webp", type: "real" },
    { id: "p2", name: "personaje2", img: "assets/personajes/personaje2.webp", type: "real" },
    { id: "p3", name: "personaje3", img: "assets/personajes/personaje3.webp", type: "real" },
    { id: "p4", name: "personaje4", img: "assets/personajes/personaje4.webp", type: "real" },
    { id: "p5", name: "personaje5", img: "assets/personajes/personaje5.webp", type: "real" },
    { id: "p6", name: "personaje6", img: "assets/personajes/personaje6.webp", type: "real" },
    { id: "p7", name: "personaje7", img: "assets/personajes/personaje7.webp", type: "real" },
    { id: "p8", name: "personaje8", img: "assets/personajes/personaje8.webp", type: "real" },
    { id: "p9", name: "personaje9", img: "assets/personajes/personaje9.webp", type: "real" },
    { id: "p10", name: "personaje10", img: "assets/personajes/personaje10.webp", type: "real" },
    {
      id: "bebe",
      name: "Bebé Travieso",
      img: "assets/personajes/bebe.webp",
      type: "real",
      isTrickster: true // Este es el personaje que cambia de burbuja en secreto
    },
    {
      id: "santa",
      name: "Viejo Pascuero",
      img: "assets/personajes/viejo-pascuero.webp",
      type: "fake",
      quip: "¡Ho ho ho! El Viejo Pascuero solo vino a distraerte."
    },
    {
      id: "reno",
      name: "Reno Colado",
      img: "assets/personajes/reno.webp",
      type: "fake",
      quip: "¡Un reno colado en el árbol! Sigue buscando a la familia."
    }
  ],

  // Coordenadas exactas en porcentaje (%) sobre assets/arbol-base.webp (1200x1500)
  // Las 11 primeras calzan exacto con las caras de arbol.webp; las 2 últimas son burbujas grandes del cuadro.
  BUBBLE_SLOTS: [
    { id: 0,  cx: 53.16, cy: 22.98, w: 6.4, h: 7.0 },
    { id: 1,  cx: 16.84, cy: 27.38, w: 6.4, h: 7.0 },
    { id: 2,  cx: 18.93, cy: 41.99, w: 6.2, h: 6.7 },
    { id: 3,  cx: 39.30, cy: 36.00, w: 6.8, h: 8.0 },
    { id: 4,  cx: 57.79, cy: 34.15, w: 6.4, h: 6.9 },
    { id: 5,  cx: 77.27, cy: 35.48, w: 7.0, h: 7.6 },
    { id: 6,  cx: 31.70, cy: 49.30, w: 7.0, h: 7.8 },
    { id: 7,  cx: 94.00, cy: 48.94, w: 6.6, h: 7.2 },
    { id: 8,  cx: 20.91, cy: 56.95, w: 5.8, h: 6.2 },
    { id: 9,  cx: 60.87, cy: 54.14, w: 7.2, h: 8.6 },
    { id: 10, cx: 73.75, cy: 60.65, w: 6.2, h: 7.0 },
    // 2 burbujas adicionales del cuadro para los personajes inventados
    { id: 11, cx: 68.50, cy: 67.30, w: 6.8, h: 7.4 },
    { id: 12, cx: 39.85, cy: 44.30, w: 6.4, h: 7.0 }
  ],

  // Duración del modo camuflaje Excel ("Si viene el jefe") en segundos
  BOSS_KEY_SECONDS: 5,

  // Segundos que se muestran las caras antes de girar e incorporarse al árbol
  INTRO_PREVIEW_SECONDS: 3,

  // Mantener el ranking en secreto hasta que todos los invitados hayan jugado
  RANKING_SECRET_UNTIL_ALL_PLAY: true
};
