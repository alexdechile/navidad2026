// ============================================================================
// CLOUDFLARE WORKER · RANKING Y ADMIN PARA ÁRBOL DE LA VIDA NAVIDAD 2026
// ============================================================================

const RANKING_KEY = "ranking_v1";
const CONFIG_KEY = "ranking_config_v1";
const PROGRESS_PREFIX = "progress_v1:";
const PROGRESS_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 días
const VALID_SLUGS = new Set(["emi", "alex", "pipe", "vivi", "vicky", "lo", "xime", "mandi", "en"]);

function corsHeaders(request) {
  const origin = request.headers.get("Origin") || "*";
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Content-Type": "application/json; charset=utf-8"
  };
}

function jsonResponse(request, data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: corsHeaders(request)
  });
}

function isBetter(next, prev) {
  if (!prev) return true;
  const prevSurrendered = Boolean(prev.surrendered);
  const nextSurrendered = Boolean(next.surrendered);
  if (prevSurrendered && !nextSurrendered) return true;
  if (!prevSurrendered && nextSurrendered) return false;
  if (next.score !== prev.score) return next.score > prev.score;
  return next.timeMs < prev.timeMs;
}

function sortRanking(list) {
  return list.slice().sort((a, b) => {
    const aSurr = Boolean(a.surrendered);
    const bSurr = Boolean(b.surrendered);
    if (aSurr !== bSurr) return aSurr ? 1 : -1;
    if (b.score !== a.score) return b.score - a.score;
    return a.timeMs - b.timeMs;
  });
}

