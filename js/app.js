/* ============================================================
   app.js — Boot, Authentication, Setup Wizard, Shell & Router
   ============================================================ */
(function (global) {
  "use strict";

  const DB = global.DB, Core = global.Core, UI = global.UI;

  /* ============================================================
     PERMISSIONS — role-based access control
     ============================================================ */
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

  function capsFor(role, permissions) {
    if (role === "admin") return ALL;
    if (role === "custom") return permissions || [];
    return ROLE_CAPS[role] || [];
  }
  function can(cap) {
    const u = Auth.currentUser();
    if (!u) return false;
    const caps = u.caps;
    if (caps === ALL) return true;
    return caps.indexOf(cap) !== -1;
  }

  /* ============================================================
     AUTH
     ============================================================ */
  const Auth = {
    currentUser() {
      const ctx = DB.currentContext();
      if (!ctx) return null;
      return ctx.user || null;
    },
    can(cap) { return can(cap); },
    async authenticate(identifier, password) {
      identifier = (identifier || "").trim();
      // 1) owner by email
      const client = DB.findClientByEmail(identifier);
      if (client) {
        const hash = await DB.hashPassword(password, client.salt);
        if (hash === client.passwordHash) {
          return this._makeUser(client, {
            id: client.id, name: client.ownerName || client.businessName,
            role: "admin", username: client.email, isOwner: true,
          });
        }
      }
      // 2) employee by username across clients (client-isolated resolution)
      for (const c of DB.getClients()) {
        const workspace = DB.getWorkspace(c.id);
        const emp = (workspace.employees || []).find((e) => e.username && e.username.toLowerCase() === identifier.toLowerCase() && e.status !== "disabled");
        if (emp) {
          const hash = await DB.hashPassword(password, emp.salt);
          if (hash === emp.passwordHash) {
            // ensure we re-resolve under correct client
            const realClient = DB.findClientById(c.id);
            return this._makeUser(realClient, {
              id: emp.id, name: emp.name, role: emp.role, username: emp.username,
              isOwner: false, permissions: emp.permissions,
            });
          }
        }
      }
      return null;
    },
    _makeUser(client, base) {
      return Object.assign({}, base, {
        clientId: client.id,
        caps: capsFor(base.role, base.permissions),
        roleLabel: ROLE_LABEL[base.role] || base.role,
      });
    },
    login(user) {
      DB.setSession({ clientId: user.clientId, userId: user.id, role: user.role, name: user.name, at: Date.now() });
      DB.refreshContext();
      const ctx = DB.currentContext();
      ctx.user = user;
      DB.logActivity("auth", user.name + " signed in.");
    },
    logout() {
      const u = this.currentUser();
      if (u) DB.logActivity("auth", u.name + " signed out.");
      DB.clearSession();
      DB.refreshContext();
      location.hash = "#/login";
      Boot();
    },
    async setPassword(newPassword) {
      const u = this.currentUser();
      if (!u) return;
      if (u.isOwner) await DB.updateClientPassword(u.clientId, newPassword);
      else {
        const emp = DB.getRecord("employees", u.id);
        if (emp) {
          emp.salt = await DB.makeSalt();
          emp.passwordHash = await DB.hashPassword(newPassword, emp.salt);
          DB.update("employees", emp.id, { salt: emp.salt, passwordHash: emp.passwordHash });
        }
      }
    },
  };

  /* ============================================================
     MODULE REGISTRY + ROUTER
     ============================================================ */
  const App = {
    modules: {},
    order: [],
    register(mod) {
      this.modules[mod.id] = mod;
      this.order.push(mod.id);
    },
    go(route) { location.hash = "#/" + route; },
    refreshNav() { refreshNotifBadge(); },
    refreshBusinessLogos() { refreshBusinessLogos(); },
    active: "dashboard",
  };

  function bootRoute() {
    const hash = location.hash.replace(/^#\//, "") || "dashboard";
    const path = hash.split("?")[0].split("/")[0] || "dashboard";
    App.active = path;
    const mod = App.modules[App.active];
    const content = document.getElementById("content");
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
    try {
      mod.render(wrap, hash.split("/").slice(1));
    } catch (e) {
      console.error(e);
      wrap.innerHTML = `<div class="empty-state">${UI.icon("alert",48)}<h3>Something went wrong</h3><p>${Core.escapeHtml(e.message)}</p></div>`;
    }
    document.querySelectorAll(".nav-item").forEach((n) =>
      n.classList.toggle("active", n.dataset.route === App.active));
    const titleEl = document.getElementById("pageTitle");
    if (titleEl) titleEl.textContent = mod.title;
    window.scrollTo(0, 0);
  }

  /* ============================================================
     SHELL
     ============================================================ */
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
    const logo = DB.currentContext() && DB.currentContext().ws.settings.business.logo;
    return logo ? `<img src="${Core.escapeHtml(logo)}" alt="Business logo">` : `<img src="assets/logo-mark.svg" alt="GroceryPOS" width="${size || 20}" height="${size || 20}">`;
  }

  function refreshBusinessLogos() {
    document.querySelectorAll("[data-business-logo]").forEach((button) => {
      if (!button.classList.contains("dashboard-profile-link")) button.innerHTML = businessLogoHtml(20);
    });
  }

  function renderShell() {
    const user = Auth.currentUser();
    const ctx = DB.currentContext();
    const sidebarItems = NAV.map((g) =>
      `<div class="group-label">${g.group}</div>` +
      g.items.filter((it) => {
        const m = App.modules[it.id];
        if (!m) return false;
        if (m.roles && m.roles.length && !can(m.roles[0])) return false;
        return true;
      }).map((it) =>
        `<div class="nav-item" data-route="${it.id}">${UI.icon(it.icon, 18)}<span>${it.title}</span></div>`
      ).join("")
    ).join("");

    const appEl = document.getElementById("app");
    appEl.className = "app";
    appEl.innerHTML = `
      <aside class="sidebar" id="sidebar">
        <div class="brand"><button type="button" class="mark business-logo-link" data-business-logo title="Open Business Profile" aria-label="Open Business Profile">${businessLogoHtml(18)}</button><div>GroceryPOS<small>v1.1.0</small></div></div>
        <nav class="side-nav">${sidebarItems}</nav>
        <div class="side-foot">
          <div class="nav-item" data-action="profile" style="cursor:pointer">${UI.icon("user",18)}<span>My Profile</span></div>
          <div class="nav-item" data-action="logout" style="cursor:pointer">${UI.icon("logout",18)}<span>Sign Out</span></div>
          <div class="side-legal">
            <a href="#/privacy-policy">Privacy</a>
            <span>&middot;</span>
            <a href="#/terms-and-conditions">Terms</a>
          </div>
        </div>
      </aside>
      <div class="main">
        <header class="topbar">
          <button class="menu-btn" id="menuBtn">${UI.icon("menu",22)}</button>
          <button type="button" class="topbar-business-logo" data-business-logo title="Open Business Profile" aria-label="Open Business Profile">${businessLogoHtml(20)}</button>
          <div class="page-title" id="pageTitle">Dashboard</div>
          <div class="search">
            <span class="ic">${UI.icon("search",16)}</span>
            <input id="globalSearch" placeholder="Search products, customers, sales…" />
          </div>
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

    // Business logo buttons are delegated so dashboard artwork can use the same control.
    appEl.onclick = (e) => {
      const logoButton = e.target.closest("[data-business-logo]");
      if (logoButton) { e.preventDefault(); App.go("business-profile"); }
    };

    // events
    document.querySelectorAll(".nav-item[data-route]").forEach((n) =>
      n.addEventListener("click", () => { App.go(n.dataset.route); closeSidebarMobile(); }));
    document.querySelectorAll(".side-foot .nav-item[data-action]").forEach((n) =>
      n.addEventListener("click", () => {
        const a = n.dataset.action;
        if (a === "logout") Auth.logout();
        else if (a === "profile") App.go("profile");
      }));
    document.getElementById("menuBtn").addEventListener("click", () =>
      document.getElementById("sidebar").classList.toggle("open"));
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
        const h = document.getElementById("notifHost"); if (h) h.innerHTML = "";
      }
    });
    document.getElementById("userChip").addEventListener("click", (e) => {
      e.stopPropagation();
      const h = document.getElementById("notifHost");
      h.innerHTML = `<div class="menu-pop" style="position:absolute;right:0;top:48px;margin-top:0">
        <div class="mi" data-go="profile">${UI.icon("user",16)} My Profile</div>
        <div class="mi" data-go="settings">${UI.icon("settings",16)} Settings</div>
        <div class="sep"></div>
        <div class="mi danger" data-logout>${UI.icon("logout",16)} Sign Out</div>
      </div>`;
      h.querySelector("[data-logout]").onclick = () => Auth.logout();
      h.querySelector('[data-go="profile"]').onclick = () => { h.innerHTML=""; App.go("profile"); };
      h.querySelector('[data-go="settings"]').onclick = () => { h.innerHTML=""; App.go("settings"); };
    });

    refreshNotifBadge();
    bootRoute();
  }

  function closeSidebarMobile() {
    const sb = document.getElementById("sidebar");
    if (sb) sb.classList.remove("open");
  }

  function refreshNotifBadge() {
    const c = DB.unreadCount();
    const el = document.getElementById("notifCount");
    if (!el) return;
    if (c > 0) { el.style.display = "grid"; el.textContent = c > 99 ? "99+" : c; }
    else el.style.display = "none";
  }

  function renderNotifPanel() {
    const host = document.getElementById("notifHost");
    const items = DB.listColl("notifications").slice(0, 30);
    const icFor = (k) => ({
      lowStock: "alert", expiring: "clock", expired: "alert", purchase: "truck",
      supplierDue: "suppliers", customerDue: "customers", sale: "sales", inventory: "inventory", system: "info",
    }[k] || "info");
    const colorFor = (k) => ({
      lowStock: "amber", expiring: "amber", expired: "red", purchase: "blue",
      supplierDue: "amber", customerDue: "amber", sale: "green", inventory: "blue", system: "gray",
    }[k] || "gray");
    host.innerHTML = `<div class="notif-host">
      <div style="display:flex;align-items:center;justify-content:space-between;padding:12px 14px;border-bottom:1px solid var(--border)">
        <strong style="font-size:14px">Notifications</strong>
        <button class="link-btn" id="markAll">Mark all read</button>
      </div>
      ${items.length ? items.map((n) => `
        <div class="notif-item ${n.read ? "" : "unread"}" data-id="${n.id}" data-link="${n.link || ""}">
          <div class="n-ic pill ${colorFor(n.kind)}" style="border-radius:8px">${UI.icon(icFor(n.kind),16)}</div>
          <div style="flex:1;min-width:0">
            <div class="n-title">${Core.escapeHtml(n.title)}</div>
            <div class="n-desc">${Core.escapeHtml(n.desc)}</div>
            <div class="n-time">${Core.timeAgo(n.at)}</div>
          </div>
        </div>`).join("") : `<div class="empty-state" style="padding:30px">${UI.icon("bell",32)}<h3 style="font-size:14px">All caught up</h3><p>No notifications yet.</p></div>`}
    </div>`;
    host.querySelectorAll(".notif-item").forEach((it) => {
      it.onclick = () => {
        DB.markRead(it.dataset.id);
        refreshNotifBadge();
        const link = it.dataset.link;
        host.innerHTML = "";
        if (link) App.go(link);
      };
    });
    const ma = host.querySelector("#markAll");
    if (ma) ma.onclick = () => { DB.markAllRead(); refreshNotifBadge(); renderNotifPanel(); };
  }

  /* ============================================================
     LOGIN SCREEN
     ============================================================ */
  function renderLogin() {
    const hasClients = DB.getClients().length > 0;
    const appEl = document.getElementById("app");
    appEl.className = "";
    appEl.innerHTML = `
      <div class="auth-wrap">
        <div class="auth-brand auth-brand-visual">
          <div class="logo">
            <img src="assets/logo-dark.svg" alt="GroceryPOS" class="auth-logo-img" />
          </div>
          <div class="auth-illustration-wrap">
            <img src="assets/login-illustration.svg" alt="Grocery and supermarket billing counter, shelves, shopping cart, and POS terminal" class="auth-illustration" />
          </div>
          <div class="foot">GroceryPOS v1.1.0 &middot; Retail Management</div>
        </div>
        <div class="auth-form-side">
          <div class="auth-form-stack">
            <form class="auth-card" id="loginForm">
              <div class="auth-card-logo">
                <img src="assets/logo-light.svg" alt="GroceryPOS" height="34" />
              </div>
              <h2>Sign in</h2>
              <div class="sub">${hasClients ? "Use your owner or staff username." : "Welcome — create your store to get started."}</div>
              <div class="field">
                <label for="loginId">Username <span class="req">*</span></label>
                <input class="input" id="loginId" placeholder="your.username" autocomplete="username" />
              </div>
              ${UI.passwordField("loginPw", "Password", { required: true, placeholder: "••••••••", autocomplete: "current-password" })}
              <button class="btn btn-primary btn-block" type="submit" id="loginBtn">Sign In</button>
              ${hasClients ? `<div class="mt-2 text-center"><button type="button" class="link-btn" id="forgotBtn">Forgot password?</button></div>` : ""}
              ${!hasClients ? `<div class="mt-2 text-center muted small">New here? <button type="button" class="link-btn" id="setupLink">Set up your store</button></div>` : ""}
            </form>
            <div class="auth-legal-links">
              <a href="#/privacy-policy">Privacy Policy</a>
              <span>&middot;</span>
              <a href="#/terms-and-conditions">Terms &amp; Conditions</a>
            </div>
          </div>
        </div>
      </div>`;

    UI.bindPasswordToggles(appEl);
    const form = document.getElementById("loginForm");
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const btn = document.getElementById("loginBtn");
      btn.disabled = true; btn.innerHTML = `<span class="spinner"></span>`;
      const id = document.getElementById("loginId").value.trim();
      const pw = document.getElementById("loginPw").value;
      const user = await Auth.authenticate(id, pw);
      if (!user) {
        UI.toast("Invalid credentials.", "error");
        btn.disabled = false; btn.textContent = "Sign In";
        return;
      }
      const client = DB.findClientById(user.clientId);
      if (!client.setupComplete) { location.hash = "#/setup"; Boot(); return; }
      Auth.login(user);
      UI.toast("Welcome back, " + user.name.split(" ")[0] + "!", "success");
      App.go("dashboard");
    });

    const setupLink = document.getElementById("setupLink");
    if (setupLink) setupLink.onclick = () => { location.hash = "#/setup"; Boot(); };
    const forgot = document.getElementById("forgotBtn");
    if (forgot) forgot.onclick = () => passwordRecovery();
  }

  function passwordRecovery() {
    const m = UI.modal({ title: "Password Recovery", wide: false,
      body: `<p class="muted mb-2">This is a local-only installation, so email ownership cannot be verified remotely. To prevent account takeover, confirm your current password before choosing a new one. If you have forgotten it, ask another administrator for help.</p>
        <div class="field"><label for="recoveryId">Username</label><input class="input" id="recoveryId" autocomplete="username"></div>
        ${UI.passwordField("recoveryCurrent", "Current password", { required: true, autocomplete: "current-password" })}
        <div class="row2">${UI.passwordField("recoveryNew", "New password", { required: true, autocomplete: "new-password" })}${UI.passwordField("recoveryConfirm", "Confirm new password", { required: true, autocomplete: "new-password" })}</div>`,
      foot: `<button class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="recoverySave">${UI.icon("lock",15)} Reset Password</button>` });
    UI.bindPasswordToggles(m.body);
    m.body.querySelector("#recoverySave").onclick = async () => {
      const id = m.body.querySelector("#recoveryId").value.trim();
      const current = m.body.querySelector("#recoveryCurrent").value;
      const next = m.body.querySelector("#recoveryNew").value;
      const confirm = m.body.querySelector("#recoveryConfirm").value;
      if (next.length < 6) { UI.toast("New password must be at least 6 characters.", "warning"); return; }
      if (next !== confirm) { UI.toast("New passwords do not match.", "warning"); return; }
      const user = await Auth.authenticate(id, current);
      if (!user) { UI.toast("Account not found or current password is incorrect.", "error"); return; }
      if (user.isOwner) {
        await DB.updateClientPassword(user.clientId, next);
      } else {
        const salt = await DB.makeSalt();
        const hash = await DB.hashPassword(next, salt);
        const ws = DB.getWorkspace(user.clientId);
        const employee = ws.employees.find((e) => e.id === user.id);
        if (!employee) { UI.toast("Account could not be found.", "error"); return; }
        employee.salt = salt; employee.passwordHash = hash;
        DB.saveWorkspace(user.clientId, ws);
      }
      m.close(); UI.toast("Password reset. You can now sign in with the new password.", "success");
    };
  }

  /* ============================================================
     FIRST-TIME SETUP WIZARD
     ============================================================ */
  function renderSetup() {
    let step = 0;
    const state = { owner: { name: "", username: "", password: "" } };
    const STEPS = [{ t: "Welcome" }, { t: "Owner Account" }];
    const appEl = document.getElementById("app");
    appEl.className = "";
    appEl.innerHTML = `
      <div class="auth-wrap">
        <div class="auth-brand">
          <div class="logo"><div class="mark">${UI.icon("store",20)}</div> GroceryPOS</div>
          <div class="hero">
            <h1>Let's set up your store</h1>
            <p>Start with your administrator account. Business details, currency, receipts and logo can be added later from Business Profile.</p>
            <ul class="feat">
              <li><span class="dot"></span> No demo or sample data is added</li>
              <li><span class="dot"></span> Your data stays isolated to your account</li>
              <li><span class="dot"></span> Complete store setup whenever you are ready</li>
            </ul>
          </div>
          <div class="foot">Step <span id="stepNum">1</span> of ${STEPS.length}</div>
        </div>
        <div class="auth-form-side">
          <div class="auth-card" id="setupCard" style="max-width:480px">
            <div class="steps" id="stepBar"></div>
            <div id="setupBody"></div>
          </div>
        </div>
      </div>`;

    function renderSteps() {
      document.getElementById("stepBar").innerHTML = STEPS.map((s, i) =>
        `<div class="step ${i === step ? "active" : i < step ? "done" : ""}">
          <span class="num">${i < step ? UI.icon("check", 12) : i + 1}</span>${s.t}</div>`).join("");
      document.getElementById("stepNum").textContent = step + 1;
    }

    function draw() {
      renderSteps();
      const b = document.getElementById("setupBody");
      if (step === 0) {
        b.innerHTML = `<h2>Welcome to GroceryPOS</h2>
          <p class="sub">Create your secure administrator account in the next step. No business information is requested during setup.</p>
          <div class="mt-3"><button class="btn btn-primary btn-block" id="next">Continue</button></div>`;
        b.querySelector("#next").onclick = () => { step = 1; draw(); };
      } else {
        b.innerHTML = `<h2>Create your administrator account</h2>
          <p class="sub">Enter only your owner details. You can complete the Business Profile after signing in.</p>
          <div class="field"><label for="o_name">Owner Name <span class="req">*</span></label><input class="input" id="o_name" value="${Core.escapeHtml(state.owner.name)}" autocomplete="name"></div>
          <div class="field"><label for="o_user">Username <span class="req">*</span></label><input class="input" id="o_user" value="${Core.escapeHtml(state.owner.username)}" autocomplete="username" placeholder="your.username"></div>
          ${UI.passwordField("o_pw", "Password", { required: true, placeholder: "At least 6 characters", autocomplete: "new-password" })}
          <div class="mt-2 flex gap-1"><button class="btn btn-ghost" id="prev">Back</button><button class="btn btn-primary" id="next" style="margin-left:auto">Continue</button></div>`;
        b.querySelector("#prev").onclick = () => { step = 0; draw(); };
        b.querySelector("#next").onclick = () => {
          state.owner.name = b.querySelector("#o_name").value.trim();
          state.owner.username = b.querySelector("#o_user").value.trim();
          state.owner.password = b.querySelector("#o_pw").value;
          if (!state.owner.name || !state.owner.username || state.owner.password.length < 6) {
            UI.toast("Owner name, username and a 6+ character password are required.", "error"); return;
          }
          const username = state.owner.username.toLowerCase();
          const duplicateOwner = DB.getClients().some((c) => (c.email || "").toLowerCase() === username);
          const duplicateEmployee = DB.getClients().some((c) => (DB.getWorkspace(c.id).employees || []).some((e) => (e.username || "").toLowerCase() === username));
          if (duplicateOwner || duplicateEmployee) { UI.toast("That username is already registered.", "error"); return; }
          finishSetup(state);
        };
      }
      UI.bindPasswordToggles(b);
    }
    draw();
  }

  async function finishSetup(state) {
    const button = document.getElementById("next");
    if (button) { button.disabled = true; button.textContent = "Creating account…"; }
    try {
      const client = await DB.createClient({
        businessName: "My Grocery Store",
        email: state.owner.username.trim(),
        ownerName: state.owner.name,
        password: state.owner.password,
      });
      const ws = DB.getWorkspace(client.id);
      ws.settings.business.name = "My Grocery Store";
      DB.saveWorkspace(client.id, ws);
      DB.setSetupComplete(client.id);
      DB.clearSession();
      DB.refreshContext();
      location.hash = "#/login";
      UI.toast("Administrator account created. Please sign in.", "success");
      Boot();
    } catch (e) {
      console.error(e);
      if (button) { button.disabled = false; button.textContent = "Continue"; }
      UI.toast("Setup failed: " + e.message, "error");
    }
  }

  /* ============================================================
     BOOT
     ============================================================ */
  function Boot() {
    const route = location.hash.replace(/^#\//, "").split("?")[0].split("/")[0];
    if (global.LegalPages && global.LegalPages.isLegalRoute(route)) {
      const appEl = document.getElementById("app");
      appEl.className = "";
      global.LegalPages.renderRoute(appEl, route);
      window.scrollTo(0, 0);
      return;
    }
    const session = DB.getSession();
    if (session) {
      const client = DB.findClientById(session.clientId);
      if (client) {
        if (!client.setupComplete) { renderSetup(); return; }
        // rehydrate user context
        const ctx = DB.currentContext();
        if (ctx && !ctx.user) {
          const emp = ctx.ws.employees.find((e) => e.id === session.userId);
          if (session.userId === client.id) {
            ctx.user = Auth._makeUser(client, { id: client.id, name: client.ownerName || client.businessName, role: "admin", username: client.email, isOwner: true });
          } else if (emp && emp.status !== "disabled") {
            ctx.user = Auth._makeUser(client, { id: emp.id, name: emp.name, role: emp.role, username: emp.username, isOwner: false, permissions: emp.permissions });
          } else { DB.clearSession(); renderLogin(); return; }
        }
        renderShell();
        return;
      }
    }
    // no session
    if (route === "setup") { renderSetup(); return; }
    renderLogin();
  }

  window.addEventListener("hashchange", () => {
    const route = location.hash.replace(/^#\//, "").split("?")[0].split("/")[0];
    if (global.LegalPages && global.LegalPages.isLegalRoute(route)) {
      Boot();
      return;
    }
    const s = DB.getSession();
    if (s && document.getElementById("content")) bootRoute();
    else Boot();
  });

  global.App = App;
  global.Auth = Auth;
  global.Boot = Boot;
  global.ROLE_LABEL = ROLE_LABEL;
  global.ROLE_CAPS = ROLE_CAPS;

  document.addEventListener("DOMContentLoaded", () => {
    if (!document.getElementById("app")) {
      document.body.innerHTML = '<div id="app"></div>';
    }
    Boot();
  });
})(window);
