// ============================================================================
// CLOUDFLARE WORKER · RANKING Y ADMIN PARA ÁRBOL DE LA VIDA NAVIDAD 2026
// ============================================================================

const RANKING_KEY = "ranking_v1";
const CONFIG_KEY = "ranking_config_v1";

function corsHeaders(request) {
  const origin = request.headers.get("Origin") || "*";
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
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
  if (next.score !== prev.score) return next.score > prev.score;
  return next.timeMs < prev.timeMs;
}

function sortRanking(list) {
  return list.slice().sort((a, b) => {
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
  if (!raw) return { forceUnlocked: false };
  try {
    const parsed = JSON.parse(raw);
    return { forceUnlocked: Boolean(parsed && parsed.forceUnlocked) };
  } catch {
    return { forceUnlocked: false };
  }
}

async function writeRankingConfig(env, cfg) {
  await env.RANKING_KV.put(CONFIG_KEY, JSON.stringify({ forceUnlocked: Boolean(cfg.forceUnlocked) }));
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
        updatedAt: new Date().toISOString()
      };

      const saved = isBetter(incoming, prev)
        ? incoming
        : { ...prev, attempts: Math.max(prev.attempts || 1, attempts) };

      if (idx >= 0) list[idx] = saved;
      else list.push(saved);

      await writeRanking(env, list);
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
      await writeRankingConfig(env, { forceUnlocked });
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

      if (body.all) {
        await writeRanking(env, []);
        return jsonResponse(request, { ok: true, cleared: "all" });
      }

      const slug = String(body.slug || "").trim().toLowerCase();
      if (!slug) {
        return jsonResponse(request, { error: "Falta slug o all:true" }, 400);
      }

      const list = await readRanking(env);
      const filtered = list.filter((r) => r.slug !== slug);
      await writeRanking(env, filtered);
      return jsonResponse(request, { ok: true, cleared: slug });
    }

    return jsonResponse(request, { error: "Ruta no encontrada" }, 404);
  }
};
