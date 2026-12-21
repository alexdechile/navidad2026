// ============================================================================
// ÁRBOL DE LA VIDA · NAVIDAD 2026 - LÓGICA DEL JUEGO
// ============================================================================

(() => {
  const CFG = window.GAME_CONFIG;
  const REAL_CHARS = CFG.CHARACTERS.filter((c) => c.type === "real");
  const TOTAL_REAL = REAL_CHARS.length; // 11 (10 personas + Bebé Travieso)
  const CHAR_MAP = Object.fromEntries(CFG.CHARACTERS.map((c) => [c.id, c]));

  // ---------------- ELEMENTOS DOM ----------------
  const $ = (id) => document.getElementById(id);

  const gateScreen = $("gate-screen");
  const appEl = $("app");
  const treeStage = $("tree-stage");
  const bubblesLayer = $("bubbles-layer");
  const feedbackToast = $("feedback-toast");
  const introBanner = $("intro-banner");
  const struggleBanner = $("struggle-banner");

  const hudPlayer = $("hud-player");
  const hudAttempt = $("hud-attempt");
  const hudFound = $("hud-found");
  const hudScore = $("hud-score");
  const hudTimer = $("hud-timer");

  const welcomeModal = $("welcome-modal");
  const welcomeTitle = $("welcome-title");
  const pauseModal = $("pause-modal");
  const helpModal = $("help-modal");
  const winModal = $("win-modal");
  const rankingModal = $("ranking-modal");
  const adminModal = $("admin-modal");
  const bossOverlay = $("boss-overlay");

  const btnPause = $("btn-pause");
  const btnSurrender = $("btn-surrender");

  // ---------------- ESTADO EN MEMORIA ----------------
  let currentPlayer = null; // { slug, name }
  let state = null;
  let timerInterval = null;
  let lastTickTs = null;
  let toastTimeout = null;
  let soundEnabled = true;
  let bossActive = false;
  let bossInterval = null;
  let introActive = false;
  let introTimers = [];
  let adminToken = sessionStorage.getItem("arbol2026_admin_token") || null;
  let adminForceUnlocked = false;
  let chatHistory = [];
  let chatBusy = false;
  let helpMode = "help";
  let helpReturnToPause = false;
  let struggleHintShown = false;
  let lastCloudSyncTs = 0;
  let activeResetEpoch = 0;

  // ---------------- AUDIO SINTÉTICO (WebAudio API) ----------------
  let audioCtx = null;
  function getAudioCtx() {
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) audioCtx = new AC();
    }
    if (audioCtx && audioCtx.state === "suspended") {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function playTone(freq, duration, type = "sine", vol = 0.12, delay = 0) {
    if (!soundEnabled) return;
    const ctx = getAudioCtx();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(vol, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  function sfxGood() {
    playTone(523.25, 0.14, "triangle", 0.14, 0);
    playTone(659.25, 0.18, "triangle", 0.14, 0.08);
  }

  function sfxBad() {
    playTone(230, 0.16, "sawtooth", 0.09, 0);
    playTone(175, 0.24, "sawtooth", 0.09, 0.1);
  }

  function sfxFake() {
    playTone(392, 0.1, "sine", 0.12, 0);
    playTone(587.33, 0.1, "sine", 0.12, 0.09);
    playTone(440, 0.16, "sine", 0.12, 0.18);
  }

  function sfxWin() {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
      playTone(f, 0.28, "triangle", 0.15, i * 0.1);
    });
  }

  function sfxTick() {
    playTone(660, 0.07, "sine", 0.07, 0);
  }

  function sfxFlip() {
    playTone(440, 0.14, "triangle", 0.1, 0);
    playTone(587.33, 0.16, "triangle", 0.1, 0.08);
    playTone(783.99, 0.2, "triangle", 0.11, 0.16);
  }

  // ---------------- UTILIDADES ----------------
  function normalizeSlug(str) {
    return (str || "")
      .trim()
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/\s+/g, "");
  }

  function shuffle(arr) {
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function formatTime(ms) {
    const safe = Math.max(0, Math.floor(ms));
    const totalTenths = Math.floor(safe / 100);
    const tenths = totalTenths % 10;
    const totalSec = Math.floor(totalTenths / 10);
    const secs = totalSec % 60;
    const mins = Math.floor(totalSec / 60);
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}.${tenths}`;
  }

  function formatScore(num) {
    return Number.isInteger(num) ? String(num) : num.toFixed(1);
  }

  function showToast(msg, kind = "good") {
    feedbackToast.textContent = msg;
    feedbackToast.className = `feedback-toast show ${kind}`;
    clearTimeout(toastTimeout);
    toastTimeout = setTimeout(() => {
      feedbackToast.classList.remove("show");
    }, 2200);
  }

  // ---------------- PERSISTENCIA LOCAL DEL JUGADOR ----------------
  function stateKey(slug) {
    return `arbol2026_state_${slug}`;
  }

  function createFreshState(prevAssignment = null, nextAttempt = 1) {
    let assignment;
    if (prevAssignment && prevAssignment.length === CFG.BUBBLE_SLOTS.length) {
      // Desquite: mantiene las posiciones pero mueve 1 personaje (el Bebé Travieso)
      assignment = prevAssignment.slice();
      swapTricksterInAssignment(assignment, -1);
    } else {
      assignment = shuffle(CFG.CHARACTERS.map((c) => c.id));
    }

    return {
      assignment,
      discoveredReal: [],
      seenAll: [],
      score: 0,
      errors: 0,
      elapsedMs: 0,
      trickTriggered: false,
      attempt: nextAttempt,
      started: false,
      finished: false,
      surrendered: false,
      paused: false,
      pausedAt: null,
      openSlot: null,
      createdAt: Date.now(),
      resetEpoch: activeResetEpoch,
      updatedAt: Date.now()
    };
  }

  function loadState(slug) {
    try {
      const raw = localStorage.getItem(stateKey(slug));
      if (!raw) return createFreshState();
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed.assignment) || parsed.assignment.length !== CFG.BUBBLE_SLOTS.length) {
        return createFreshState();
      }
      return {
        ...createFreshState(),
        ...parsed,
        surrendered: Boolean(parsed.surrendered),
        paused: Boolean(parsed.paused),
        createdAt: Number(parsed.createdAt) || 0,
        resetEpoch: Number(parsed.resetEpoch) || 0,
        updatedAt: Number(parsed.updatedAt) || 0
      };
    } catch {
      return createFreshState();
    }
  }

  function saveState() {
    if (!currentPlayer || !state) return;
    state.updatedAt = Date.now();
    try {
      localStorage.setItem(stateKey(currentPlayer.slug), JSON.stringify(state));
    } catch {
      // ignorar si storage está lleno o bloqueado
    }
  }

  // ---------------- SINCRONIZACIÓN DE PAUSA EN LA NUBE (KV) ----------------
  function isAnyBlockingModalOpen() {
    return (
      !welcomeModal.classList.contains("hidden") ||
      !pauseModal.classList.contains("hidden") ||
      !helpModal.classList.contains("hidden")
    );
  }

  function updateGameActionButtons() {
    const canPauseOrSurrender = Boolean(state && state.started && !state.finished && !introActive);
    if (btnSurrender) btnSurrender.classList.toggle("hidden", !canPauseOrSurrender);
    if (btnPause) btnPause.disabled = !canPauseOrSurrender;
  }

  async function fetchCloudProgress(slug) {
    if (!CFG.API_URL || !slug) return null;
    const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    const tid = ctrl ? setTimeout(() => ctrl.abort(), 3500) : null;
    try {
      const res = await fetch(
        `${CFG.API_URL.replace(/\/$/, "")}/api/progress?slug=${encodeURIComponent(slug)}`,
        ctrl ? { signal: ctrl.signal } : {}
      );
      if (!res.ok) return null;
      const data = await res.json();
      if (!data) return null;
      const progress =
        data.progress && Array.isArray(data.progress.assignment) ? data.progress : null;
      return {
        progress,
        resetAt: Number(data.resetAt) || 0
      };
    } catch {
      return null;
    } finally {
      if (tid) clearTimeout(tid);
    }
  }

  async function syncProgressToCloud(progressState, { keepalive = false } = {}) {
    if (!CFG.API_URL || !currentPlayer) return false;
    lastCloudSyncTs = Date.now();
    try {
      const payload =
        progressState === null
          ? { slug: currentPlayer.slug, progress: null }
          : {
              slug: currentPlayer.slug,
              progress: {
                assignment: progressState.assignment,
                discoveredReal: progressState.discoveredReal,
                seenAll: progressState.seenAll,
                score: progressState.score,
                errors: progressState.errors,
                elapsedMs: Math.round(progressState.elapsedMs),
                trickTriggered: Boolean(progressState.trickTriggered),
                attempt: progressState.attempt,
                started: Boolean(progressState.started),
                paused: Boolean(progressState.paused),
                pausedAt: progressState.pausedAt || new Date().toISOString(),
                createdAt: Number(progressState.createdAt) || Number(progressState.updatedAt) || Date.now(),
                resetEpoch: Number(progressState.resetEpoch) || activeResetEpoch,
                updatedAt: Number(progressState.updatedAt) || Date.now()
              }
            };
      const res = await fetch(`${CFG.API_URL.replace(/\/$/, "")}/api/progress`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        keepalive
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  // Intercambia la posición del Bebé Travieso con otra burbuja distinta a excludeSlot
  function swapTricksterInAssignment(assignment, excludeSlot) {
    const tricksterChar = CFG.CHARACTERS.find((c) => c.isTrickster);
    if (!tricksterChar) return false;
    const bebeSlot = assignment.indexOf(tricksterChar.id);
    if (bebeSlot === -1 || bebeSlot === excludeSlot) return false;

    const candidates = [];
    for (let i = 0; i < assignment.length; i++) {
      if (i !== bebeSlot && i !== excludeSlot) {
        candidates.push(i);
      }
    }
    if (!candidates.length) return false;
    const targetSlot = candidates[Math.floor(Math.random() * candidates.length)];
    [assignment[bebeSlot], assignment[targetSlot]] = [assignment[targetSlot], assignment[bebeSlot]];
    return true;
  }

  // ---------------- CRONÓMETRO ----------------
  function startTimer() {
    if (timerInterval || !state || state.finished || state.paused || bossActive || introActive) return;
    lastTickTs = performance.now();
    timerInterval = setInterval(() => {
      if (!state || state.finished || state.paused || bossActive) return;
      const now = performance.now();
      state.elapsedMs += now - lastTickTs;
      lastTickTs = now;
      hudTimer.textContent = formatTime(state.elapsedMs);
    }, 100);
  }

  function pauseTimer() {
    if (timerInterval) {
      if (lastTickTs && state && !state.finished) {
        state.elapsedMs += performance.now() - lastTickTs;
      }
      clearInterval(timerInterval);
      timerInterval = null;
      lastTickTs = null;
      saveState();
    }
  }

  // ---------------- RENDER DEL TABLERO Y HUD ----------------
  function updateHud() {
    if (!currentPlayer || !state) return;
    hudPlayer.textContent = `👤 ${currentPlayer.name}`;
    hudAttempt.textContent = `Intento #${state.attempt}`;
    hudFound.textContent = `${state.discoveredReal.length} / ${TOTAL_REAL}`;
    hudScore.textContent = formatScore(state.score);
    hudTimer.textContent = formatTime(state.elapsedMs);
  }

  function renderBubbles() {
    bubblesLayer.innerHTML = "";
    CFG.BUBBLE_SLOTS.forEach((slot, index) => {
      const charId = state.assignment[index];
      const char = CHAR_MAP[charId];

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "bubble-slot";
      btn.dataset.slot = String(index);
      btn.style.left = `${slot.cx}%`;
      btn.style.top = `${slot.cy}%`;
      btn.style.width = `${slot.w}%`;
      btn.style.height = `${slot.h}%`;
      btn.setAttribute("aria-label", `Burbuja ${index + 1}`);

      if (state.openSlot === index) {
        btn.classList.add("is-open");
      }
      if (char.type === "fake") {
        btn.classList.add("is-fake-char");
      }

      btn.innerHTML = `
        <div class="bubble-face">
          <img src="${char.img}" alt="${char.name}" draggable="false" />
        </div>
        <span class="bubble-label">${char.name}</span>
      `;

      btn.addEventListener("click", () => handleBubbleClick(index));
      bubblesLayer.appendChild(btn);
    });
  }

  function refreshBubbleVisuals(errorSlot = -1) {
    const nodes = bubblesLayer.querySelectorAll(".bubble-slot");
    nodes.forEach((node) => {
      const idx = Number(node.dataset.slot);
      const char = CHAR_MAP[state.assignment[idx]];
      const img = node.querySelector("img");
      const lbl = node.querySelector(".bubble-label");
      if (img && img.getAttribute("src") !== char.img) {
        img.setAttribute("src", char.img);
        img.setAttribute("alt", char.name);
      }
      if (lbl && lbl.textContent !== char.name) {
        lbl.textContent = char.name;
      }

      node.classList.toggle("is-open", state.openSlot === idx);
      node.classList.toggle("is-fake-char", char.type === "fake");
      node.classList.remove("is-error");
      if (idx === errorSlot) {
        void node.offsetWidth; // reflow para reiniciar animación
        node.classList.add("is-error");
      }
    });
  }

  // ---------------- PANTALLA COMPLETA & VISIBILIDAD ADMIN ----------------
  function enterFullscreen() {
    const el = document.documentElement;
    if (document.fullscreenElement || document.webkitFullscreenElement) return;
    if (el.requestFullscreen) {
      el.requestFullscreen().catch(() => {});
    } else if (el.webkitRequestFullscreen) {
      try { el.webkitRequestFullscreen(); } catch {}
    }
  }

  function toggleFullscreen() {
    if (document.fullscreenElement || document.webkitFullscreenElement) {
      if (document.exitFullscreen) {
        document.exitFullscreen().catch(() => {});
      } else if (document.webkitExitFullscreen) {
        try { document.webkitExitFullscreen(); } catch {}
      }
    } else {
      enterFullscreen();
    }
  }

  function syncAdminOnlyControls() {
    const btnResetFixed = $("btn-reset-fixed");
    if (!btnResetFixed) return;
    const isAdmin = Boolean(adminToken) || (currentPlayer && normalizeSlug(currentPlayer.slug) === "alex");
    btnResetFixed.classList.toggle("hidden", !isAdmin);
  }

  // ---------------- SECUENCIA INTRO (3 SEGUNDOS DE CARAS -> GIRO AL ÁRBOL) ----------------
  function clearIntroTimers() {
    introTimers.forEach((t) => clearTimeout(t));
    introTimers = [];
  }

  function runIntroSequence() {
    if (!state || state.finished || introActive) return;
    clearIntroTimers();
    introActive = true;

    const previewSecs = Math.max(1, Number(CFG.INTRO_PREVIEW_SECONDS) || 3);
    const nodes = Array.from(bubblesLayer.querySelectorAll(".bubble-slot"));

    bubblesLayer.classList.add("is-intro");
    nodes.forEach((node) => {
      node.classList.remove("is-open", "is-flipping", "is-error");
      node.classList.add("is-preview");
    });

    introBanner.textContent = `👀 ¡Memoriza las caras! · ${previewSecs}s`;
    introBanner.classList.remove("hidden");
    sfxTick();

    for (let s = 1; s < previewSecs; s++) {
      const remaining = previewSecs - s;
      const tid = setTimeout(() => {
        if (!introActive) return;
        introBanner.textContent = `👀 ¡Memoriza las caras! · ${remaining}s`;
        sfxTick();
      }, s * 1000);
      introTimers.push(tid);
    }

    // Al cumplirse los 3 segundos: giran y se incorporan al árbol
    const flipStartId = setTimeout(() => {
      if (!introActive) return;
      introBanner.textContent = "✨ ¡Giran y se incorporan al árbol!";
      sfxFlip();

      nodes.forEach((node, idx) => {
        node.style.setProperty("--flip-delay", `${idx * 25}ms`);
        node.classList.remove("is-preview");
        node.classList.add("is-flipping");
      });

      const totalFlipMs = 740 + nodes.length * 25;
      const finishIntroId = setTimeout(() => {
        nodes.forEach((node) => {
          node.classList.remove("is-flipping", "is-preview");
          node.style.removeProperty("--flip-delay");
        });
        bubblesLayer.classList.remove("is-intro");
        introBanner.classList.add("hidden");
        introActive = false;

        if (state && !state.finished) {
          state.started = true;
          state.paused = false;
          saveState();
          updateGameActionButtons();
          if (!bossActive && !document.hidden && !isAnyBlockingModalOpen()) {
            startTimer();
          }
          showToast(`🎄 ¡Comenzó el juego! Encuentra a los ${TOTAL_REAL} reales.`, "good");
        }
      }, totalFlipMs);
      introTimers.push(finishIntroId);
    }, previewSecs * 1000);
    introTimers.push(flipStartId);
  }

  // ---------------- MECÁNICA PRINCIPAL AL TOCAR BURBUJA ----------------
  function handleBubbleClick(slotIndex) {
    if (!state || state.finished || state.paused || bossActive || introActive || isAnyBlockingModalOpen()) return;

    if (!state.started) {
      state.started = true;
      updateGameActionButtons();
      startTimer();
    }

    // Si toca la misma burbuja que ya está abierta, simplemente la cierra sin penalizar
    if (state.openSlot === slotIndex) {
      state.openSlot = null;
      refreshBubbleVisuals();
      saveState();
      return;
    }

    // Al tocar la nueva burbuja, la anterior se cierra automáticamente
    state.openSlot = slotIndex;
    const charId = state.assignment[slotIndex];
    const char = CHAR_MAP[charId];
    let errorSlot = -1;

    if (state.seenAll.includes(charId)) {
      // Repetido: -0.5 puntos
      state.score = Math.round((state.score - 0.5) * 10) / 10;
      state.errors += 1;
      errorSlot = slotIndex;
      sfxBad();
      showToast(`-0.5 pts · ¡Ya habías visto a ${char.name}!`, "bad");
    } else {
      state.seenAll.push(charId);
      if (char.type === "real") {
        state.discoveredReal.push(charId);
        state.score = Math.round((state.score + 1) * 10) / 10;
        sfxGood();
        showToast(`+1 pt · ¡Descubriste a ${char.name}!`, "good");
      } else {
        // Personaje inventado (Viejo Pascuero / Reno): 0 pts primera vez
        sfxFake();
        showToast(char.quip || `¡${char.name} se coló en el árbol!`, "fake");
      }
    }

    // Trampa silenciosa del Bebé Travieso a mitad de partida (al llevar >= 4 reales)
    if (
      !state.trickTriggered &&
      state.discoveredReal.length >= 4 &&
      state.discoveredReal.length < TOTAL_REAL
    ) {
      const swapped = swapTricksterInAssignment(state.assignment, slotIndex);
      if (swapped) {
        state.trickTriggered = true;
      }
    }

    refreshBubbleVisuals(errorSlot);
    updateHud();
    saveState();

    // Sugerencia suave si acumula varios errores
    if (!struggleHintShown && state.errors >= 3 && state.discoveredReal.length < TOTAL_REAL) {
      struggleHintShown = true;
      struggleBanner.classList.remove("hidden");
    }

    // ¿Descubrió a todos los personajes reales?
    if (state.discoveredReal.length >= TOTAL_REAL) {
      finishGame();
    }
  }

  function configureEndModal({ surrendered = false } = {}) {
    const badge = $("win-badge");
    const title = $("win-title");
    const trickBox = $("win-trick-box");
    if (surrendered) {
      badge.textContent = "🏳️ PARTIDA TERMINADA";
      title.textContent = `¡Buen intento, ${currentPlayer.name}!`;
      trickBox.innerHTML =
        `👀 <strong>¡Árbol revelado!</strong> Descubriste <strong>${state.discoveredReal.length} de ${TOTAL_REAL}</strong> personajes reales. ` +
        `👶 El <strong>Bebé Travieso</strong> cambia una burbuja de lugar a mitad de partida. ¡Puedes pedir <strong>Desquite</strong> cuando quieras!`;
    } else {
      badge.textContent = "🎉 ¡LO LOGRASTE!";
      title.textContent = "¡Descubriste a todos!";
      trickBox.innerHTML =
        `👶 <strong>¡Travesura revelada!</strong> El <strong>Bebé del gorro navideño</strong> se cambió de burbuja en secreto durante tu partida.`;
    }
  }

  // ---------------- PAUSA Y REANUDACIÓN ----------------
  function pauseGame({ fromResume = false } = {}) {
    if (introActive || !state || !state.started || state.finished) return;
    pauseTimer();
    state.openSlot = null;
    state.paused = true;
    state.pausedAt = new Date().toISOString();
    refreshBubbleVisuals();
    if (!fromResume) {
      saveState();
    }

    treeStage.classList.add("is-paused");
    struggleBanner.classList.add("hidden");
    helpModal.classList.add("hidden");

    $("pause-title").textContent = fromResume
      ? `¡Bienvenido de vuelta, ${currentPlayer.name}!`
      : "Partida pausada";
    $("pause-found").textContent = `${state.discoveredReal.length} / ${TOTAL_REAL}`;
    $("pause-score").textContent = formatScore(state.score);
    $("pause-time").textContent = formatTime(state.elapsedMs);

    const statusEl = $("pause-save-status");
    if (fromResume) {
      statusEl.textContent = CFG.API_URL
        ? "☁️ Tu progreso está sincronizado. Toca Reanudar cuando estés listo."
        : "💾 Tu progreso está guardado en este navegador.";
    } else if (CFG.API_URL) {
      statusEl.textContent = "☁️ Guardando tu partida en la nube...";
      syncProgressToCloud(state).then((ok) => {
        statusEl.textContent = ok
          ? "☁️ Guardada en la nube. Puedes cerrar y volver más tarde con tu link (incluso desde otro dispositivo)."
          : "💾 Guardada en este navegador (sin conexión con la nube por ahora).";
      });
    } else {
      statusEl.textContent = "💾 Guardada en este navegador.";
    }

    pauseModal.classList.remove("hidden");
    updateGameActionButtons();
  }

  function resumeGame() {
    if (!state || state.finished) return;
    pauseModal.classList.add("hidden");
    helpModal.classList.add("hidden");
    treeStage.classList.remove("is-paused");
    state.paused = false;
    state.pausedAt = null;
    saveState();
    updateGameActionButtons();
    if (!bossActive && !document.hidden) {
      startTimer();
    }
  }

  // ---------------- MINICHAT DE AYUDA IA Y FLUJO DE RENDIRSE ----------------
  function renderChatLog({ typing = false } = {}) {
    const log = $("help-chat-log");
    log.innerHTML = "";
    chatHistory.forEach((msg) => {
      const div = document.createElement("div");
      div.className = `chat-msg ${msg.role === "user" ? "is-user" : "is-bot"}`;
      div.textContent = msg.content;
      log.appendChild(div);
    });
    if (typing) {
      const div = document.createElement("div");
      div.className = "chat-msg is-bot is-typing";
      div.textContent = "Pensando...";
      log.appendChild(div);
    }
    log.scrollTop = log.scrollHeight;
  }

  function getInitialHelpGreeting(mode) {
    const found = state ? state.discoveredReal.length : 0;
    const errors = state ? state.errors : 0;
    if (mode === "surrender") {
      return `¡Ánimo, ${currentPlayer.name}! Ya encontraste ${found} de ${TOTAL_REAL} personajes reales. ¿Qué es lo que te está costando o qué no entiendes del juego? Si prefieres, puedes seguir, pedir Desquite o rendirte abajo.`;
    }
    if (mode === "struggle") {
      return `¡Tranquilo, ${currentPlayer.name}! Llevas ${found} de ${TOTAL_REAL} reales y ${errors} repeticiones (eso es súper normal). ¿Quieres que te explique alguna regla o te dé un truco para memorizar mejor?`;
    }
    if (mode === "pause") {
      return `Tu partida quedó en pausa y guardada. ¿Tienes alguna duda sobre las reglas, el puntaje o cómo seguir?`;
    }
    return `¡Hola, ${currentPlayer.name}! Soy el Duende Ayudante del Árbol de la Vida. Pregúntame lo que no entiendas o pídeme un consejo (no veo las posiciones, ¡pero conozco todos los trucos!).`;
  }

  function openHelpModal(mode = "help", { returnToPause = false } = {}) {
    if (introActive || !currentPlayer) return;
    helpMode = mode;
    helpReturnToPause = returnToPause;

    if (state && state.started && !state.finished) {
      pauseTimer();
      state.openSlot = null;
      refreshBubbleVisuals();
      treeStage.classList.add("is-paused");
    }

    struggleBanner.classList.add("hidden");
    if (returnToPause) pauseModal.classList.add("hidden");

    const titleEl = $("help-title");
    const encBox = $("help-encourage-box");
    const encText = $("help-encourage-text");
    const surrenderZone = $("help-surrender-zone");
    const confirmBox = $("surrender-confirm-box");
    const step1Btn = $("btn-surrender-step1");

    confirmBox.classList.add("hidden");
    step1Btn.classList.remove("hidden");

    const activeGame = Boolean(state && state.started && !state.finished);
    surrenderZone.classList.toggle("hidden", !activeGame);

    if (mode === "surrender" && activeGame) {
      titleEl.textContent = "🎄 ¡No te rindas todavía!";
      encText.innerHTML =
        `Llevas <strong>${state.discoveredReal.length} de ${TOTAL_REAL}</strong> personajes reales y <strong>${formatScore(state.score)} pts</strong>. ` +
        `¿Algo te confunde o te apetece un respiro? Prueba preguntarme abajo o elige una opción rápida:`;
      encBox.classList.remove("hidden");
    } else if (mode === "struggle" && activeGame) {
      titleEl.textContent = "💡 ¿Necesitas una mano?";
      encText.innerHTML =
        `No pasa nada si repetiste algunas burbujas: ¡en este árbol hay una travesura escondida! Pregúntame abajo o retoma cuando quieras.`;
      encBox.classList.remove("hidden");
    } else {
      titleEl.textContent = "💬 Duende Ayudante";
      encBox.classList.add("hidden");
    }

    if (!chatHistory.length || mode === "surrender") {
      const greeting = getInitialHelpGreeting(mode);
      if (!chatHistory.length || chatHistory[chatHistory.length - 1].content !== greeting) {
        chatHistory.push({ role: "assistant", content: greeting });
      }
    }

    renderChatLog();
    helpModal.classList.remove("hidden");
    $("help-chat-input").focus();
  }

  function closeHelpModal() {
    helpModal.classList.add("hidden");
    if (helpReturnToPause || (state && state.paused)) {
      if (state && state.started && !state.finished) {
        pauseModal.classList.remove("hidden");
        treeStage.classList.add("is-paused");
      }
      return;
    }
    treeStage.classList.remove("is-paused");
    if (state && state.started && !state.finished && !bossActive && !document.hidden) {
      startTimer();
    }
  }

  function localHelpFallback(userText) {
    const q = userText.toLowerCase();
    if (q.includes("punto") || q.includes("resta") || q.includes("0.5") || q.includes("0,5") || q.includes("error")) {
      return "Cada personaje real nuevo suma +1 punto. Si vuelves a abrir cualquiera que ya viste (real o colado), te resta -0.5. Tip: toca siempre la misma abierta si solo quieres cerrarla, eso no penaliza.";
    }
    if (q.includes("movi") || q.includes("cambio") || q.includes("bebe") || q.includes("bebé") || q.includes("trampa")) {
      return "¡Buen ojo! Después de encontrar 4 personajes reales, el Bebé Travieso cambia de lugar una burbuja en secreto. No es tu imaginación: sigue avanzando por zonas para ubicarlos.";
    }
    if (q.includes("regla") || q.includes("entiendo") || q.includes("como") || q.includes("cómo")) {
      return "Hay 12 burbujas: 10 reales (9 familiares + el Bebé Travieso) y 2 colados (Viejo Pascuero y Reno). Abre sin repetir para sumar +1; los colados no suman ni restan la primera vez, pero repetir cualquiera quita -0.5.";
    }
    if (q.includes("consejo") || q.includes("ganar") || q.includes("tip") || q.includes("truco")) {
      return "Recorre el árbol en orden (de arriba hacia abajo y de izquierda a derecha) y repite mentalmente los nombres por fila. También puedes pausar (⏸️) un momento para despejarte.";
    }
    return `¡Ánimo, ${currentPlayer.name}! Recorre el árbol por zonas (arriba, centro y abajo) para no repetir burbujas. Si quieres, pausa con ⏸️ para retomar más tarde o pide Desquite (🔄) cuando quieras.`;
  }

  async function sendHelpMessage(rawText) {
    const text = String(rawText || "").trim();
    if (!text || chatBusy || !currentPlayer) return;

    chatBusy = true;
    const sendBtn = $("help-chat-send");
    const input = $("help-chat-input");
    sendBtn.disabled = true;
    input.value = "";

    chatHistory.push({ role: "user", content: text });
    renderChatLog({ typing: true });

    let reply = "";
    if (CFG.API_URL) {
      const seenFakes = state
        ? state.seenAll
            .map((id) => CHAR_MAP[id])
            .filter((c) => c && c.type === "fake")
            .map((c) => c.name)
        : [];
      try {
        const res = await fetch(`${CFG.API_URL.replace(/\/$/, "")}/api/help-chat`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            slug: currentPlayer.slug,
            messages: chatHistory.slice(-8),
            context: {
              playerName: currentPlayer.name,
              foundCount: state ? state.discoveredReal.length : 0,
              totalReal: TOTAL_REAL,
              score: state ? state.score : 0,
              errors: state ? state.errors : 0,
              elapsedSec: state ? Math.round(state.elapsedMs / 1000) : 0,
              attempt: state ? state.attempt : 1,
              seenFakes,
              mode: helpMode
            }
          })
        });
        if (res.ok) {
          const data = await res.json();
          if (data && data.reply) reply = String(data.reply).trim();
        }
      } catch {
        // usar fallback local
      }
    }

    if (!reply) {
      reply = localHelpFallback(text);
    }

    chatHistory.push({ role: "assistant", content: reply });
    chatBusy = false;
    sendBtn.disabled = false;
    renderChatLog();
  }

  async function surrenderGame() {
    if (!state || state.finished || introActive) return;
    pauseTimer();
    clearIntroTimers();

    helpModal.classList.add("hidden");
    pauseModal.classList.add("hidden");
    struggleBanner.classList.add("hidden");
    treeStage.classList.remove("is-paused");

    state.finished = true;
    state.surrendered = true;
    state.paused = false;
    state.pausedAt = null;
    state.openSlot = null;
    saveState();
    syncProgressToCloud(null);

    revealAllBubbles();
    updateGameActionButtons();
    showToast("🏳️ Partida terminada. Mira dónde estaba cada personaje.", "fake");

    configureEndModal({ surrendered: true });
    $("win-score").textContent = formatScore(state.score);
    $("win-time").textContent = formatTime(state.elapsedMs);
    $("win-errors").textContent = String(state.errors);
    $("win-save-status").textContent = "Guardando resultado en el ranking...";

    setTimeout(() => {
      if (state && state.finished) {
        winModal.classList.remove("hidden");
      }
    }, 1200);

    const ok = await submitScore({
      slug: currentPlayer.slug,
      name: currentPlayer.name,
      score: state.score,
      timeMs: Math.round(state.elapsedMs),
      errors: state.errors,
      attempts: state.attempt,
      surrendered: true,
      foundCount: state.discoveredReal.length
    });

    const rankData = await fetchRankingData({ asAdmin: false });
    if (ok) {
      $("win-save-status").textContent = rankData.locked
        ? `🔒 Registrado como "Se rindió" (${rankData.playedCount} de ${rankData.totalPlayers} ya jugaron). Puedes pedir Desquite para completar el árbol.`
        : "✅ Registrado en el ranking. ¡Puedes pedir Desquite cuando quieras para mejorar!";
    } else {
      $("win-save-status").textContent = rankData.locked
        ? `🔒 Guardado localmente como "Se rindió" (${rankData.playedCount} de ${rankData.totalPlayers} ya jugaron).`
        : "⚠️ Guardado en este navegador. Puedes pedir Desquite cuando quieras.";
    }
  }

  function revealAllBubbles() {
    if (state) state.openSlot = null;
    refreshBubbleVisuals();
    bubblesLayer.classList.add("is-revealed");
  }

  function hideRevealedBubbles() {
    bubblesLayer.classList.remove("is-revealed");
  }

  async function finishGame() {
    pauseTimer();
    struggleBanner.classList.add("hidden");
    pauseModal.classList.add("hidden");
    helpModal.classList.add("hidden");
    treeStage.classList.remove("is-paused");

    state.finished = true;
    state.surrendered = false;
    state.paused = false;
    state.pausedAt = null;
    state.openSlot = null;
    saveState();
    syncProgressToCloud(null);
    updateGameActionButtons();
    sfxWin();
    revealAllBubbles();
    showToast("🎉 ¡Los descubriste a todos! Mira dónde estaba cada personaje.", "good");

    configureEndModal({ surrendered: false });
    $("win-score").textContent = formatScore(state.score);
    $("win-time").textContent = formatTime(state.elapsedMs);
    $("win-errors").textContent = String(state.errors);
    $("win-save-status").textContent = "Guardando tu puntaje en el ranking...";

    // Dejar 1.8s para ver todas las caras reveladas en el árbol antes de abrir el modal
    const modalTimer = setTimeout(() => {
      if (state && state.finished) {
        winModal.classList.remove("hidden");
      }
    }, 1800);

    const ok = await submitScore({
      slug: currentPlayer.slug,
      name: currentPlayer.name,
      score: state.score,
      timeMs: Math.round(state.elapsedMs),
      errors: state.errors,
      attempts: state.attempt,
      surrendered: false,
      foundCount: state.discoveredReal.length
    });

    const rankData = await fetchRankingData({ asAdmin: false });
    if (ok) {
      $("win-save-status").textContent = rankData.locked
        ? `🔒 Puntaje guardado en secreto (${rankData.playedCount} de ${rankData.totalPlayers} ya jugaron). El ranking se revelará cuando todos terminen.`
        : "✅ Puntaje registrado. ¡Todos jugaron, ya puedes ver el ranking!";
    } else {
      $("win-save-status").textContent = rankData.locked
        ? `🔒 Guardado en este navegador en secreto (${rankData.playedCount} de ${rankData.totalPlayers} ya jugaron).`
        : "⚠️ Guardado en este navegador (ranking remoto no configurado aún).";
    }
    void modalTimer;
  }

  function startRematch() {
    if (introActive) return;
    pauseTimer();
    hideRevealedBubbles();
    winModal.classList.add("hidden");
    pauseModal.classList.add("hidden");
    helpModal.classList.add("hidden");
    struggleBanner.classList.add("hidden");
    treeStage.classList.remove("is-paused");
    struggleHintShown = false;
    chatHistory = [];

    const prevAssignment = state ? state.assignment : null;
    const nextAttempt = (state ? state.attempt : 0) + 1;
    state = createFreshState(prevAssignment, nextAttempt);
    state.started = true;
    saveState();
    syncProgressToCloud(null);
    renderBubbles();
    updateHud();
    updateGameActionButtons();
    startTimer();
    showToast("🔄 ¡Desquite iniciado! (Ojo: algo cambió de lugar...)", "fake");
  }

  function resetGameFixed() {
    if (introActive || !state) return;
    pauseTimer();
    hideRevealedBubbles();
    winModal.classList.add("hidden");
    pauseModal.classList.add("hidden");
    helpModal.classList.add("hidden");
    struggleBanner.classList.add("hidden");
    treeStage.classList.remove("is-paused");
    struggleHintShown = false;
    chatHistory = [];

    const fixedAssignment = state.assignment.slice();
    const nextAttempt = (state.attempt || 1) + 1;
    state = createFreshState(null, nextAttempt);
    state.assignment = fixedAssignment;
    state.started = true;
    saveState();
    syncProgressToCloud(null);
    renderBubbles();
    updateHud();
    updateGameActionButtons();
    startTimer();
    showToast("🔁 ¡Juego reiniciado! Los personajes se mantienen fijos.", "good");
  }

  // ---------------- BOTÓN "SI VIENE EL JEFE" (EXCEL 5 SEGUNDOS) ----------------
  function buildFakeExcelRows() {
    const tbody = $("excel-tbody");
    if (tbody.children.length > 0) return;

    const rows = [
      { cls: "hdr-row", cells: ["Centro Costo", "Partida Presupuestaria", "Presup. Q3", "Real Q3", "Proy. Q4", "Variación %", "Estado"] },
      { cells: ["CC-101", "Infraestructura Cloud & Licencias", "$1.850.000", "$1.792.400", "$1.910.000", "3,2%", "Aprobado"] },
      { cells: ["CC-102", "Operaciones y Logística Norte", "$4.320.000", "$4.415.800", "$4.280.000", "-0,9%", "En revisión"] },
      { cells: ["CC-103", "Servicios Profesionales Externos", "$2.150.000", "$2.080.000", "$2.210.000", "2,8%", "Aprobado"] },
      { cells: ["CC-104", "Mantenimiento Preventivo Equipos", "$980.000", "$945.200", "$1.020.000", "4,1%", "Aprobado"] },
      { cells: ["CC-105", "Capacitación y Certificaciones", "$1.400.000", "$1.210.000", "$1.350.000", "-3,6%", "Pendiente"] },
      { cells: ["CC-106", "Marketing Digital y Campañas", "$3.600.000", "$3.720.500", "$3.890.000", "8,1%", "En revisión"] },
      { cells: ["CC-107", "Suministros de Oficina y Varios", "$540.000", "$518.900", "$560.000", "3,7%", "Aprobado"] },
      { cells: ["CC-108", "Seguridad Informática y Respaldos", "$2.450.000", "$2.450.000", "$2.600.000", "6,1%", "Aprobado"] },
      { cells: ["CC-109", "Contingencia Operacional Q4", "$1.200.000", "$980.000", "$1.150.000", "-4,2%", "Aprobado"] },
      { cells: ["CC-110", "Auditoría Interna Anual", "$1.650.000", "$1.650.000", "$1.700.000", "3,0%", "Aprobado"] },
      { cls: "total-row", cells: ["TOTAL", "Consolidado Operacional Q4", "$20.140.000", "$19.762.800", "$20.670.000", "2,6%", "OK"] },
      { cells: ["", "", "", "", "", "", ""] },
      { cells: ["Nota:", "Cifras en CLP sin IVA. Revisado para comité de gerencia.", "", "", "", "", ""] }
    ];

    rows.forEach((row, idx) => {
      const tr = document.createElement("tr");
      if (row.cls) tr.className = row.cls;
      const tdNum = document.createElement("td");
      tdNum.className = "row-num";
      tdNum.textContent = String(idx + 1);
      tr.appendChild(tdNum);

      row.cells.forEach((val, colIdx) => {
        const td = document.createElement("td");
        td.textContent = val;
        if (colIdx >= 2 && colIdx <= 5 && idx > 0) td.classList.add("num");
        if (idx === 11 && colIdx === 4) td.classList.add("selected-cell");
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    });
  }

  function triggerBossMode() {
    if (bossActive || introActive) return;
    bossActive = true;
    const wasRunning = Boolean(timerInterval);
    pauseTimer();
    buildFakeExcelRows();

    let remaining = CFG.BOSS_KEY_SECONDS || 5;
    $("boss-countdown").textContent = `Listo · ${remaining}s`;
    bossOverlay.classList.remove("hidden");
    bossOverlay.setAttribute("aria-hidden", "false");

    bossInterval = setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        clearInterval(bossInterval);
        bossInterval = null;
        bossOverlay.classList.add("hidden");
        bossOverlay.setAttribute("aria-hidden", "true");
        bossActive = false;
        if (wasRunning && state && state.started && !state.finished && !state.paused && !isAnyBlockingModalOpen()) {
          startTimer();
        }
      } else {
        $("boss-countdown").textContent = `Listo · ${remaining}s`;
      }
    }, 1000);
  }

  // ---------------- API / RANKING (CLOUDFLARE WORKER + FALLBACK LOCAL) ----------------
  const LOCAL_RANKING_KEY = "arbol2026_local_ranking";
  const LOCAL_UNLOCKED_KEY = "arbol2026_local_ranking_unlocked";

  function isBetterResult(next, prev) {
    if (!prev) return true;
    const prevSurr = Boolean(prev.surrendered);
    const nextSurr = Boolean(next.surrendered);
    if (prevSurr && !nextSurr) return true;
    if (!prevSurr && nextSurr) return false;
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

  function getLocalRanking() {
    try {
      const raw = localStorage.getItem(LOCAL_RANKING_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  }

  function saveLocalRanking(list) {
    try {
      localStorage.setItem(LOCAL_RANKING_KEY, JSON.stringify(list));
    } catch {}
  }

  function getLocalRankingUnlocked() {
    try {
      return localStorage.getItem(LOCAL_UNLOCKED_KEY) === "1";
    } catch {
      return false;
    }
  }

  function setLocalRankingUnlocked(val) {
    try {
      localStorage.setItem(LOCAL_UNLOCKED_KEY, val ? "1" : "0");
    } catch {}
  }

  async function fetchRankingData({ asAdmin = false } = {}) {
    if (CFG.API_URL) {
      try {
        const headers = {};
        if (asAdmin && adminToken) {
          headers.Authorization = `Bearer ${adminToken}`;
        }
        const res = await fetch(`${CFG.API_URL.replace(/\/$/, "")}/api/ranking`, { headers });
        if (res.ok) {
          const data = await res.json();
          const totalPlayers = Number(data.totalPlayers) || CFG.INVITED_PLAYERS.length;
          const playedSlugs = Array.isArray(data.playedSlugs)
            ? data.playedSlugs
            : (data.ranking || []).map((r) => r.slug);
          const playedCount = Number.isFinite(Number(data.playedCount))
            ? Number(data.playedCount)
            : playedSlugs.length;
          return {
            locked: Boolean(data.locked),
            forceUnlocked: Boolean(data.forceUnlocked),
            playedCount,
            totalPlayers,
            playedSlugs,
            ranking: sortRanking(data.ranking || [])
          };
        }
      } catch (err) {
        console.warn("Error consultando API ranking, usando local:", err);
      }
    }

    const localList = getLocalRanking();
    const totalPlayers = CFG.INVITED_PLAYERS.length;
    const playedSlugs = localList.map((r) => r.slug).sort();
    const playedCount = playedSlugs.length;
    const forceUnlocked = getLocalRankingUnlocked();
    const secretEnabled = CFG.RANKING_SECRET_UNTIL_ALL_PLAY !== false;
    const locked = secretEnabled && !forceUnlocked && playedCount < totalPlayers;

    return {
      locked,
      forceUnlocked,
      playedCount,
      totalPlayers,
      playedSlugs,
      ranking: locked && !asAdmin ? [] : sortRanking(localList)
    };
  }

  async function adminSetRankingLock(forceUnlocked) {
    setLocalRankingUnlocked(forceUnlocked);
    if (!CFG.API_URL) return;
    try {
      const res = await fetch(`${CFG.API_URL.replace(/\/$/, "")}/api/admin/ranking-lock`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`
        },
        body: JSON.stringify({ forceUnlocked })
      });
      if (res.status === 401) {
        adminToken = null;
        sessionStorage.removeItem("arbol2026_admin_token");
        openAdminModal();
      } else if (res.ok) {
        const data = await res.json().catch(() => null);
        if (data && data.resetAt && (!slug || (currentPlayer && currentPlayer.slug === slug))) {
          activeResetEpoch = Number(data.resetAt) || activeResetEpoch;
        }
      }
    } catch (err) {
      console.warn("Error actualizando estado de ranking remoto:", err);
    }
  }

  async function submitScore(payload) {
    // Siempre guarda también copia local
    const localList = getLocalRanking();
    const idx = localList.findIndex((r) => r.slug === payload.slug);
    const prev = idx >= 0 ? localList[idx] : null;
    const merged = isBetterResult(payload, prev)
      ? { ...payload, updatedAt: new Date().toISOString() }
      : { ...prev, attempts: Math.max(prev.attempts || 1, payload.attempts || 1) };

    if (idx >= 0) localList[idx] = merged;
    else localList.push(merged);
    saveLocalRanking(localList);

    if (!CFG.API_URL) return false;
    try {
      const res = await fetch(`${CFG.API_URL.replace(/\/$/, "")}/api/score`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      return res.ok;
    } catch (err) {
      console.warn("Error enviando puntaje al Worker:", err);
      return false;
    }
  }

  async function openRankingModal() {
    rankingModal.classList.remove("hidden");
    const body = $("ranking-body");
    body.innerHTML = `<p class="loading-text">Cargando ranking...</p>`;
    const data = await fetchRankingData({ asAdmin: false });

    if (data.locked) {
      const pct = Math.min(100, Math.round((data.playedCount / Math.max(1, data.totalPlayers)) * 100));
      const playedSet = new Set(data.playedSlugs.map((s) => normalizeSlug(s)));
      const chipsHtml = CFG.INVITED_PLAYERS.map((p) => {
        const done = playedSet.has(normalizeSlug(p.slug));
        return `<span class="player-status-chip ${done ? "done" : "pending"}">${done ? "✅" : "⏳"} ${escapeHtml(p.name)}</span>`;
      }).join("");

      body.innerHTML = `
        <div class="ranking-locked-box">
          <div class="ranking-locked-icon">🔒</div>
          <div class="ranking-locked-title">¡El ranking se mantiene en secreto!</div>
          <p class="ranking-locked-desc">
            Los puntajes y posiciones se revelarán automáticamente cuando todos los invitados hayan terminado de jugar.
          </p>
          <div class="ranking-progress-wrap">
            <div class="ranking-progress-text">${data.playedCount} de ${data.totalPlayers} jugadores ya completaron el árbol</div>
            <div class="ranking-progress-bar">
              <div class="ranking-progress-fill" style="width: ${pct}%"></div>
            </div>
          </div>
          <div class="ranking-players-grid">${chipsHtml}</div>
        </div>
      `;
      return;
    }

    const list = data.ranking;
    if (!list.length) {
      body.innerHTML = `<p class="loading-text">Aún no hay partidas terminadas. ¡Sé el primero en completar el árbol!</p>`;
      return;
    }

    const medals = ["🥇", "🥈", "🥉"];
    const rowsHtml = list
      .map((r, i) => {
        const isMe = currentPlayer && r.slug === currentPlayer.slug;
        const isSurr = Boolean(r.surrendered);
        const pos = isSurr ? "🏳️" : medals[i] || `${i + 1}.`;
        const tag = isSurr ? `<span class="surrender-tag">Se rindió</span>` : "";
        return `
          <tr class="${isMe ? "is-me" : ""}">
            <td class="rank-medal">${pos}</td>
            <td>${escapeHtml(r.name)}${tag}</td>
            <td><strong>${formatScore(r.score)}</strong></td>
            <td>${formatTime(r.timeMs)}</td>
            <td>${r.errors ?? 0}</td>
          </tr>
        `;
      })
      .join("");

    body.innerHTML = `
      <table class="ranking-table">
        <thead>
          <tr>
            <th>#</th>
            <th>Invitado</th>
            <th>Pts</th>
            <th>Tiempo</th>
            <th>Err</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
    `;
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  // ---------------- PANEL ADMINISTRADOR ----------------
  function openAdminModal() {
    adminModal.classList.remove("hidden");
    $("admin-login-error").classList.add("hidden");
    if (adminToken) {
      showAdminPanel();
    } else {
      $("admin-login-form").classList.remove("hidden");
      $("admin-panel").classList.add("hidden");
      $("admin-user").value = "alex";
      $("admin-pass").value = "";
      $("admin-pass").focus();
    }
  }

  async function handleAdminLogin(e) {
    e.preventDefault();
    const user = $("admin-user").value.trim().toLowerCase();
    const pass = $("admin-pass").value;
    const errEl = $("admin-login-error");
    errEl.classList.add("hidden");

    if (CFG.API_URL) {
      try {
        const res = await fetch(`${CFG.API_URL.replace(/\/$/, "")}/api/admin/login`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ user, pass })
        });
        if (!res.ok) {
          errEl.textContent = "Usuario o contraseña incorrectos.";
          errEl.classList.remove("hidden");
          return;
        }
        const data = await res.json();
        adminToken = data.token;
        sessionStorage.setItem("arbol2026_admin_token", adminToken);
        showAdminPanel();
        return;
      } catch (err) {
        errEl.textContent = "No se pudo conectar con el servidor de ranking.";
        errEl.classList.remove("hidden");
        return;
      }
    }

    // Modo local (sin Worker configurado aún)
    if (user === "alex" && pass === "lolo") {
      adminToken = "local-admin";
      sessionStorage.setItem("arbol2026_admin_token", adminToken);
      showAdminPanel();
    } else {
      errEl.textContent = "Usuario o contraseña incorrectos.";
      errEl.classList.remove("hidden");
    }
  }

  function showAdminPanel() {
    $("admin-login-form").classList.add("hidden");
    $("admin-panel").classList.remove("hidden");
    $("admin-api-badge").textContent = CFG.API_URL
      ? "☁️ Conectado a Cloudflare Worker"
      : "💻 Modo local (sin Worker en config.js)";
    syncAdminOnlyControls();
    renderAdminInvites();
    renderAdminCharacters();
    renderAdminScores();
  }

  function renderAdminCharacters() {
    const container = $("admin-characters-list");
    if (!container) return;
    container.innerHTML = "";
    CFG.CHARACTERS.forEach((char, idx) => {
      const card = document.createElement("div");
      card.className = `admin-char-card${char.type === "fake" ? " is-fake" : ""}`;
      let badge = `#${char.num ?? idx + 1}`;
      if (char.isTrickster) badge = "👶 Trampa";
      else if (char.type === "fake") badge = "🎅 Colado";
      card.innerHTML = `
        <div class="admin-char-avatar">
          <img src="${char.img}" alt="${escapeHtml(char.name)}" />
        </div>
        <span class="admin-char-badge">${badge}</span>
        <div class="admin-char-name">${escapeHtml(char.name)}</div>
      `;
      container.appendChild(card);
    });
  }

  function buildInviteUrl(slug) {
    const url = new URL(window.location.href);
    url.search = `?invitado=${encodeURIComponent(slug)}`;
    url.hash = "";
    return url.toString();
  }

  function renderAdminInvites() {
    const container = $("admin-invites-list");
    container.innerHTML = "";
    CFG.INVITED_PLAYERS.forEach((p) => {
      const link = buildInviteUrl(p.slug);
      const waText = encodeURIComponent(
        `🎄 ¡Hola ${p.name}! Te invito al juego del Árbol de la Vida · Navidad 2026. Entra con tu link personal: ${link}`
      );
      const row = document.createElement("div");
      row.className = "invite-row";
      row.innerHTML = `
        <div class="invite-info">
          <div class="invite-name">${escapeHtml(p.name)}</div>
          <div class="invite-url">${escapeHtml(link)}</div>
        </div>
        <div class="invite-btns">
          <button class="btn btn-secondary btn-sm btn-copy">Copiar</button>
          <a class="btn btn-primary btn-sm" href="https://wa.me/?text=${waText}" target="_blank" rel="noopener">WA</a>
        </div>
      `;
      const copyBtn = row.querySelector(".btn-copy");
      copyBtn.addEventListener("click", async () => {
        try {
          await navigator.clipboard.writeText(link);
          copyBtn.textContent = "✓ Copiado";
          setTimeout(() => (copyBtn.textContent = "Copiar"), 1500);
        } catch {
          prompt("Copia este enlace:", link);
        }
      });
      container.appendChild(row);
    });
  }

  async function renderAdminScores() {
    const container = $("admin-scores-list");
    container.innerHTML = `<p class="loading-text">Cargando...</p>`;
    const data = await fetchRankingData({ asAdmin: true });
    adminForceUnlocked = data.forceUnlocked;

    const statusEl = $("admin-lock-status");
    const toggleBtn = $("btn-admin-toggle-lock");
    if (statusEl && toggleBtn) {
      const allPlayed = data.playedCount >= data.totalPlayers;
      if (allPlayed) {
        statusEl.textContent = `🔓 Visible (todos jugaron: ${data.playedCount}/${data.totalPlayers})`;
        toggleBtn.disabled = true;
        toggleBtn.textContent = "✓ Todos jugaron";
      } else if (!data.locked) {
        statusEl.textContent = `🔓 Visible por admin (${data.playedCount}/${data.totalPlayers} jugaron)`;
        toggleBtn.disabled = false;
        toggleBtn.textContent = "🔒 Volver a ocultar";
      } else {
        statusEl.textContent = `🔒 Secreto (${data.playedCount}/${data.totalPlayers} jugaron)`;
        toggleBtn.disabled = false;
        toggleBtn.textContent = "🔓 Revelar ahora";
      }
    }

    const list = data.ranking;
    if (!list.length) {
      container.innerHTML = `<p class="loading-text">No hay puntajes guardados.</p>`;
      return;
    }

    container.innerHTML = "";
    list.forEach((r) => {
      const row = document.createElement("div");
      row.className = "score-admin-row";
      const surrTag = r.surrendered ? `<span class="surrender-tag">Se rindió</span>` : "";
      row.innerHTML = `
        <div class="invite-info">
          <div class="invite-name">${escapeHtml(r.name)}${surrTag}</div>
          <div class="invite-url">${formatScore(r.score)} pts · ${formatTime(r.timeMs)} · ${r.errors ?? 0} err · ${r.attempts ?? 1} int.</div>
        </div>
        <button class="btn btn-danger btn-sm">Borrar</button>
      `;
      row.querySelector("button").addEventListener("click", async () => {
        if (!confirm(`¿Borrar el puntaje de ${r.name}?`)) return;
        await adminResetRanking(r.slug);
        renderAdminScores();
      });
      container.appendChild(row);
    });
  }

  async function adminResetRanking(slug = null) {
    // Limpiar local
    if (slug) {
      const filtered = getLocalRanking().filter((r) => r.slug !== slug);
      saveLocalRanking(filtered);
      try { localStorage.removeItem(stateKey(slug)); } catch {}
    } else {
      saveLocalRanking([]);
      CFG.INVITED_PLAYERS.forEach((p) => {
        try { localStorage.removeItem(stateKey(p.slug)); } catch {}
      });
    }

    if (!CFG.API_URL) return;
    try {
      const res = await fetch(`${CFG.API_URL.replace(/\/$/, "")}/api/admin/reset`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`
        },
        body: JSON.stringify(slug ? { slug } : { all: true })
      });
      if (res.status === 401) {
        adminToken = null;
        sessionStorage.removeItem("arbol2026_admin_token");
        openAdminModal();
      } else if (res.ok) {
        const data = await res.json().catch(() => null);
        if (data && data.resetAt && (!slug || (currentPlayer && currentPlayer.slug === slug))) {
          activeResetEpoch = Number(data.resetAt) || activeResetEpoch;
        }
      }
    } catch (err) {
      console.warn("Error reseteando ranking remoto:", err);
    }
  }

  // ---------------- INICIALIZACIÓN Y EVENTOS ----------------
  function initEvents() {
    $("btn-start-game").addEventListener("click", () => {
      enterFullscreen();
      welcomeModal.classList.add("hidden");
      if (state && !state.finished) {
        if (!state.started) {
          runIntroSequence();
        } else if (state.paused) {
          pauseModal.classList.remove("hidden");
          treeStage.classList.add("is-paused");
        } else {
          startTimer();
        }
      }
    });

    $("btn-pause").addEventListener("click", () => pauseGame());
    $("btn-pause-resume").addEventListener("click", resumeGame);
    $("btn-pause-help").addEventListener("click", () => openHelpModal("pause", { returnToPause: true }));
    $("btn-pause-rematch").addEventListener("click", () => {
      if (confirm("¿Pedir desquite? Se mantienen las burbujas en su sitio... ¡salvo una que se cambiará de lugar!")) {
        startRematch();
      }
    });
    $("btn-pause-surrender").addEventListener("click", () => openHelpModal("surrender", { returnToPause: true }));

    $("btn-help").addEventListener("click", () => openHelpModal("help", { returnToPause: Boolean(state && state.paused) }));
    $("btn-help-close").addEventListener("click", closeHelpModal);
    $("btn-help-continue").addEventListener("click", () => {
      helpReturnToPause = false;
      resumeGame();
    });
    $("btn-help-rematch").addEventListener("click", startRematch);

    $("help-chat-form").addEventListener("submit", (e) => {
      e.preventDefault();
      sendHelpMessage($("help-chat-input").value);
    });

    document.querySelectorAll("#help-quick-chips .chip-btn").forEach((chip) => {
      chip.addEventListener("click", () => {
        sendHelpMessage(chip.dataset.prompt || chip.textContent);
      });
    });

    $("btn-surrender").addEventListener("click", () => openHelpModal("surrender", { returnToPause: false }));
    $("btn-surrender-step1").addEventListener("click", () => {
      $("btn-surrender-step1").classList.add("hidden");
      $("surrender-confirm-box").classList.remove("hidden");
    });
    $("btn-surrender-cancel").addEventListener("click", () => {
      $("surrender-confirm-box").classList.add("hidden");
      $("btn-surrender-step1").classList.remove("hidden");
    });
    $("btn-surrender-confirm").addEventListener("click", surrenderGame);

    $("btn-struggle-help").addEventListener("click", () => openHelpModal("struggle", { returnToPause: false }));
    $("btn-struggle-close").addEventListener("click", () => struggleBanner.classList.add("hidden"));

    $("btn-rules").addEventListener("click", () => {
      if (introActive) return;
      pauseTimer();
      $("btn-start-game").textContent =
        state && state.started && !state.finished ? "Continuar jugando" : "¡Comenzar a jugar!";
      welcomeModal.classList.remove("hidden");
    });

    $("btn-ranking").addEventListener("click", openRankingModal);
    $("btn-gate-ranking").addEventListener("click", openRankingModal);
    $("btn-win-ranking").addEventListener("click", () => {
      winModal.classList.add("hidden");
      openRankingModal();
    });
    $("btn-refresh-ranking").addEventListener("click", openRankingModal);

    $("btn-sound").addEventListener("click", () => {
      soundEnabled = !soundEnabled;
      $("btn-sound").textContent = soundEnabled ? "🔊" : "🔇";
    });

    $("btn-fullscreen").addEventListener("click", toggleFullscreen);

    $("btn-reset-fixed").addEventListener("click", () => {
      if (introActive) return;
      if (confirm("¿Reiniciar la partida desde cero manteniendo todos los personajes fijos en su mismo lugar?")) {
        resetGameFixed();
      }
    });

    $("btn-reset").addEventListener("click", () => {
      if (introActive) return;
      if (confirm("¿Pedir desquite? Se mantienen las burbujas en su sitio... ¡salvo una que se cambiará de lugar!")) {
        startRematch();
      }
    });
    $("btn-win-rematch").addEventListener("click", startRematch);

    $("btn-boss").addEventListener("click", triggerBossMode);

    $("btn-admin").addEventListener("click", openAdminModal);
    $("btn-gate-admin").addEventListener("click", openAdminModal);
    $("admin-login-form").addEventListener("submit", handleAdminLogin);

    $("btn-admin-logout").addEventListener("click", () => {
      adminToken = null;
      sessionStorage.removeItem("arbol2026_admin_token");
      syncAdminOnlyControls();
      $("admin-login-form").classList.remove("hidden");
      $("admin-panel").classList.add("hidden");
    });

    $("btn-admin-refresh").addEventListener("click", renderAdminScores);
    $("btn-admin-toggle-lock").addEventListener("click", async () => {
      const nextUnlock = !adminForceUnlocked;
      await adminSetRankingLock(nextUnlock);
      renderAdminScores();
    });
    $("btn-admin-reset-all").addEventListener("click", async () => {
      if (!confirm("¿Seguro que quieres borrar TODO el ranking?")) return;
      await adminResetRanking(null);
      renderAdminScores();
    });

    document.querySelectorAll(".tab-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const target = btn.dataset.tab;
        document.querySelectorAll(".tab-btn").forEach((b) => b.classList.toggle("active", b === btn));
        $("tab-invites").classList.toggle("hidden", target !== "invites");
        $("tab-characters").classList.toggle("hidden", target !== "characters");
        $("tab-scores").classList.toggle("hidden", target !== "scores");
        if (target === "scores") renderAdminScores();
        if (target === "characters") renderAdminCharacters();
      });
    });

    document.querySelectorAll("[data-close]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const modal = $(btn.dataset.close);
        if (modal) modal.classList.add("hidden");
      });
    });

    // Pausar cronómetro y respaldar en la nube si el usuario cambia de pestaña / bloquea el celular
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        pauseTimer();
        if (state && state.started && !state.finished && !state.paused && Date.now() - lastCloudSyncTs > 4000) {
          syncProgressToCloud({ ...state, paused: true, pausedAt: new Date().toISOString() }, { keepalive: true });
        }
      } else if (state && state.started && !state.finished && !state.paused && !bossActive && !introActive && !isAnyBlockingModalOpen()) {
        startTimer();
      }
    });

    window.addEventListener("pagehide", () => {
      if (state && state.started && !state.finished && !state.paused) {
        pauseTimer();
        if (Date.now() - lastCloudSyncTs > 4000) {
          syncProgressToCloud({ ...state, paused: true, pausedAt: new Date().toISOString() }, { keepalive: true });
        }
      }
    });
  }

  async function bootstrap() {
    initEvents();

    const params = new URLSearchParams(window.location.search);
    const rawInv = params.get("invitado") || params.get("p") || "";
    const norm = normalizeSlug(rawInv);

    const matched = CFG.INVITED_PLAYERS.find(
      (p) => normalizeSlug(p.slug) === norm || normalizeSlug(p.name) === norm
    );

    if (!matched) {
      gateScreen.classList.remove("hidden");
      appEl.classList.add("hidden");
      return;
    }

    currentPlayer = matched;
    let localState = loadState(currentPlayer.slug);
    state = localState;

    const cloudData = await fetchCloudProgress(currentPlayer.slug);
    activeResetEpoch = cloudData ? Number(cloudData.resetAt) || 0 : 0;
    const cloudProgress = cloudData ? cloudData.progress : null;

    if (activeResetEpoch > 0 && (Number(localState.resetEpoch) || 0) !== activeResetEpoch) {
      try { localStorage.removeItem(stateKey(currentPlayer.slug)); } catch {}
      localState = createFreshState();
      state = localState;
    }

    if (
      cloudProgress &&
      Array.isArray(cloudProgress.assignment) &&
      cloudProgress.assignment.length === CFG.BUBBLE_SLOTS.length &&
      (activeResetEpoch === 0 || (Number(cloudProgress.resetEpoch) || 0) === activeResetEpoch)
    ) {
      const cloudUpdated = Number(cloudProgress.updatedAt) || 0;
      const localUpdated = Number(localState.updatedAt) || 0;
      const shouldUseCloud =
        !localState.finished &&
        ((!localState.started && cloudProgress.started) || cloudUpdated > localUpdated);

      if (shouldUseCloud) {
        state = {
          ...createFreshState(),
          ...cloudProgress,
          finished: false,
          surrendered: false,
          paused: true,
          openSlot: null,
          updatedAt: cloudUpdated || Date.now()
        };
        try {
          localStorage.setItem(stateKey(currentPlayer.slug), JSON.stringify(state));
        } catch {}
      }
    }

    gateScreen.classList.add("hidden");
    appEl.classList.remove("hidden");

    renderBubbles();
    updateHud();
    syncAdminOnlyControls();
    updateGameActionButtons();

    if (state.finished) {
      revealAllBubbles();
      configureEndModal({ surrendered: Boolean(state.surrendered) });
      $("win-score").textContent = formatScore(state.score);
      $("win-time").textContent = formatTime(state.elapsedMs);
      $("win-errors").textContent = String(state.errors);
      $("win-save-status").textContent = state.surrendered
        ? "Partida terminada (Se rindió). Puedes ver el ranking o pedir desquite."
        : "Partida completada. Puedes ver el ranking o pedir desquite.";
      winModal.classList.remove("hidden");
    } else if (!state.started) {
      welcomeTitle.textContent = `¡Hola, ${currentPlayer.name}!`;
      welcomeModal.classList.remove("hidden");
    } else {
      pauseGame({ fromResume: true });
    }
  }

  bootstrap();
})();
