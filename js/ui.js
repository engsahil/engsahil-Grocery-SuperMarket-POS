/* ============================================================
   ui.js — Icon set, toasts, modals, confirms, table helpers
   ============================================================ */
(function (global) {
  "use strict";

  /* ---------- inline SVG icon set (no external deps) ---------- */
  const P = {
    dashboard: '<path d="M3 13h8V3H3zM13 21h8V11h-8zM13 3v6h8V3zM3 21h8v-6H3z"/>',
    pos: '<circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/><path d="M1 1h4l2.7 13.4a2 2 0 0 0 2 1.6h9.7a2 2 0 0 0 2-1.6L23 6H6"/>',
    products: '<path d="M21 16V8a2 2 0 0 0-1-1.7l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.7l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><path d="m3.3 7 8.7 5 8.7-5M12 22V12"/>',
    categories: '<path d="M20.59 13.41 13.42 20.6a2 2 0 0 1-2.83 0L3 13V3h10l7.59 7.59a2 2 0 0 1 0 2.82z"/><circle cx="7.5" cy="7.5" r="1.5"/>',
    inventory: '<path d="m12 2 9 5v10l-9 5-9-5V7z"/><path d="m3 7 9 5 9-5M12 12v10"/>',
    purchases: '<path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2M15 18H9M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.62l-3.48-4.35A1 1 0 0 0 17.52 8H14"/><circle cx="7" cy="18" r="2"/><circle cx="17" cy="18" r="2"/>',
    suppliers: '<path d="M3 21h18M5 21V7l8-4v18M19 21V11l-6-4"/><path d="M9 9v.01M9 12v.01M9 15v.01M9 18v.01"/>',
    customers: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
    sales: '<path d="M4 2v20h16M4 22h16M18 6h-4a2 2 0 0 0 0 4h2a2 2 0 0 1 0 4H8"/>',
    returns: '<path d="M3 7v6h6M21 17v-6h-6"/><path d="M21 7a9 9 0 0 0-15-3L3 7M3 17a9 9 0 0 0 15 3l3-3"/>',
    expenses: '<path d="M19 7V5a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-2M21 12a9 9 0 0 0-9-9"/><circle cx="12" cy="12" r="3"/>',
    cash: '<circle cx="8" cy="8" r="6"/><path d="M18.09 10.37A6 6 0 1 1 10.34 18M7 6h2v4M11 6h1a2 2 0 0 1 0 4h-1v4H7"/>',
    employees: '<path d="M14 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="8" cy="7" r="4"/><path d="M19 8v6M22 11h-6"/>',
    reports: '<path d="M3 3v18h18M7 16l4-4 4 4 5-5"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.6 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.6a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09A1.65 1.65 0 0 0 15 4.6a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
    search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
    bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
    menu: '<path d="M3 12h18M3 6h18M3 18h18"/>',
    close: '<path d="M18 6 6 18M6 6l12 12"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    edit: '<path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.12 2.12 0 0 1 3 3L12 15l-4 1 1-4z"/>',
    trash: '<path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M10 11v6M14 11v6"/>',
    eye: '<path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/>',
    "eye-off": '<path d="m3 3 18 18M10.6 10.6a2 2 0 0 0 2.8 2.8M9.9 5.2A10.8 10.8 0 0 1 12 5c7 0 10 7 10 7a17.4 17.4 0 0 1-3.1 4.1M6.6 6.6C3.5 8.5 2 12 2 12s3 7 10 7a10.7 10.7 0 0 0 4.1-.8"/>',
    printer: '<path d="M6 9V2h12v7M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2M6 14h12v8H6z"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    alert: '<path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><path d="M12 9v4M12 17h.01"/>',
    credit: '<rect x="1" y="4" width="22" height="16" rx="2"/><path d="M1 10h22"/>',
    hold: '<path d="M5 12h14M12 5v14"/><circle cx="12" cy="12" r="9"/>',
    x: '<path d="M18 6 6 18M6 6l12 12"/>',
    chevron: '<path d="m9 18 6-6-6-6"/>',
    download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>',
    upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12"/>',
    logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
    user: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
    lock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
    store: '<path d="M2 7l1.5 10.5a2 2 0 0 0 2 1.5h13a2 2 0 0 0 2-1.5L21 7M4 7l1-3h14l1 3M4 7h16M4 7a2 2 0 0 0 4 0 2 2 0 0 0 4 0 2 2 0 0 0 4 0 2 2 0 0 0 4 0"/>',
    currency: '<path d="M12 1v22M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/>',
    tax: '<path d="M4 4h16v16H4zM9 9h6M9 15h6M12 9v6"/>',
    receipt: '<path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1V2l-2 1-2-1-2 1-2-1-2 1-2-1z"/><path d="M8 7h8M8 11h8M8 15h5"/>',
    barcode: '<path d="M3 5v14M7 5v14M11 5v14M15 5v14M19 5v14M23 5v14" stroke-width="2"/>',
    image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.5-3.5L9 20"/>',
    save: '<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><path d="M17 21v-8H7v8M7 3v5h8"/>',
    filter: '<path d="M22 3H2l8 9.46V19l4 2v-8.54z"/>',
    refresh: '<path d="M3 12a9 9 0 0 1 15-6.7L21 8M21 3v5h-5M21 12a9 9 0 0 1-15 6.7L3 16M3 21v-5h5"/>',
    copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
    mail: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-10 6L2 7"/>',
    phone: '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z"/>',
    map: '<path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/>',
    package: '<path d="M16.5 9.4 7.55 4.24M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><path d="m3.3 7 8.7 5 8.7-5M12 22V12"/>',
    trendup: '<path d="M23 6l-9.5 9.5-5-5L1 18M17 6h6v6"/>',
    trenddown: '<path d="M23 18l-9.5-9.5-5 5L1 6M17 18h6v-6"/>',
    box: '<path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/>',
    wallet: '<path d="M19 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-2M21 7H7a2 2 0 0 0 0 4h14"/><circle cx="16" cy="13" r="1"/>',
    clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
    tag: '<path d="M20.59 13.41 13.42 20.6a2 2 0 0 1-2.83 0L3 13V3h10l7.59 7.59a2 2 0 0 1 0 2.82z"/><circle cx="7.5" cy="7.5" r="1.5"/>',
    shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
    file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/>',
    star: '<path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01z"/>',
    gift: '<path d="M20 12v10H4V12M2 7h20v5H2zM12 22V7M12 7S10.5 2 7.5 2 5 7 12 7zM12 7s1.5-5 4.5-5S19 7 12 7z"/>',
    undo: '<path d="M3 7v6h6M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13"/>',
    truck: '<path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2M15 18H9M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.62l-3.48-4.35A1 1 0 0 0 17.52 8H14"/><circle cx="7" cy="18" r="2"/><circle cx="17" cy="18" r="2"/>',
    archive: '<rect x="2" y="3" width="20" height="5" rx="1"/><path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8M10 12h4"/>',
    key: '<path d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0 3 3L22 7l-3-3m-3.5 3.5L19 4"/>',
    info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>',
    dollar: '<path d="M12 1v22M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/>',
    coffee: '<path d="M18 8h1a4 4 0 0 1 0 8h-1M2 8h16v9a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V8zM6 1v3M10 1v3M14 1v3"/>',
    scan: '<path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2M7 12h10"/>',
  };

  function icon(name, size) {
    const path = P[name] || P.box;
    const s = size || 18;
    return `<svg class="ic" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${path}</svg>`;
  }

  /* ---------- toast ---------- */
  let toastHost;
  function toast(msg, type) {
    if (!toastHost) {
      toastHost = document.createElement("div");
      toastHost.className = "toast-host";
      document.body.appendChild(toastHost);
    }
    const el = document.createElement("div");
    el.className = "toast " + (type || "");
    const ic = type === "success" ? "check" : type === "error" ? "alert" : type === "warning" ? "alert" : "info";
    el.innerHTML = icon(ic, 18) + `<div class="msg">${Core.escapeHtml(msg)}</div>`;
    toastHost.appendChild(el);
    setTimeout(() => {
      el.style.transition = "opacity .25s, transform .25s";
      el.style.opacity = "0";
      el.style.transform = "translateX(16px)";
      setTimeout(() => el.remove(), 260);
    }, 3200);
  }

  /* ---------- modal ---------- */
  function modal(opts) {
    opts = opts || {};
    const overlay = document.createElement("div");
    overlay.className = "modal-overlay";
    overlay.innerHTML =
      `<div class="modal ${opts.wide ? "wide" : ""}">
        <div class="modal-head">
          <h3>${Core.escapeHtml(opts.title || "")}</h3>
          <button class="x" data-close>${icon("x", 18)}</button>
        </div>
        <div class="modal-body">${opts.body || ""}</div>
        ${opts.foot !== false ? `<div class="modal-foot">${opts.foot || ""}</div>` : ""}
      </div>`;
    document.body.appendChild(overlay);
    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      overlay.remove();
      if (typeof opts.onClose === "function") opts.onClose();
    };
    overlay.addEventListener("click", (e) => {
      if (e.target === overlay || e.target.closest("[data-close]")) close();
    });
    // `body` is the modal root for compatibility with module code that binds
    // both form fields and footer actions through the same query scope.
    // `content` is available when only the scrollable body is needed.
    return { overlay, el: overlay.querySelector(".modal"), body: overlay.querySelector(".modal"), content: overlay.querySelector(".modal-body"), close };
  }

  /* ---------- confirm ---------- */
  function confirm(opts) {
    return new Promise((resolve) => {
      const danger = opts.danger;
      let settled = false;
      const finish = (value) => { if (!settled) { settled = true; resolve(value); } };
      const m = modal({
        title: opts.title || "Confirm",
        body: `<p style="margin:0;color:var(--text-2)">${Core.escapeHtml(opts.message || "")}</p>`,
        foot:
          `<button class="btn btn-ghost" data-cancel>Cancel</button>` +
          `<button class="btn ${danger ? "btn-danger" : "btn-primary"}" data-ok>${Core.escapeHtml(opts.confirmText || "Confirm")}</button>`,
        onClose: () => finish(false),
      });
      m.overlay.querySelector("[data-cancel]").onclick = () => { finish(false); m.close(); };
      m.overlay.querySelector("[data-ok]").onclick = () => { finish(true); m.close(); };
    });
  }

  /* ---------- prompt (text) ---------- */
  function prompt(opts) {
    return new Promise((resolve) => {
      let settled = false;
      const finish = (value) => { if (!settled) { settled = true; resolve(value); } };
      const m = modal({
        title: opts.title || "Input",
        body:
          `<p class="muted" style="margin:0 0 10px">${Core.escapeHtml(opts.message || "")}</p>` +
          `<input class="input" id="promptInput" type="${opts.type || "text"}" value="${Core.escapeHtml(opts.value || "")}" placeholder="${Core.escapeHtml(opts.placeholder || "")}"/>`,
        foot:
          `<button class="btn btn-ghost" data-cancel>Cancel</button>` +
          `<button class="btn btn-primary" data-ok>${Core.escapeHtml(opts.confirmText || "OK")}</button>`,
        onClose: () => finish(null),
      });
      const input = m.overlay.querySelector("#promptInput");
      setTimeout(() => input.focus(), 50);
      m.overlay.querySelector("[data-cancel]").onclick = () => { finish(null); m.close(); };
      m.overlay.querySelector("[data-ok]").onclick = () => { const v = input.value; finish(v); m.close(); };
      input.addEventListener("keydown", (e) => { if (e.key === "Enter") { const v = input.value; finish(v); m.close(); } });
    });
  }

  /* ---------- empty state ---------- */
  function emptyState(title, desc, iconName) {
    return `<div class="empty-state">${icon(iconName || "box", 48)}<h3>${Core.escapeHtml(title)}</h3><p>${Core.escapeHtml(desc || "")}</p></div>`;
  }

  /* ---------- table helper ---------- */
  function table(headCells, rowsHtml, opts) {
    opts = opts || {};
    return `<div class="table-wrap"><table class="tbl">
      <thead><tr>${headCells.map((h) => `<th class="${h.cls || ""}">${h.t}</th>`).join("")}</tr></thead>
      <tbody>${rowsHtml || `<tr><td colspan="${headCells.length}" class="text-center muted" style="padding:30px">No records found</td></tr>`}</tbody>
    </table></div>`;
  }

  /* ---------- pagination ---------- */
  function paginate(arr, page, per) {
    const total = Math.ceil(arr.length / per);
    const p = Math.max(1, Math.min(page, total || 1));
    return { page: p, total, items: arr.slice((p - 1) * per, p * per), per };
  }

  function notify(kind, title, desc, link) {
    return global.DB.notify(kind, title, desc, link);
  }

  /* ---------- shared password visibility controls ---------- */
  function passwordField(id, label, opts) {
    opts = opts || {};
    return `<div class="field"><label for="${id}">${label} ${opts.required ? '<span class="req">*</span>' : ""}</label><div class="password-field"><input class="input password-input" id="${id}" type="password" value="${Core.escapeHtml(opts.value || "")}" placeholder="${Core.escapeHtml(opts.placeholder || "")}" autocomplete="${Core.escapeHtml(opts.autocomplete || "current-password")}"><button type="button" class="password-toggle" data-password-toggle="${id}" aria-label="Show password" aria-pressed="false" title="Show password">${icon("eye", 16)}</button></div></div>`;
  }
  function bindPasswordToggles(scope) {
    const root = scope || document;
    root.querySelectorAll("[data-password-toggle]").forEach((button) => {
      if (button.dataset.passwordBound) return;
      button.dataset.passwordBound = "true";
      button.onclick = () => {
        const input = root.querySelector("#" + button.dataset.passwordToggle);
        if (!input) return;
        const show = input.type === "password";
        input.type = show ? "text" : "password";
        button.innerHTML = icon(show ? "eye-off" : "eye", 16);
        button.setAttribute("aria-label", show ? "Hide password" : "Show password");
        button.setAttribute("aria-pressed", show ? "true" : "false");
        button.title = show ? "Hide password" : "Show password";
      };
    });
  }

  /* ---------- lightweight local image optimization ---------- */
  function optimizeImage(file, opts) {
    opts = opts || {};
    return new Promise((resolve, reject) => {
      if (!file || !/^image\//.test(file.type || "")) { reject(new Error("Choose an image file (PNG, JPG, WebP, GIF or SVG).")); return; }
      if (file.size > 2 * 1024 * 1024) { reject(new Error("Choose an image smaller than 2 MB; it will be optimized before storage.")); return; }
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("Could not read the selected image."));
      reader.onload = () => {
        const image = new Image();
        image.onerror = () => reject(new Error("The selected image could not be opened."));
        image.onload = () => {
          try {
            if (!image.naturalWidth || !image.naturalHeight) { reject(new Error("The selected image is empty.")); return; }
            const maxSize = opts.maxSize || 512;
            const ratio = Math.min(1, maxSize / Math.max(image.naturalWidth, image.naturalHeight));
            let width = Math.max(1, Math.round(image.naturalWidth * ratio));
            let height = Math.max(1, Math.round(image.naturalHeight * ratio));
            let quality = opts.quality || 0.82;
            const maxBytes = opts.maxBytes || 180 * 1024;
            let last = "";
            for (let attempt = 0; attempt < 6; attempt++) {
              const canvas = document.createElement("canvas");
              canvas.width = width; canvas.height = height;
              const context = canvas.getContext("2d");
              if (!context) { reject(new Error("Image optimization is not supported by this browser.")); return; }
              context.drawImage(image, 0, 0, width, height);
              last = canvas.toDataURL("image/webp", quality);
              if (!last.startsWith("data:image/webp")) last = canvas.toDataURL("image/jpeg", quality);
              if (last.length <= maxBytes * 1.35 || attempt === 5) { resolve(last); return; }
              quality = Math.max(0.45, quality - 0.12);
              if (quality <= 0.45 && attempt % 2 === 1) {
                width = Math.max(1, Math.round(width * 0.75));
                height = Math.max(1, Math.round(height * 0.75));
              }
            }
          } catch (error) {
            reject(new Error("The selected image could not be optimized. Choose a self-contained image without external resources."));
          }
        };
        image.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  global.UI = { icon, toast, modal, confirm, prompt, emptyState, table, paginate, notify, passwordField, bindPasswordToggles, optimizeImage };
})(window);
