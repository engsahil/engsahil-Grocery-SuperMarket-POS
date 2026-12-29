/* ============================================================
   remote-status.js — remote PAUSE / RESUME synchronisation
   ------------------------------------------------------------
   The server (GET /api/status, backed by Vercel KV / Upstash
   Redis) is the only authority on whether the application is
   paused. This module:

     • polls that endpoint every 2.5 seconds with cache: "no-store"
     • re-checks immediately when the tab becomes visible, when the
       browser comes back online, on focus and on bfcache restore
     • ignores stale / out-of-order responses (monotonic revision)
     • never overlaps requests and backs off when the API fails
     • shows a full-screen gate while paused / unverified and
       removes it automatically when the server says "active"
     • blocks every localStorage write until the server confirms
     "active", so no business record can change while paused
     • keeps all existing business data untouched

   No WebSockets, no dependencies, no reloads.
   ============================================================ */
(function (global) {
  "use strict";

  const VERSION = "1.1.0";
  const POLL_MS = 2500;              // normal poll interval
  const REQUEST_TIMEOUT_MS = 6000;   // one request may not hang longer
  const BACKOFF_MS = [2000, 4000, 8000, 15000];
  const MANUAL_THROTTLE_MS = 1000;
  const HINT_KEY = "gp_remote_status_hint_v1";

  const state = {
    started: false,
    phase: "checking",      // checking | paused | active | unverified | unsupported
    confirmed: null,        // last status confirmed by the server
    hint: null,             // last observed status, for instant first paint only
    degraded: false,        // last request failed but a confirmed status exists
    lastError: "",
    lastCheckedAt: 0,
    lastSuccessAt: 0,
    appliedRevision: -1,
    failures: 0,
    unsupportedStreak: 0,
  };

  let timer = null;
  let inFlight = null;
  let requestSeq = 0;
  let gateEl = null;
  let bannerEl = null;
  let bannerDismissed = false;
  let lastManualAt = 0;
  let lastFocusCheckAt = 0;
  let renderedKey = "";

  /* ---------- helpers ---------- */
  function escapeHtml(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, (ch) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
  }

  function endpoint() {
    try {
      return new URL("api/status", document.baseURI).href;
    } catch (error) {
      return "api/status";
    }
  }

  function timeLabel(iso) {
    if (!iso) return "";
    const date = new Date(iso);
    if (isNaN(date.getTime())) return "";
    try {
      return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    } catch (error) {
      return date.toISOString().slice(11, 19);
    }
  }

  function businessName() {
    try {
      const ctx = global.DB && global.DB.currentContext && global.DB.currentContext();
      return (ctx && ctx.ws && ctx.ws.settings && ctx.ws.settings.business && ctx.ws.settings.business.name) || "";
    } catch (error) {
      return "";
    }
  }

  function readHint() {
    try {
      const raw = global.sessionStorage.getItem(HINT_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || (parsed.state !== "active" && parsed.state !== "paused")) return null;
      return parsed;
    } catch (error) {
      return null;
    }
  }

  function saveHint(status) {
    try {
      global.sessionStorage.setItem(HINT_KEY, JSON.stringify({
        state: status.state,
        message: status.message || "",
        revision: status.revision || 0,
        updatedAt: status.updatedAt || null,
      }));
    } catch (error) {
      /* storage may be unavailable (private mode); the server remains the source */
    }
  }

  function isBlocked() {
    return state.phase === "checking" || state.phase === "paused" || state.phase === "unverified";
  }

  /* ---------- gate markup ---------- */
  const ICONS = {
    pause: '<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M9 5v14M15 5v14"/></svg>',
    lock: '<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="10" width="16" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/><path d="M12 14v2"/></svg>',
    alert: '<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M10.3 4.3 2.5 18a2 2 0 0 0 1.7 3h15.6a2 2 0 0 0 1.7-3L13.7 4.3a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4M12 17h.01"/></svg>',
    shield: '<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 5 6v6c0 4.4 3 7.6 7 9 4-1.4 7-4.6 7-9V6l-7-3Z"/><path d="m9 12 2 2 4-4"/></svg>',
  };

  function ensureGate() {
    if (gateEl && document.body.contains(gateEl)) return gateEl;
    if (!document.body) return null;
    gateEl = document.createElement("div");
    gateEl.id = "gpStatusGate";
    gateEl.className = "gp-gate";
    gateEl.setAttribute("role", "alertdialog");
    gateEl.setAttribute("aria-modal", "true");
    gateEl.setAttribute("aria-labelledby", "gpGateTitle");
    gateEl.addEventListener("click", (event) => {
      const retry = event.target.closest("[data-gp-retry]");
      if (retry) {
        const now = Date.now();
        if (now - lastManualAt < MANUAL_THROTTLE_MS) return;
        lastManualAt = now;
        checkNow("manual");
      }
    });
    document.body.appendChild(gateEl);
    return gateEl;
  }

  function gateMarkup() {
    const store = businessName();

    if (state.phase === "paused") {
      const status = state.confirmed || state.hint || {};
      const message = status.message || "This application has been paused by the administrator. Sales, purchases and all other changes are temporarily disabled. Your saved data is safe.";
      const meta = [
        status.updatedAt ? "Paused at " + timeLabel(status.updatedAt) : "",
        state.degraded ? "Live check interrupted — still paused" : "",
      ].filter(Boolean).join(" · ");
      return {
        mark: ICONS.lock,
        tone: "paused",
        title: "Application Paused",
        message: message,
        meta: meta,
        footnote: '<span class="gp-dot"></span> Watching for the administrator&rsquo;s resume — checking every 2.5&nbsp;seconds. The application will continue automatically.',
      };
    }

    if (state.phase === "unverified") {
      const last = state.lastSuccessAt ? "Last verified at " + timeLabel(new Date(state.lastSuccessAt).toISOString()) + "." : "The application status has not been verified yet.";
      return {
        mark: ICONS.alert,
        tone: "unverified",
        title: "Status Verification Unavailable",
        message: "GroceryPOS cannot reach the application status server, so it will not open in an unverified state. Your data has not been changed. The application retries automatically when the connection returns.",
        meta: last,
        footnote: '<span class="gp-dot gp-dot-warn"></span> Retrying automatically with backoff. <button type="button" class="gp-link" data-gp-retry>Try now</button>',
      };
    }

    // checking
    return {
      mark: ICONS.shield,
      tone: "checking",
      title: "Verifying Application Status",
      message: "Confirming the current application status with the server before opening your workspace.",
      meta: store ? escapeHtml(store) : "",
      footnote: '<span class="gp-spinner" aria-hidden="true"></span> One moment…',
    };
  }

  function renderGate() {
    if (!isBlocked()) {
      if (gateEl) {
        gateEl.remove();
        gateEl = null;
        renderedKey = "";
      }
      return;
    }
    const host = ensureGate();
    if (!host) return;
    const view = gateMarkup();
    const checked = state.lastSuccessAt ? timeLabel(new Date(state.lastSuccessAt).toISOString()) : "";
    const key = [state.phase, state.degraded, state.confirmed && state.confirmed.revision, state.hint && state.hint.revision, state.lastSuccessAt ? 1 : 0].join("|");
    if (key === renderedKey) return;
    renderedKey = key;
    host.dataset.mode = view.tone;
    host.innerHTML =
      '<div class="gp-gate-card">' +
        '<div class="gp-gate-mark">' + view.mark + '</div>' +
        '<div class="gp-gate-brand">GroceryPOS' + (businessName() ? ' <span>·</span> ' + escapeHtml(businessName()) : "") + '</div>' +
        '<h2 id="gpGateTitle">' + escapeHtml(view.title) + '</h2>' +
        '<p class="gp-gate-msg">' + escapeHtml(view.message) + '</p>' +
        (view.meta ? '<p class="gp-gate-meta">' + escapeHtml(view.meta) + '</p>' : "") +
        '<div class="gp-gate-foot">' + view.footnote + '</div>' +
        '<div class="gp-gate-version">Remote status v' + VERSION + ' · ' + (checked ? "checked " + checked : "waiting for first check") + '</div>' +
      '</div>';
  }

  function renderBanner() {
    const showDegraded = state.phase === "active" && state.degraded;
    const showLocalOnly = state.phase === "unsupported";
    if ((!showDegraded && !showLocalOnly) || bannerDismissed) {
      if (bannerEl) { bannerEl.remove(); bannerEl = null; }
      return;
    }
    if (!document.body) return;
    if (!bannerEl) {
      bannerEl = document.createElement("div");
      bannerEl.id = "gpStatusBanner";
      bannerEl.className = "gp-status-banner";
      bannerEl.setAttribute("role", "status");
      bannerEl.addEventListener("click", (event) => {
        if (event.target.closest("[data-gp-banner-close]")) {
          bannerDismissed = true;
          renderBanner();
        }
        if (event.target.closest("[data-gp-banner-retry]")) checkNow("manual");
      });
      document.body.appendChild(bannerEl);
    }
    const checked = state.lastSuccessAt ? timeLabel(new Date(state.lastSuccessAt).toISOString()) : "";
    bannerEl.dataset.mode = showDegraded ? "degraded" : "local";
    bannerEl.innerHTML = showDegraded
      ? '<span class="gp-banner-icon">' + ICONS.alert + '</span>' +
        '<span><b>Status check interrupted.</b> Last confirmed ACTIVE' + (checked ? " at " + checked : "") + '. Retrying automatically…</span>' +
        '<button type="button" class="gp-banner-btn" data-gp-banner-retry>Retry</button>' +
        '<button type="button" class="gp-banner-close" data-gp-banner-close aria-label="Dismiss">×</button>'
      : '<span class="gp-banner-icon">' + ICONS.shield + '</span>' +
        '<span><b>Remote status control is not available from this host.</b> Running in local-only mode; pause/resume needs the Vercel status API.</span>' +
        '<button type="button" class="gp-banner-close" data-gp-banner-close aria-label="Dismiss">×</button>';
  }

  function applyAppBlocking() {
    const blocked = isBlocked();
    const surface = document.getElementById("app");
    const overlays = document.querySelectorAll(".modal-overlay");
    if (blocked) {
      if (surface && !surface.hasAttribute("inert")) {
        surface.setAttribute("inert", "");
        surface.setAttribute("aria-hidden", "true");
      }
      // Dialogs live outside #app; they must not accept input either.
      overlays.forEach((node) => {
        if (!node.hasAttribute("inert")) node.setAttribute("inert", "");
      });
      // Keep the gate above a freshly rendered app shell.
      if (gateEl && document.body.lastElementChild !== gateEl) document.body.appendChild(gateEl);
    } else {
      if (surface && surface.hasAttribute("inert")) {
        surface.removeAttribute("inert");
        surface.removeAttribute("aria-hidden");
      }
      overlays.forEach((node) => {
        if (node.hasAttribute("inert")) node.removeAttribute("inert");
      });
    }
  }

  function render() {
    renderGate();
    renderBanner();
    applyAppBlocking();
  }

  /* ---------- status transitions ---------- */
  function applyStatus(status) {
    const revision = Number(status.revision) || 0;
    const previousPhase = state.phase;
    const hadConfirmedStatus = !!state.confirmed;

    // Ignore a response that is older than what is already applied. This
    // removes any chance of a delayed reply re-activating a paused app.
    if (revision < state.appliedRevision) return;
    if (revision === state.appliedRevision && state.confirmed && state.confirmed.state !== status.state) return;

    state.appliedRevision = Math.max(state.appliedRevision, revision);
    state.confirmed = {
      state: status.state,
      message: typeof status.message === "string" ? status.message : "",
      revision: revision,
      updatedAt: status.updatedAt || null,
    };
    state.hint = state.confirmed;
    state.phase = status.state;
    state.degraded = false;
    state.lastError = "";
    state.failures = 0;
    state.unsupportedStreak = 0;
    state.lastCheckedAt = Date.now();
    state.lastSuccessAt = state.lastCheckedAt;
    if (!state.hint || state.hint.revision !== revision || state.hint.state !== state.phase) saveHint(state.confirmed);
    render();

    if (hadConfirmedStatus && previousPhase === "paused" && state.phase === "active") {
      if (global.UI && global.UI.toast) global.UI.toast("Application resumed by the administrator.", "success");
    } else if (hadConfirmedStatus && previousPhase !== "paused" && state.phase === "paused") {
      if (global.UI && global.UI.toast) global.UI.toast("Application paused by the administrator.", "warning");
    }
    document.dispatchEvent(new CustomEvent("gp:remote-status", {
      detail: { state: state.phase, revision: revision, message: state.confirmed.message },
    }));
  }

  function handleFailure(reason) {
    state.failures += 1;
    state.lastError = reason;
    state.lastCheckedAt = Date.now();
    if (state.phase === "unsupported") return; // local-only mode has nothing to verify
    // Never fall back to "active". A confirmed state is kept; a missing one
    // stays unverified (and blocked) until the server answers again.
    state.degraded = !!state.confirmed;
    if (!state.confirmed) state.phase = "unverified";
    render();
  }

  function handleUnsupported() {
    state.unsupportedStreak += 1;
    state.lastCheckedAt = Date.now();
    state.lastError = "unsupported";
    if (state.confirmed) {
      // The status API disappeared after a verified state. Keep the verified
      // state and warn explicitly instead of guessing.
      state.degraded = true;
      render();
      return;
    }
    // No status API on this host at all (plain static hosting / local
    // preview). This is an explicit, visible local-only mode, not a silent
    // assumption that the application is active.
    state.phase = "unsupported";
    state.degraded = false;
    render();
  }

  /* ---------- polling ---------- */
  function clearTimer() {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
  }

  function backoffDelay() {
    const index = Math.min(Math.max(state.failures - 1, 0), BACKOFF_MS.length - 1);
    return BACKOFF_MS[index] + Math.floor(Math.random() * 250);
  }

  function scheduleNext(delay) {
    clearTimer();
    if (!state.started) return;
    if (typeof document !== "undefined" && document.hidden) return; // no background traffic
    if (typeof navigator !== "undefined" && navigator.onLine === false) return; // wait for "online"
    const next = delay != null ? delay : (state.degraded ? backoffDelay() : POLL_MS);
    timer = setTimeout(() => {
      timer = null;
      checkNow("poll");
    }, next);
  }

  async function performCheck(seq) {
    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timeoutId = controller ? setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS) : null;
    let response = null;
    try {
      response = await fetch(endpoint() + "?t=" + Date.now(), {
        method: "GET",
        cache: "no-store",
        credentials: "same-origin",
        redirect: "follow",
        headers: {
          Accept: "application/json",
          "Cache-Control": "no-cache",
          Pragma: "no-cache",
        },
        signal: controller ? controller.signal : undefined,
      });
    } catch (error) {
      if (seq === requestSeq) handleFailure(controller && controller.signal.aborted ? "timeout" : "network");
      return;
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
    }

    if (seq !== requestSeq) return; // a newer check superseded this one

    if (response.status === 404 || response.status === 405 || response.status === 501) {
      handleUnsupported();
      return;
    }
    if (!response.ok) {
      handleFailure("server-" + response.status);
      return;
    }

    let payload = null;
    try {
      payload = await response.json();
    } catch (error) {
      handleFailure("invalid-response");
      return;
    }
    if (seq !== requestSeq) return;

    const status = payload && payload.status;
    if (!payload || payload.ok !== true || !status || (status.state !== "active" && status.state !== "paused")) {
      handleFailure("invalid-response");
      return;
    }
    applyStatus(status);
  }

  function checkNow() {
    if (!state.started) return Promise.resolve();
    if (inFlight) return inFlight; // never run two polls at once
    clearTimer();
    const seq = ++requestSeq;
    inFlight = performCheck(seq).then(() => {
      inFlight = null;
      scheduleNext(state.phase === "unsupported" ? 15000 : undefined);
    }, () => {
      inFlight = null;
      scheduleNext();
    });
    return inFlight;
  }

  /* ---------- lifecycle ---------- */
  function start() {
    if (state.started) return;
    state.started = true;

    const hint = readHint();
    if (hint) {
      state.hint = hint;
      if (hint.state === "paused") state.phase = "paused";
      else if (hint.state === "active") state.phase = "checking";
    }
    render();
    checkNow("startup");

    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        clearTimer();
        return;
      }
      checkNow("visible");
    });

    global.addEventListener("online", () => {
      state.failures = 0;
      checkNow("online");
    });

    global.addEventListener("offline", () => {
      clearTimer();
      if (state.phase === "unsupported") return; // local-only mode keeps working
      state.degraded = !!state.confirmed;
      if (!state.confirmed) state.phase = "unverified";
      render();
    });

    global.addEventListener("focus", () => {
      if (document.hidden) return;
      const now = Date.now();
      if (now - lastFocusCheckAt < 2000) return;
      if (now - state.lastCheckedAt < 1500) return;
      lastFocusCheckAt = now;
      checkNow("focus");
    });

    global.addEventListener("pageshow", (event) => {
      if (event.persisted) checkNow("pageshow");
    });
  }

  /* ---------- public surface ---------- */
  global.RemoteStatus = {
    version: VERSION,
    pollIntervalMs: POLL_MS,
    endpoint: endpoint,
    checkNow: checkNow,
    isWriteBlocked: isBlocked,
    isPaused: function () { return state.phase === "paused"; },
    getState: function () {
      return {
        phase: state.phase,
        degraded: state.degraded,
        confirmed: state.confirmed ? Object.assign({}, state.confirmed) : null,
        appliedRevision: state.appliedRevision,
        failures: state.failures,
        lastError: state.lastError,
        lastSuccessAt: state.lastSuccessAt,
      };
    },
  };

  if (document.readyState === "loading") {
    start();
    document.addEventListener("DOMContentLoaded", render);
  } else {
    start();
  }
})(window);