async function computeAdminToken(user, pass) {
  const data = new TextEncoder().encode(`navidad2026:${user}:${pass}`);
  const hash = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hash))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function readRanking(env) {
  const raw = await env.RANKING_KV.get(RANKING_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function writeRanking(env, list) {
  await env.RANKING_KV.put(RANKING_KEY, JSON.stringify(sortRanking(list)));
}

async function readRankingConfig(env) {
  const raw = await env.RANKING_KV.get(CONFIG_KEY);
  const defaults = { forceUnlocked: false, resetAt: 0, playerResetAt: {} };
  if (!raw) return defaults;
  try {
    const parsed = JSON.parse(raw);
    return {
      forceUnlocked: Boolean(parsed && parsed.forceUnlocked),
      resetAt: Number(parsed && parsed.resetAt) || 0,
      playerResetAt:
        parsed && parsed.playerResetAt && typeof parsed.playerResetAt === "object" && !Array.isArray(parsed.playerResetAt)
          ? parsed.playerResetAt
          : {}
    };
  } catch {
    return defaults;
  }
}

async function writeRankingConfig(env, cfg) {
  await env.RANKING_KV.put(
    CONFIG_KEY,
    JSON.stringify({
      forceUnlocked: Boolean(cfg.forceUnlocked),
      resetAt: Number(cfg.resetAt) || 0,
      playerResetAt: cfg.playerResetAt && typeof cfg.playerResetAt === "object" ? cfg.playerResetAt : {}
    })
  );
}

async function isAdminAuthorized(request, env) {
  const expectedUser = (env.ADMIN_USER || "alex").toLowerCase();
  const expectedPass = env.ADMIN_PASS || "lolo";
  const expectedToken = await computeAdminToken(expectedUser, expectedPass);
  const auth = request.headers.get("Authorization") || "";
  return auth === `Bearer ${expectedToken}`;
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(request) });
    }

    const url = new URL(request.url);
    const path = url.pathname;

    // GET /api/ranking -> secreto hasta que todos hayan jugado (o admin lo libere)
    if (request.method === "GET" && path === "/api/ranking") {
      const ranking = await readRanking(env);
      const cfg = await readRankingConfig(env);
      const totalPlayers = Math.max(1, Number(env.TOTAL_PLAYERS) || 10);
      const playedCount = ranking.length;
      const unlocked = playedCount >= totalPlayers || cfg.forceUnlocked;
      const isAdmin = await isAdminAuthorized(request, env);
      // Lista de slugs que ya jugaron ordenada alfabéticamente (no filtra posiciones)
      const playedSlugs = ranking.map((r) => r.slug).sort();

      if (!unlocked && !isAdmin) {
        return jsonResponse(request, {
          locked: true,
          forceUnlocked: false,
          playedCount,
          totalPlayers,
          playedSlugs,
          ranking: []
        });
      }

      return jsonResponse(request, {
        locked: !unlocked,
        forceUnlocked: cfg.forceUnlocked,
        playedCount,
        totalPlayers,
        playedSlugs,
        ranking: sortRanking(ranking)
      });
    }

    // GET /api/progress?slug=<slug> -> recupera partida pausada en la nube + resetAt para invalidar localStorage viejo
    if (request.method === "GET" && path === "/api/progress") {
      const slug = String(url.searchParams.get("slug") || "").trim().toLowerCase().slice(0, 40);
      if (!slug) {
        return jsonResponse(request, { error: "Falta slug" }, 400);
      }
      const cfg = await readRankingConfig(env);
      const resetAt = Math.max(Number(cfg.resetAt) || 0, Number(cfg.playerResetAt && cfg.playerResetAt[slug]) || 0);
      const raw = await env.RANKING_KV.get(PROGRESS_PREFIX + slug);
      if (!raw) {
        return jsonResponse(request, { ok: true, progress: null, resetAt });
      }
      try {
        return jsonResponse(request, { ok: true, progress: JSON.parse(raw), resetAt });
      } catch {
        return jsonResponse(request, { ok: true, progress: null, resetAt });
      }
    }

    // POST /api/progress -> guarda o limpia partida pausada en la nube
    if (request.method === "POST" && path === "/api/progress") {
      let body;
      try {
        body = await request.json();
      } catch {
        return jsonResponse(request, { error: "JSON inválido" }, 400);
      }

      const slug = String(body.slug || "").trim().toLowerCase().slice(0, 40);
      if (!slug) {
        return jsonResponse(request, { error: "Falta slug" }, 400);
      }

      if (body.progress === null) {
        await env.RANKING_KV.delete(PROGRESS_PREFIX + slug);
        return jsonResponse(request, { ok: true, cleared: true });
      }

      const p = body.progress;
      if (!p || typeof p !== "object" || !Array.isArray(p.assignment) || p.assignment.length !== 12) {
        return jsonResponse(request, { error: "Progreso inválido" }, 400);
      }

      const cfg = await readRankingConfig(env);
      const currentResetAt = Math.max(
        Number(cfg.resetAt) || 0,
        Number(cfg.playerResetAt && cfg.playerResetAt[slug]) || 0
      );
      const incomingEpoch = Number(p.resetEpoch) || 0;
      if (currentResetAt > 0 && incomingEpoch !== currentResetAt) {
        return jsonResponse(
          request,
          { ok: false, stale: true, resetAt: currentResetAt },
          409
        );
      }

      const savedAt = Number(p.updatedAt) || Date.now();
      const sanitized = {
        assignment: p.assignment.map((id) => String(id).slice(0, 32)),
        discoveredReal: Array.isArray(p.discoveredReal)
          ? p.discoveredReal.map((id) => String(id).slice(0, 32)).slice(0, 12)
          : [],
        seenAll: Array.isArray(p.seenAll)
          ? p.seenAll.map((id) => String(id).slice(0, 32)).slice(0, 20)
          : [],
        score: Number.isFinite(Number(p.score)) ? Math.round(Number(p.score) * 10) / 10 : 0,
        errors: Math.max(0, Math.floor(Number(p.errors) || 0)),
        elapsedMs: Math.max(0, Math.round(Number(p.elapsedMs) || 0)),
        trickTriggered: Boolean(p.trickTriggered),
        attempt: Math.max(1, Math.floor(Number(p.attempt) || 1)),
        started: Boolean(p.started),
        paused: Boolean(p.paused),
        pausedAt: typeof p.pausedAt === "string" ? p.pausedAt.slice(0, 40) : new Date().toISOString(),
        createdAt: Number(p.createdAt) || savedAt,
        resetEpoch: incomingEpoch,
        updatedAt: savedAt
      };

      await env.RANKING_KV.put(PROGRESS_PREFIX + slug, JSON.stringify(sanitized), {
        expirationTtl: PROGRESS_TTL_SECONDS
      });
      return jsonResponse(request, { ok: true, savedAt });
    }

    // POST /api/help-chat -> minichat de ayuda con Cloudflare Workers AI (sin ver el tablero)
    if (request.method === "POST" && path === "/api/help-chat") {
      let body;
      try {
        body = await request.json();
      } catch {
        return jsonResponse(request, { error: "JSON inválido" }, 400);
      }

      const slug = String(body.slug || "").trim().toLowerCase().slice(0, 40);
      if (!VALID_SLUGS.has(slug)) {
        return jsonResponse(request, { error: "Solo disponible para invitados" }, 403);
      }

      if (!env.AI || typeof env.AI.run !== "function") {
        return jsonResponse(request, { error: "IA no disponible" }, 503);
      }

      const rawMsgs = Array.isArray(body.messages) ? body.messages : [];
      const sanitizedMessages = rawMsgs
        .filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
        .slice(-8)
        .map((m) => ({
          role: m.role,
          content: m.content.trim().slice(0, 350)
        }))
        .filter((m) => m.content.length > 0);

      if (!sanitizedMessages.length) {
        return jsonResponse(request, { error: "Falta mensaje" }, 400);
      }

      const ctx = body.context && typeof body.context === "object" ? body.context : {};
      const playerName = String(ctx.playerName || slug).trim().slice(0, 40);
      const foundCount = Math.max(0, Math.floor(Number(ctx.foundCount) || 0));
      const totalReal = Math.max(1, Math.floor(Number(ctx.totalReal) || 10));
      const score = Number.isFinite(Number(ctx.score)) ? Math.round(Number(ctx.score) * 10) / 10 : 0;
      const errors = Math.max(0, Math.floor(Number(ctx.errors) || 0));
      const elapsedSec = Math.max(0, Math.round(Number(ctx.elapsedSec) || 0));
      const attempt = Math.max(1, Math.floor(Number(ctx.attempt) || 1));
      const mode = ["surrender", "pause", "help", "struggle"].includes(ctx.mode) ? ctx.mode : "help";
      const seenFakes = Array.isArray(ctx.seenFakes)
        ? ctx.seenFakes.map((s) => String(s).slice(0, 30)).slice(0, 4)
        : [];

      const fakesText = seenFakes.length ? seenFakes.join(", ") : "ninguno aún";
      const modeInstruction =
        mode === "surrender"
          ? "El jugador acaba de tocar 'Rendirse'. Primero valida cómo se siente con empatía, pregúntale qué le está costando o qué no entiende, dale un consejo práctico y anímalo a seguir o pedir Desquite, respetando siempre su decisión si insiste en rendirse."
          : mode === "struggle"
          ? "El jugador cometió varios errores y pidió una mano. Sé cálido, tranquilízalo y ofrece un consejo concreto para evitar repetir burbujas."
          : mode === "pause"
          ? "El jugador tiene la partida en pausa y está consultando desde ahí. Recuérdale que su avance está guardado y resuelve su duda brevemente."
          : "El jugador abrió el chat de ayuda durante su partida. Responde su duda de forma clara, breve y motivadora.";

      const systemPrompt = [
        "Eres el Duende Ayudante del juego navideño familiar 'Árbol de la Vida · Navidad 2026'.",
        "Responde siempre en español cercano, cálido y breve (máximo 2 a 4 frases cortas).",
        "REGLAS EXACTAS DEL JUEGO:",
        "- Hay 12 burbujas en el árbol: 10 personajes reales (9 familiares + el Bebé Travieso) y 2 colados navideños (Viejo Pascuero y Reno Colado).",
        "- Al empezar una partida nueva, las caras se muestran por 10 segundos para memorizarlas y luego giran y se ocultan.",
        "- Al tocar una burbuja se abre y la anterior se cierra. Tocar la misma burbuja abierta la cierra sin penalizar.",
        "- Personaje real nuevo: +1 punto. Repetir cualquier personaje ya visto (real o colado): -0.5 puntos.",
        "- Los 2 colados (Viejo Pascuero y Reno Colado): la primera vez dan 0 puntos (no suman ni restan), pero si se repiten quitan -0.5 puntos.",
        "- Hay una travesura secreta: el Bebé Travieso cambia de lugar una burbuja a mitad de partida (después de llevar 4 reales descubiertos), así que si algo parece haberse movido no es un error del jugador.",
        "- El botón Pausa (⏸️) guarda la partida en el navegador y en la nube para retomar más tarde incluso desde otro dispositivo.",
        "- El botón 'Si viene el jefe' (💼) camufla la pantalla como Excel por 5 segundos y pausa el reloj.",
        "- El botón Desquite (🔄) reinicia manteniendo las posiciones anteriores, salvo un cambio sorpresa.",
        "- El ranking es secreto hasta que los 9 invitados terminen de jugar.",
        "REGLA ESTRICTA: Tú NO puedes ver el tablero ni las posiciones de las burbujas. Nunca inventes ni sugieras dónde está un personaje específico.",
        `CONTEXTO ACTUAL DE ${playerName}: descubiertos=${foundCount}/${totalReal}, puntos=${score}, errores=${errors}, tiempo=${elapsedSec}s, intento=${attempt}, colados ya vistos=${fakesText}.`,
        modeInstruction
      ].join("\n");

      const payload = {
        messages: [{ role: "system", content: systemPrompt }, ...sanitizedMessages],
        max_tokens: 220,
        temperature: 0.6
      };

      const extractReply = (res) => {
        if (!res) return "";
        if (typeof res.response === "string") return res.response.trim();
        const choice = res.choices && res.choices[0] && res.choices[0].message && res.choices[0].message.content;
        return typeof choice === "string" ? choice.trim() : "";
      };

      try {
        const res = await env.AI.run("@cf/meta/llama-3.1-8b-instruct-fast", payload);
        const reply = extractReply(res);
        if (!reply) {
          throw new Error("Respuesta vacía");
        }
        return jsonResponse(request, { ok: true, reply, model: "@cf/meta/llama-3.1-8b-instruct-fast" });
      } catch (primaryErr) {
        try {
          const fallbackRes = await env.AI.run("@cf/meta/llama-3.2-3b-instruct", payload);
          const reply = extractReply(fallbackRes);
          if (!reply) {
            throw new Error("Respuesta vacía en fallback");
          }
          return jsonResponse(request, { ok: true, reply, model: "@cf/meta/llama-3.2-3b-instruct" });
        } catch (fallbackErr) {
          console.error("Workers AI error:", primaryErr, fallbackErr);
          return jsonResponse(request, { error: "Error consultando IA" }, 502);
        }
      }
    }

    // POST /api/score -> guarda mejor puntaje/tiempo del invitado
    if (request.method === "POST" && path === "/api/score") {
      let body;
      try {
        body = await request.json();
      } catch {
        return jsonResponse(request, { error: "JSON inválido" }, 400);
      }

      const slug = String(body.slug || "").trim().toLowerCase().slice(0, 40);
      const name = String(body.name || slug).trim().slice(0, 50);
      const score = Number(body.score);
      const timeMs = Number(body.timeMs);
      const errors = Math.max(0, Math.floor(Number(body.errors) || 0));
      const attempts = Math.max(1, Math.floor(Number(body.attempts) || 1));
      const surrendered = Boolean(body.surrendered);
      const foundCount = Math.max(0, Math.floor(Number(body.foundCount) || 0));

      if (!slug || !Number.isFinite(score) || !Number.isFinite(timeMs) || timeMs < 0) {
        return jsonResponse(request, { error: "Datos de puntaje inválidos" }, 400);
      }

      const list = await readRanking(env);
      const idx = list.findIndex((r) => r.slug === slug);
      const prev = idx >= 0 ? list[idx] : null;
      const incoming = {
        slug,
        name,
        score: Math.round(score * 10) / 10,
        timeMs: Math.round(timeMs),
        errors,
        attempts,
        surrendered,
        foundCount,
        updatedAt: new Date().toISOString()
      };

      const saved = isBetter(incoming, prev)
        ? incoming
        : {
            ...prev,
            surrendered: Boolean(prev.surrendered),
            foundCount: Number.isFinite(Number(prev.foundCount)) ? Number(prev.foundCount) : 0,
            attempts: Math.max(prev.attempts || 1, attempts)
          };

      if (idx >= 0) list[idx] = saved;
      else list.push(saved);

      await writeRanking(env, list);
      await env.RANKING_KV.delete(PROGRESS_PREFIX + slug);
      return jsonResponse(request, { ok: true, entry: saved });
    }

    // POST /api/admin/login -> valida alex / lolo
    if (request.method === "POST" && path === "/api/admin/login") {
      let body;
      try {
        body = await request.json();
      } catch {
        return jsonResponse(request, { error: "JSON inválido" }, 400);
      }

      const expectedUser = (env.ADMIN_USER || "alex").toLowerCase();
      const expectedPass = env.ADMIN_PASS || "lolo";
      const user = String(body.user || "").trim().toLowerCase();
      const pass = String(body.pass || "");

      if (user !== expectedUser || pass !== expectedPass) {
        return jsonResponse(request, { error: "Credenciales inválidas" }, 401);
      }

      const token = await computeAdminToken(expectedUser, expectedPass);
      return jsonResponse(request, { ok: true, token });
    }

    // POST /api/admin/ranking-lock -> permite al admin revelar u ocultar manualmente el ranking
    if (request.method === "POST" && path === "/api/admin/ranking-lock") {
      if (!(await isAdminAuthorized(request, env))) {
        return jsonResponse(request, { error: "No autorizado" }, 401);
      }

      let body = {};
      try {
        body = await request.json();
      } catch {}

      const forceUnlocked = Boolean(body.forceUnlocked);
      const cfg = await readRankingConfig(env);
      await writeRankingConfig(env, { ...cfg, forceUnlocked });
      return jsonResponse(request, { ok: true, forceUnlocked });
    }

    // POST /api/admin/reset -> resetea 1 jugador o todo el ranking
    if (request.method === "POST" && path === "/api/admin/reset") {
      if (!(await isAdminAuthorized(request, env))) {
        return jsonResponse(request, { error: "No autorizado" }, 401);
      }

      let body = {};
      try {
        body = await request.json();
      } catch {}

      const cfg = await readRankingConfig(env);

      if (body.all) {
        const resetAt = Date.now();
        await writeRanking(env, []);
        await writeRankingConfig(env, { ...cfg, resetAt, playerResetAt: {} });
        await Promise.all(
          Array.from(VALID_SLUGS).map((s) => env.RANKING_KV.delete(PROGRESS_PREFIX + s))
        );
        return jsonResponse(request, { ok: true, cleared: "all", resetAt });
      }

      const slug = String(body.slug || "").trim().toLowerCase();
      if (!slug) {
        return jsonResponse(request, { error: "Falta slug o all:true" }, 400);
      }

      const resetAt = Date.now();
      const list = await readRanking(env);
      const filtered = list.filter((r) => r.slug !== slug);
      await writeRanking(env, filtered);
      await writeRankingConfig(env, {
        ...cfg,
        playerResetAt: { ...(cfg.playerResetAt || {}), [slug]: resetAt }
      });
      await env.RANKING_KV.delete(PROGRESS_PREFIX + slug);
      return jsonResponse(request, { ok: true, cleared: slug, resetAt });
    }

    return jsonResponse(request, { error: "Ruta no encontrada" }, 404);
  }
};
