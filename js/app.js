/* ============================================================
   app.js — Boot, server authentication, setup, shell & router
   ============================================================ */
(function (global) {
  "use strict";

  const DB = global.DB, Core = global.Core, UI = global.UI;

  /* Permissions are used for the existing UI. The server independently
     derives and enforces the same capabilities on every API request. */
  const ALL = "*";
  const ROLE_CAPS = {
    admin: ALL,
    manager: ["dashboard.view","pos.use","products.manage","products.view","categories.manage",
      "inventory.manage","purchases.manage","suppliers.manage","customers.manage","sales.view",
      "sales.refund","returns.manage","expenses.manage","cash.manage","employees.manage",
      "reports.view","settings.view","settings.manage","data.export","data.import"],
    cashier: ["dashboard.view","pos.use","products.view","customers.manage","sales.view",
      "sales.refund","returns.manage","cash.manage","reports.view"],
    inventory: ["dashboard.view","products.manage","products.view","categories.manage",
      "inventory.manage","purchases.manage","suppliers.manage","returns.manage","reports.view"],
  };
  const ROLE_LABEL = { admin: "Administrator", manager: "Manager", cashier: "Cashier", inventory: "Inventory Manager", custom: "Custom Role" };

  const Auth = {
    currentUser() {
      try { return DB.currentContext()?.user || null; } catch { return null; }
    },
    can(cap) {
      const user = this.currentUser();
      if (!user) return false;
      return user.caps === ALL || (Array.isArray(user.caps) && user.caps.includes(cap));
    },
    async authenticate(identifier, password) {
      const data = await DB.login(identifier, password);
      return data.user;
    },
    // DB.login has already created the HttpOnly server session.
    login() {},
    async logout() {
      await DB.logout();
      location.hash = "#/login";
      await Boot();
    },
    async setPassword(currentPassword, newPassword) {
      return DB.changePassword(currentPassword, newPassword);
    },
  };
  function can(cap) { return Auth.can(cap); }

  const App = {
    modules: {}, order: [],
    register(mod) { this.modules[mod.id] = mod; this.order.push(mod.id); },
    go(route) { location.hash = "#/" + route; },
    refreshNav() { refreshNotifBadge(); },
    refreshBusinessLogos() { refreshBusinessLogos(); },
    active: "dashboard",
  };

  function serverFailed(error) {
    const unauthorized = error && (error.status === 401 || error.status === 403 && error.code === "UNAUTHORIZED");
    const unavailable = error && (error.network || !error.status || error.status >= 500);
    const message = error?.message || "The server could not be validated.";
    if (unauthorized || unavailable) { DB.lock(message, !!unauthorized); return; }
    // A revision conflict or role denial is not a connectivity failure. Keep
    // the valid server snapshot and surface the actionable error instead.
    if (global.UI) UI.toast(message, "error");
  }

  async function bootRoute(shouldRefresh = true) {
    if (!DB.isOnline()) {
      if (DB.isLocked()) renderLocked("Server validation is required before protected functionality can be used.");
      else Boot();
      return;
    }
    if (shouldRefresh) {
      try { await DB.refresh(); }
      catch (error) { serverFailed(error); return; }
    }
    const hash = location.hash.replace(/^#\//, "") || "dashboard";
    const path = hash.split("?")[0].split("/")[0] || "dashboard";
    App.active = path;
    const mod = App.modules[App.active];
    const content = document.getElementById("content");
    if (!content) return;
    if (!mod) {
      content.innerHTML = UI.emptyState("Page not found", "The requested module does not exist.");
      return;
    }
    if (mod.roles && mod.roles.length && !can(mod.roles[0])) {
      content.innerHTML = UI.emptyState("Access restricted", "Your role does not have permission to open this module.", "shield");
      document.querySelectorAll(".nav-item").forEach((n) => n.classList.toggle("active", n.dataset.route === App.active));
      const titleEl = document.getElementById("pageTitle");
      if (titleEl) titleEl.textContent = mod.title;
      return;
    }
    content.innerHTML = "";
    const wrap = document.createElement("div");
    wrap.className = "view-enter";
    content.appendChild(wrap);
    try { mod.render(wrap, hash.split("/").slice(1)); }
    catch (e) {
      console.error(e);
      wrap.innerHTML = `<div class="empty-state">${UI.icon("alert",48)}<h3>Something went wrong</h3><p>${Core.escapeHtml(e.message)}</p></div>`;
    }
    document.querySelectorAll(".nav-item").forEach((n) => n.classList.toggle("active", n.dataset.route === App.active));
    const titleEl = document.getElementById("pageTitle");
    if (titleEl) titleEl.textContent = mod.title;
    window.scrollTo(0, 0);
  }

  const NAV = [
    { group: "MAIN", items: [
      { id: "dashboard", title: "Dashboard", icon: "dashboard" },
      { id: "pos", title: "Point of Sale", icon: "pos" },
    ]},
    { group: "CATALOG", items: [
      { id: "products", title: "Products", icon: "products" },
      { id: "categories", title: "Categories", icon: "categories" },
    ]},
    { group: "STOCK & PURCHASES", items: [
      { id: "inventory", title: "Inventory", icon: "inventory" },
      { id: "purchases", title: "Purchases", icon: "purchases" },
      { id: "suppliers", title: "Suppliers", icon: "suppliers" },
    ]},
    { group: "PEOPLE", items: [
      { id: "customers", title: "Customers", icon: "customers" },
      { id: "employees", title: "Employees", icon: "employees" },
    ]},
    { group: "SALES & FINANCE", items: [
      { id: "sales", title: "Sales", icon: "sales" },
      { id: "returns", title: "Returns", icon: "returns" },
      { id: "cash", title: "Cash Management", icon: "cash" },
      { id: "expenses", title: "Expenses", icon: "expenses" },
    ]},
    { group: "INSIGHTS", items: [
      { id: "reports", title: "Reports", icon: "reports" },
    ]},
    { group: "SYSTEM", items: [
      { id: "business-profile", title: "Business Profile", icon: "store" },
      { id: "settings", title: "Settings", icon: "settings" },
    ]},
  ];

  function businessLogoHtml(size) {
    try {
      const ctx = DB.currentContext();
      const logo = ctx?.ws.settings.business.logo || ctx?.client.logo;
      return logo ? `<img src="${Core.escapeHtml(logo)}" alt="Business logo">` : UI.icon("store", size || 20);
    } catch { return UI.icon("store", size || 20); }
  }
  function refreshBusinessLogos() {
    document.querySelectorAll("[data-business-logo]").forEach((button) => {
      if (!button.classList.contains("dashboard-profile-link")) button.innerHTML = businessLogoHtml(20);
    });
  }

  function renderShell() {
    const user = Auth.currentUser();
    if (!user) { renderLogin(); return; }
    const sidebarItems = NAV.map((g) =>
      `<div class="group-label">${g.group}</div>` +
      g.items.filter((it) => {
        const m = App.modules[it.id];
        if (!m) return false;
        if (m.roles && m.roles.length && !can(m.roles[0])) return false;
        return true;
      }).map((it) => `<div class="nav-item" data-route="${it.id}">${UI.icon(it.icon, 18)}<span>${it.title}</span></div>`).join("")
    ).join("");

    const appEl = document.getElementById("app");
    appEl.className = "app";
    appEl.innerHTML = `
      <aside class="sidebar" id="sidebar">
        <div class="brand"><button type="button" class="mark business-logo-link" data-business-logo title="Open Business Profile" aria-label="Open Business Profile">${businessLogoHtml(18)}</button><div>GroceryPOS<small>v2.0.0</small></div></div>
        <nav class="side-nav">${sidebarItems}</nav>
        <div class="side-foot">
          <div class="nav-item" data-action="profile" style="cursor:pointer">${UI.icon("user",18)}<span>My Profile</span></div>
          <div class="nav-item" data-action="logout" style="cursor:pointer">${UI.icon("logout",18)}<span>Sign Out</span></div>
          <div class="side-legal"><a href="#/privacy-policy">Privacy</a><span>&middot;</span><a href="#/terms-and-conditions">Terms</a></div>
        </div>
      </aside>
      <div class="main">
        <header class="topbar">
          <button class="menu-btn" id="menuBtn">${UI.icon("menu",22)}</button>
          <button type="button" class="topbar-business-logo" data-business-logo title="Open Business Profile" aria-label="Open Business Profile">${businessLogoHtml(20)}</button>
          <div class="page-title" id="pageTitle">Dashboard</div>
          <div class="search"><span class="ic">${UI.icon("search",16)}</span><input id="globalSearch" placeholder="Search products, customers, sales…" /></div>
          <div class="spacer"></div>
          <div style="position:relative">
            <button class="icon-btn" id="notifBtn">${UI.icon("bell",18)}<span class="count" id="notifCount" style="display:none">0</span></button>
            <div id="notifHost"></div>
          </div>
          <div class="user-chip" id="userChip">
            <div class="av">${Core.escapeHtml((user.name || "U").charAt(0).toUpperCase())}</div>
            <div><div class="nm">${Core.escapeHtml(user.name || "User")}</div><div class="rl">${Core.escapeHtml(user.roleLabel || user.role)}</div></div>
          </div>
        </header>
        <main class="content" id="content"></main>
      </div>`;

    appEl.onclick = (e) => {
      const logoButton = e.target.closest("[data-business-logo]");
      if (logoButton) { e.preventDefault(); App.go("business-profile"); }
    };
    document.querySelectorAll(".nav-item[data-route]").forEach((n) =>
      n.addEventListener("click", () => { App.go(n.dataset.route); closeSidebarMobile(); }));
    document.querySelectorAll(".side-foot .nav-item[data-action]").forEach((n) =>
      n.addEventListener("click", () => {
        const action = n.dataset.action;
        if (action === "logout") Auth.logout().catch(serverFailed);
        else if (action === "profile") App.go("profile");
      }));
    document.getElementById("menuBtn").addEventListener("click", () => document.getElementById("sidebar").classList.toggle("open"));
    document.getElementById("globalSearch").addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        const q = e.target.value.trim();
        if (q) App.go("pos?q=" + encodeURIComponent(q));
      }
    });
    const notifBtn = document.getElementById("notifBtn");
    notifBtn.addEventListener("click", (e) => { e.stopPropagation(); renderNotifPanel(); });
    document.addEventListener("click", (e) => {
      if (!e.target.closest("#notifHost") && !e.target.closest("#notifBtn")) {
        const host = document.getElementById("notifHost"); if (host) host.innerHTML = "";
      }
    });
    document.getElementById("userChip").addEventListener("click", (e) => {
      e.stopPropagation();
      const host = document.getElementById("notifHost");
      host.innerHTML = `<div class="menu-pop" style="position:absolute;right:0;top:48px;margin-top:0">
        <div class="mi" data-go="profile">${UI.icon("user",16)} My Profile</div>
        <div class="mi" data-go="settings">${UI.icon("settings",16)} Settings</div>
        <div class="sep"></div><div class="mi danger" data-logout>${UI.icon("logout",16)} Sign Out</div>
      </div>`;
      host.querySelector("[data-logout]").onclick = () => Auth.logout().catch(serverFailed);
      host.querySelector('[data-go="profile"]').onclick = () => { host.innerHTML=""; App.go("profile"); };
      host.querySelector('[data-go="settings"]').onclick = () => { host.innerHTML=""; App.go("settings"); };
    });
    refreshNotifBadge();
    bootRoute(false).catch(serverFailed);
  }

  function closeSidebarMobile() { document.getElementById("sidebar")?.classList.remove("open"); }
  function refreshNotifBadge() {
    let count = 0;
    try { count = DB.unreadCount(); } catch { return; }
    const element = document.getElementById("notifCount");
    if (!element) return;
    if (count > 0) { element.style.display = "grid"; element.textContent = count > 99 ? "99+" : count; }
    else element.style.display = "none";
  }
  function renderNotifPanel() {
    const host = document.getElementById("notifHost");
    if (!host) return;
    const canManageNotifications = Auth.can("settings.manage");
    let items;
    try { items = DB.listColl("notifications").slice(0, 30); } catch (error) { serverFailed(error); return; }
    const icFor = (kind) => ({ lowStock:"alert",expiring:"clock",expired:"alert",purchase:"truck",supplierDue:"suppliers",customerDue:"customers",sale:"sales",inventory:"inventory",system:"info" }[kind] || "info");
    const colorFor = (kind) => ({ lowStock:"amber",expiring:"amber",expired:"red",purchase:"blue",supplierDue:"amber",customerDue:"amber",sale:"green",inventory:"blue",system:"gray" }[kind] || "gray");
    host.innerHTML = `<div class="notif-host">
      <div style="display:flex;align-items:center;justify-content:space-between;padding:12px 14px;border-bottom:1px solid var(--border)"><strong style="font-size:14px">Notifications</strong>${canManageNotifications ? '<button class="link-btn" id="markAll">Mark all read</button>' : '<span class="muted small">Read-only</span>'}</div>
      ${items.length ? items.map((n) => `<div class="notif-item ${n.read ? "" : "unread"}" data-id="${n.id}" data-link="${n.link || ""}">
        <div class="n-ic pill ${colorFor(n.kind)}" style="border-radius:8px">${UI.icon(icFor(n.kind),16)}</div>
        <div style="flex:1;min-width:0"><div class="n-title">${Core.escapeHtml(n.title)}</div><div class="n-desc">${Core.escapeHtml(n.desc)}</div><div class="n-time">${Core.timeAgo(n.at)}</div></div>
      </div>`).join("") : `<div class="empty-state" style="padding:30px">${UI.icon("bell",32)}<h3 style="font-size:14px">All caught up</h3><p>No notifications yet.</p></div>`}
    </div>`;
    host.querySelectorAll(".notif-item").forEach((item) => {
      item.onclick = async () => {
        try {
          if (canManageNotifications) { await DB.markRead(item.dataset.id); refreshNotifBadge(); }
          const link = item.dataset.link; host.innerHTML = ""; if (link) App.go(link);
        } catch (error) { serverFailed(error); }
      };
    });
    const markAll = host.querySelector("#markAll");
    if (markAll) markAll.onclick = async () => {
      try { await DB.markAllRead(); refreshNotifBadge(); renderNotifPanel(); } catch (error) { serverFailed(error); }
    };
  }

  function renderLocked(message) {
    const appEl = document.getElementById("app");
    appEl.className = "";
    appEl.innerHTML = `<div class="auth-wrap">
      <div class="auth-brand"><div class="logo"><div class="mark">${UI.icon("lock",20)}</div> GroceryPOS</div>
        <div class="hero"><h1>Server connection required</h1><p>This application is strictly online-only. Business data and protected operations cannot be used without an authorized server response.</p></div>
        <div class="foot">GroceryPOS v2.0.0 &middot; Secure server mode</div>
      </div>
      <div class="auth-form-side"><div class="auth-form-stack"><div class="auth-card">
        <h2>Application locked</h2><div class="sub">${Core.escapeHtml(message || "The server is unavailable or the session is no longer authorized.")}</div>
        <p class="muted">No offline mode or local business-data fallback is available. Reconnect to the server and try again.</p>
        <button class="btn btn-primary btn-block" id="retryServer" type="button">Retry server connection</button>
      </div></div></div>
    </div>`;
    document.getElementById("retryServer")?.addEventListener("click", () => Boot());
  }

  function renderLogin(message) {
    const hasClients = DB.hasAccounts();
    const appEl = document.getElementById("app"); appEl.className = "";
    appEl.innerHTML = `<div class="auth-wrap">
      <div class="auth-brand"><div class="logo"><div class="mark">${UI.icon("store", 20)}</div> GroceryPOS</div>
        <div class="hero"><h1>Grocery Store &amp; Supermarket POS</h1><p>Simple, fast and server-dependent point-of-sale software.</p></div>
        <div class="foot">GroceryPOS v2.0.0 &middot; Retail Management</div></div>
      <div class="auth-form-side"><div class="auth-form-stack"><form class="auth-card" id="loginForm">
        <h2>Sign in</h2><div class="sub">${message ? Core.escapeHtml(message) : hasClients ? "Use your owner or staff username." : "Welcome — create your store to get started."}</div>
        <div class="field"><label for="loginId">Username <span class="req">*</span></label><input class="input" id="loginId" placeholder="your.username" autocomplete="username" /></div>
        ${UI.passwordField("loginPw", "Password", { required: true, placeholder: "••••••••", autocomplete: "current-password" })}
        <button class="btn btn-primary btn-block" type="submit" id="loginBtn">Sign In</button>
        ${hasClients ? `<div class="mt-2 text-center"><button type="button" class="link-btn" id="forgotBtn">Forgot password?</button></div>` : ""}
        ${!hasClients ? `<div class="mt-2 text-center muted small">New here? <button type="button" class="link-btn" id="setupLink">Set up your store</button></div>` : ""}
      </form><div class="auth-legal-links"><a href="#/privacy-policy">Privacy Policy</a><span>&middot;</span><a href="#/terms-and-conditions">Terms &amp; Conditions</a></div></div></div>
    </div>`;
    UI.bindPasswordToggles(appEl);
    const form = document.getElementById("loginForm");
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const button = document.getElementById("loginBtn");
      button.disabled = true; button.innerHTML = `<span class="spinner"></span>`;
      const identifier = document.getElementById("loginId").value.trim();
      const password = document.getElementById("loginPw").value;
      try {
        const data = await DB.login(identifier, password);
        if (!data.client.setupComplete) { location.hash = "#/setup"; await Boot(); return; }
        UI.toast("Welcome back, " + data.user.name.split(" ")[0] + "!", "success");
        App.go("dashboard");
      } catch (error) {
        if (error.network || error.status >= 500) serverFailed(error);
        else UI.toast(error.message || "Invalid credentials.", "error");
        button.disabled = false; button.textContent = "Sign In";
      }
    });
    document.getElementById("setupLink")?.addEventListener("click", async () => { location.hash = "#/setup"; await Boot(); });
    document.getElementById("forgotBtn")?.addEventListener("click", passwordRecovery);
  }

  async function passwordRecovery() {
    const modal = UI.modal({ title: "Password Recovery", wide: false,
      body: `<p class="muted mb-2">Confirm your username and current password. The server will verify them before allowing a new password. If you have forgotten it, ask another administrator for help.</p>
        <div class="field"><label for="recoveryId">Username</label><input class="input" id="recoveryId" autocomplete="username"></div>
        ${UI.passwordField("recoveryCurrent", "Current password", { required: true, autocomplete: "current-password" })}
        <div class="row2">${UI.passwordField("recoveryNew", "New password", { required: true, autocomplete: "new-password" })}${UI.passwordField("recoveryConfirm", "Confirm new password", { required: true, autocomplete: "new-password" })}</div>`,
      foot: `<button class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="recoverySave">${UI.icon("lock",15)} Reset Password</button>` });
    UI.bindPasswordToggles(modal.body);
    modal.body.querySelector("#recoverySave").onclick = async () => {
      const identifier = modal.body.querySelector("#recoveryId").value.trim();
      const current = modal.body.querySelector("#recoveryCurrent").value;
      const next = modal.body.querySelector("#recoveryNew").value;
      const confirm = modal.body.querySelector("#recoveryConfirm").value;
      if (next.length < 6) { UI.toast("New password must be at least 6 characters.", "warning"); return; }
      if (next !== confirm) { UI.toast("New passwords do not match.", "warning"); return; }
      try {
        await DB.login(identifier, current);
        await DB.changePassword(current, next);
        await DB.logout();
        modal.close(); UI.toast("Password reset. You can now sign in with the new password.", "success");
        location.hash = "#/login"; await Boot();
      } catch (error) { if (error.network || error.status >= 500) serverFailed(error); else UI.toast(error.message || "Account not found or current password is incorrect.", "error"); }
    };
  }

  function renderSetup() {
    let step = 0;
    const state = { owner: { name: "", username: "", password: "" } };
    const STEPS = [{ t: "Welcome" }, { t: "Owner Account" }];
    const appEl = document.getElementById("app"); appEl.className = "";
    appEl.innerHTML = `<div class="auth-wrap">
      <div class="auth-brand"><div class="logo"><div class="mark">${UI.icon("store",20)}</div> GroceryPOS</div>
        <div class="hero"><h1>Let's set up your store</h1><p>Start with your administrator account. Business details, currency, receipts and logo can be added later from Business Profile.</p>
          <ul class="feat"><li><span class="dot"></span> No demo or sample data is added</li><li><span class="dot"></span> Your data is stored on the authorized server</li><li><span class="dot"></span> Complete store setup whenever you are ready</li></ul></div>
        <div class="foot">Step <span id="stepNum">1</span> of ${STEPS.length}</div></div>
      <div class="auth-form-side"><div class="auth-card" id="setupCard" style="max-width:480px"><div class="steps" id="stepBar"></div><div id="setupBody"></div></div></div>
    </div>`;
    function renderSteps() {
      document.getElementById("stepBar").innerHTML = STEPS.map((item, index) => `<div class="step ${index === step ? "active" : index < step ? "done" : ""}"><span class="num">${index < step ? UI.icon("check", 12) : index + 1}</span>${item.t}</div>`).join("");
      document.getElementById("stepNum").textContent = step + 1;
    }
    function draw() {
      renderSteps();
      const body = document.getElementById("setupBody");
      if (step === 0) {
        body.innerHTML = `<h2>Welcome to GroceryPOS</h2><p class="sub">Create your secure administrator account in the next step. No business information is requested during setup.</p><div class="mt-3"><button class="btn btn-primary btn-block" id="next">Continue</button></div>`;
        body.querySelector("#next").onclick = () => { step = 1; draw(); };
      } else {
        body.innerHTML = `<h2>Create your administrator account</h2><p class="sub">Enter only your owner details. You can complete the Business Profile after signing in.</p>
          <div class="field"><label for="o_name">Owner Name <span class="req">*</span></label><input class="input" id="o_name" value="${Core.escapeHtml(state.owner.name)}" autocomplete="name"></div>
          <div class="field"><label for="o_user">Username <span class="req">*</span></label><input class="input" id="o_user" value="${Core.escapeHtml(state.owner.username)}" autocomplete="username" placeholder="your.username"></div>
          ${UI.passwordField("o_pw", "Password", { required: true, placeholder: "At least 6 characters", autocomplete: "new-password" })}
          <div class="mt-2 flex gap-1"><button class="btn btn-ghost" id="prev">Back</button><button class="btn btn-primary" id="next" style="margin-left:auto">Continue</button></div>`;
        body.querySelector("#prev").onclick = () => { step = 0; draw(); };
        body.querySelector("#next").onclick = () => {
          state.owner.name = body.querySelector("#o_name").value.trim();
          state.owner.username = body.querySelector("#o_user").value.trim();
          state.owner.password = body.querySelector("#o_pw").value;
          if (!state.owner.name || !state.owner.username || state.owner.password.length < 6) { UI.toast("Owner name, username and a 6+ character password are required.", "error"); return; }
          finishSetup(state);
        };
      }
      UI.bindPasswordToggles(body);
    }
    draw();
  }

  async function finishSetup(state) {
    const button = document.getElementById("next");
    if (button) { button.disabled = true; button.textContent = "Creating account…"; }
    try {
      await DB.setup({ businessName: "My Grocery Store", ownerName: state.owner.name, username: state.owner.username.trim(), password: state.owner.password });
      location.hash = "#/login"; UI.toast("Administrator account created. Please sign in.", "success"); await Boot();
    } catch (error) {
      if (button) { button.disabled = false; button.textContent = "Continue"; }
      if (error.network || error.status >= 500) serverFailed(error); else UI.toast("Setup failed: " + error.message, "error");
    }
  }

  async function Boot() {
    const route = location.hash.replace(/^#\//, "").split("?")[0].split("/")[0];
    if (global.LegalPages && global.LegalPages.isLegalRoute(route)) {
      const appEl = document.getElementById("app"); appEl.className = "";
      global.LegalPages.renderRoute(appEl, route); window.scrollTo(0, 0); return;
    }
    try {
      const result = await DB.bootstrap();
      if (result.authenticated) {
        if (!result.client.setupComplete) { renderSetup(); return; }
        renderShell(); return;
      }
      if (route === "setup" && !DB.hasAccounts()) { renderSetup(); return; }
      renderLogin();
    } catch (error) { serverFailed(error); }
  }

  global.App = App; global.Auth = Auth; global.Boot = Boot;
  global.ROLE_LABEL = ROLE_LABEL; global.ROLE_CAPS = ROLE_CAPS;

  global.addEventListener("hashchange", () => {
    const route = location.hash.replace(/^#\//, "").split("?")[0].split("/")[0];
    if (global.LegalPages && global.LegalPages.isLegalRoute(route)) { Boot(); return; }
    if (DB.isOnline() && document.getElementById("content")) bootRoute(true).catch(serverFailed);
    else Boot();
  });
  global.addEventListener("grocerypos:lock", (event) => {
    if (event.detail?.unauthorized) renderLogin(event.detail.message);
    else renderLocked(event.detail?.message);
  });
  global.addEventListener("grocerypos:restored", () => Boot());
  global.addEventListener("unhandledrejection", (event) => {
    console.error("Unhandled application request", event.reason);
    const error = event.reason;
    if (error?.network || error?.status === 401 || error?.status >= 500) serverFailed(error);
    else if (error?.message && global.UI) UI.toast(error.message, "error");
  });

  document.addEventListener("DOMContentLoaded", () => {
    if (!document.getElementById("app")) document.body.innerHTML = '<div id="app"></div>';
    DB.startHeartbeat();
    Boot();
  });
})(window);
