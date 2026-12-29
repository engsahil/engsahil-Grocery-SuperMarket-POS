/* ============================================================
   db.js — Persistence, Authentication & Workspace Management
   ------------------------------------------------------------
   Architecture (client-isolated, per-workspace model):
   - Each "client" = one business account with its own secure login.
   - Authentication uses PBKDF2 password hashing (Web Crypto) with a
     per-account random salt. Plaintext passwords are never stored.
   - Every business record lives inside a SINGLE namespaced workspace
     object (gpstore_ws_<clientId>). This makes client data isolation,
     full export, full import and Clear-All-Data atomic and safe.
   - No cross-client data is ever shared or readable.

   NOTE ON CLOUD SYNC:
   This build ships a robust, fully-working localStorage persistence layer
   so the app runs and is testable immediately and deploys to Vercel as a
   static site. To enable true cross-device real-time sync, swap the
   read/write calls in this file for a Supabase (or equivalent) adapter —
   the data shape is identical. See docs/DEPLOYMENT.md.
   ============================================================ */
(function (global) {
  "use strict";

  const ROOT = "gpstore_v1";
  const CLIENTS_KEY = ROOT + "_clients";
  const SESSION_KEY = ROOT + "_session";
  const WS_PREFIX = ROOT + "_ws_";
  const SCHEMA_VERSION = 1;

  /* ---------- low level storage ---------- */
  function readRaw(key, fallback) {
    try {
      const v = localStorage.getItem(key);
      return v == null ? fallback : JSON.parse(v);
    } catch (e) {
      console.error("readRaw failed", key, e);
      return fallback;
    }
  }
  /* ---------- remote pause gate ----------
     js/remote-status.js is the only authority on whether the application is
     paused. While the server status is paused or not yet verified, every
     persistence call is rejected so no business record can be created or
     changed. Reads and all previously saved localStorage data are untouched;
     nothing is deleted or reset. */
  function assertWritable() {
    const gate = global.RemoteStatus;
    if (gate && typeof gate.isWriteBlocked === "function" && gate.isWriteBlocked()) {
      const error = new Error("The application is paused by the administrator. Changes are temporarily disabled and no data was saved.");
      error.code = "APP_PAUSED";
      throw error;
    }
  }
  function writeRaw(key, value) {
    assertWritable();
    localStorage.setItem(key, JSON.stringify(value));
  }

  /* ---------- id + crypto ---------- */
  function uid(prefix) {
    const rnd =
      (typeof crypto !== "undefined" && crypto.randomUUID)
        ? crypto.randomUUID()
        : "xxxxxxxxxxxx".replace(/x/g, () => ((Math.random() * 16) | 0).toString(16));
    return (prefix ? prefix + "_" : "") + rnd + Date.now().toString(36);
  }

  async function makeSalt() {
    const buf = new Uint8Array(16);
    crypto.getRandomValues(buf);
    return Array.from(buf).map((b) => b.toString(16).padStart(2, "0")).join("");
  }

  async function hashPassword(password, salt) {
    const enc = new TextEncoder();
    const keyMaterial = await crypto.subtle.importKey(
      "raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]
    );
    const bits = await crypto.subtle.deriveBits(
      { name: "PBKDF2", salt: enc.encode(salt), iterations: 120000, hash: "SHA-256" },
      keyMaterial, 256
    );
    return Array.from(new Uint8Array(bits))
      .map((b) => b.toString(16).padStart(2, "0")).join("");
  }

  /* ---------- clients (auth accounts) ---------- */
  function getClients() { return readRaw(CLIENTS_KEY, []); }
  function saveClients(list) { writeRaw(CLIENTS_KEY, list); }

  function findClientByEmail(email) {
    const e = (email || "").trim().toLowerCase();
    return getClients().find((c) => c.email.toLowerCase() === e) || null;
  }
  function findClientById(id) {
    return getClients().find((c) => c.id === id) || null;
  }

  async function createClient(account) {
    const clients = getClients();
    const salt = await makeSalt();
    const passwordHash = await hashPassword(account.password, salt);
    const client = {
      id: uid("cli"),
      businessName: account.businessName,
      email: (account.email || "").trim(),
      ownerName: account.ownerName || "",
      passwordHash,
      salt,
      logo: account.logo || null,
      setupComplete: false,
      createdAt: new Date().toISOString(),
    };
    clients.push(client);
    saveClients(clients);
    return client;
  }

  async function verifyClient(email, password) {
    const client = findClientByEmail(email);
    if (!client) return null;
    const hash = await hashPassword(password, client.salt);
    return hash === client.passwordHash ? client : null;
  }

  async function updateClientPassword(clientId, newPassword) {
    const clients = getClients();
    const c = clients.find((x) => x.id === clientId);
    if (!c) return;
    c.salt = await makeSalt();
    c.passwordHash = await hashPassword(newPassword, c.salt);
    saveClients(clients);
  }

  function setSetupComplete(clientId) {
    const clients = getClients();
    const c = clients.find((x) => x.id === clientId);
    if (c) { c.setupComplete = true; saveClients(clients); }
  }

  function updateClient(clientId, patch) {
    const clients = getClients();
    const c = clients.find((x) => x.id === clientId);
    if (!c) return null;
    Object.assign(c, patch);
    saveClients(clients);
    if (CURRENT && CURRENT.client && CURRENT.client.id === clientId) Object.assign(CURRENT.client, patch);
    return c;
  }

  /* ---------- session ---------- */
  function setSession(session) { writeRaw(SESSION_KEY, session); }
  function getSession() { return readRaw(SESSION_KEY, null); }
  function clearSession() { localStorage.removeItem(SESSION_KEY); }

  /* ---------- workspace (per-client business data) ---------- */
  function defaultWorkspace() {
    return {
      schemaVersion: SCHEMA_VERSION,
      settings: {
        business: { name: "", address: "", phone: "", email: "", logo: null, taxId: "", description: "", website: "", notes: "" },
        currency: { code: "PKR", symbol: "₨", position: "before", decimal: 2 },
        tax: { enabled: true, defaultRate: 0, inclusive: false, name: "Tax" },
        receipt: { header: "", footer: "Thank you for shopping with us!", width: 80, showLogo: true },
        barcode: { type: "CODE128", prefix: "200" },
        inventory: { allowNegative: false, trackExpiry: true },
        notifications: {
          lowStock: true, expiring: true, expired: true,
          purchase: true, supplierDue: true, customerDue: true, salesEvents: true,
        },
      },
      categories: [],
      products: [],
      suppliers: [],
      customers: [],
      sales: [],
      purchases: [],
      expenses: [],
      cash: [],
      stockMovements: [],
      returns: [],
      employees: [],
      notifications: [],
      activities: [],
      shifts: [],
    };
  }

  function getWorkspace(clientId) {
    const key = WS_PREFIX + clientId;
    let ws = readRaw(key, null);
    if (!ws) {
      ws = defaultWorkspace();
      writeRaw(key, ws);
    }
    // forward-compat: ensure all collections exist
    const def = defaultWorkspace();
    for (const k of Object.keys(def)) if (ws[k] == null) ws[k] = def[k];
    return ws;
  }
  function saveWorkspace(clientId, ws) { writeRaw(WS_PREFIX + clientId, ws); }

  /* ---------- current session context ---------- */
  let CURRENT = null; // { client, user }

  function sessionClient() {
    const s = getSession();
    if (!s) return null;
    return findClientById(s.clientId) || null;
  }

  function currentContext() {
    if (CURRENT) return CURRENT;
    const s = getSession();
    if (!s) return null;
    const client = findClientById(s.clientId);
    if (!client) return null;
    const ws = getWorkspace(client.id);
    CURRENT = { client, ws };
    return CURRENT;
  }

  function refreshContext() { CURRENT = null; return currentContext(); }

  /* ---------- generic collection helper ---------- */
  function col(name) {
    const ctx = currentContext();
    if (!ctx) throw new Error("No active session");
    return ctx.ws[name] || (ctx.ws[name] = []);
  }

  function listColl(name) { return col(name).slice(); }
  function saveColl(name, arr) {
    assertWritable();
    const ctx = currentContext();
    ctx.ws[name] = arr;
    saveWorkspace(ctx.client.id, ctx.ws);
  }
  function getRecord(name, id) { return col(name).find((r) => r.id === id) || null; }
  function insert(name, record) {
    assertWritable();
    const arr = col(name);
    arr.push(record);
    persist();
    return record;
  }
  function update(name, id, patch) {
    assertWritable();
    const arr = col(name);
    const idx = arr.findIndex((r) => r.id === id);
    if (idx === -1) return null;
    arr[idx] = Object.assign({}, arr[idx], patch);
    persist();
    return arr[idx];
  }
  function remove(name, id) {
    assertWritable();
    const arr = col(name);
    const idx = arr.findIndex((r) => r.id === id);
    if (idx === -1) return false;
    arr.splice(idx, 1);
    persist();
    return true;
  }
  function persist() {
    assertWritable();
    const ctx = currentContext();
    saveWorkspace(ctx.client.id, ctx.ws);
  }

  /* ---------- activity + notifications ---------- */
  function logActivity(type, message) {
    const ctx = currentContext();
    const rec = { id: uid("act"), type, message, at: new Date().toISOString(),
      by: ctx.user ? ctx.user.name : "System" };
    col("activities").unshift(rec);
    if (col("activities").length > 500) col("activities").length = 500;
    persist();
  }

  function notify(kind, title, desc, link) {
    const rec = {
      id: uid("ntf"), kind, title, desc, link: link || null,
      read: false, at: new Date().toISOString(),
    };
    col("notifications").unshift(rec);
    persist();
    if (global.App && typeof global.App.refreshNav === "function") global.App.refreshNav();
    return rec;
  }

  function markRead(id) {
    const n = getRecord("notifications", id);
    if (n) { n.read = true; persist(); }
  }
  function markAllRead() {
    col("notifications").forEach((n) => (n.read = true));
    persist();
  }
  function unreadCount() { return col("notifications").filter((n) => !n.read).length; }

  /* ---------- transaction reference generator ---------- */
  function nextRef(prefix, name, field) {
    const arr = col(name);
    const f = field || "ref";
    let max = 0;
    arr.forEach((r) => {
      const m = (r[f] || "").match(/(\d+)$/);
      if (m) max = Math.max(max, parseInt(m[1], 10));
    });
    return prefix + "-" + String(max + 1).padStart(6, "0");
  }

  /* ---------- Clear All Data (business records only) ---------- */
  function clearAllData() {
    const ctx = currentContext();
    const keepSettings = ctx.ws.settings;
    const keepEmployees = ctx.ws.employees; // user accounts are kept (auth infra)
    const fresh = defaultWorkspace();
    fresh.settings = keepSettings;       // preserve business + system settings
    // Demo metadata describes records, not a separate data-retention feature.
    // Clear All Data removes the records, so it must also remove that marker.
    if (fresh.settings.demoData) delete fresh.settings.demoData;
    fresh.employees = keepEmployees;     // preserve staff accounts
    ctx.ws = fresh;
    persist();
    logActivity("system", "All business data was cleared by an administrator.");
  }

  /* ---------- export / import ---------- */
  const EXPORT_COLLECTIONS = [
    "categories", "products", "suppliers", "customers", "sales", "purchases",
    "expenses", "cash", "stockMovements", "returns", "employees", "notifications",
    "activities", "shifts",
  ];

  function canonical(value) {
    if (value === null || typeof value !== "object") return JSON.stringify(value);
    if (Array.isArray(value)) return "[" + value.map((v) => canonical(v)).join(",") + "]";
    return "{" + Object.keys(value).sort().filter((k) => value[k] !== undefined)
      .map((k) => JSON.stringify(k) + ":" + canonical(value[k])).join(",") + "}";
  }

  function exportBody(payload) {
    return {
      backupFormat: payload.backupFormat,
      formatVersion: payload.formatVersion,
      appVersion: payload.appVersion,
      exportedAt: payload.exportedAt,
      client: payload.client,
      workspace: payload.workspace,
    };
  }

  function exportWorkspace() {
    const ctx = currentContext();
    // Clone the workspace so authentication secrets never leak into a backup.
    const workspace = JSON.parse(JSON.stringify(ctx.ws));
    workspace.employees = (workspace.employees || []).map((employee) => {
      const clean = Object.assign({}, employee);
      delete clean.salt;
      delete clean.passwordHash;
      return clean;
    });
    const payload = {
      backupFormat: "GROCERY_POS_BACKUP",
      formatVersion: 1,
      appVersion: "1.1.0",
      exportedAt: new Date().toISOString(),
      client: {
        id: ctx.client.id,
        businessName: ctx.client.businessName,
        email: ctx.client.email,
        ownerName: ctx.client.ownerName,
      },
      workspace,
    };
    payload.integrity = { algorithm: "fnv1a32", checksum: checksum(exportBody(payload)) };
    return payload;
  }

  function checksum(obj) {
    const str = canonical(obj);
    let h = 5381;
    for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) >>> 0;
    return ("00000000" + h.toString(16)).slice(-8);
  }

  function verifyExport(payload) {
    if (!payload || payload.backupFormat !== "GROCERY_POS_BACKUP") return { ok: false, error: "This is not a GroceryPOS backup file." };
    if (payload.formatVersion !== 1) return { ok: false, error: "Unsupported backup format version." };
    if (!payload.workspace || typeof payload.workspace !== "object" || Array.isArray(payload.workspace)) return { ok: false, error: "Backup has no valid workspace." };
    if (!payload.integrity || payload.integrity.algorithm !== "fnv1a32" || !payload.integrity.checksum) return { ok: false, error: "Backup integrity checksum is missing." };
    const expected = checksum(exportBody(payload));
    if (expected !== payload.integrity.checksum) return { ok: false, error: "Backup checksum does not match; the file may be damaged or modified." };
    const allowed = new Set(["schemaVersion", "settings"].concat(EXPORT_COLLECTIONS));
    for (const key of Object.keys(payload.workspace)) {
      if (!allowed.has(key)) return { ok: false, error: "Backup contains an unknown workspace section: " + key };
    }
    if (payload.workspace.settings && (typeof payload.workspace.settings !== "object" || Array.isArray(payload.workspace.settings))) return { ok: false, error: "Backup settings are invalid." };
    for (const key of EXPORT_COLLECTIONS) {
      if (payload.workspace[key] != null && !Array.isArray(payload.workspace[key])) return { ok: false, error: "Backup collection " + key + " is invalid." };
    }
    return { ok: true };
  }

  function mergeObjects(base, extra) {
    const out = Object.assign({}, base || {});
    Object.keys(extra || {}).forEach((key) => {
      const value = extra[key];
      if (value && typeof value === "object" && !Array.isArray(value) && out[key] && typeof out[key] === "object" && !Array.isArray(out[key])) out[key] = mergeObjects(out[key], value);
      else out[key] = value;
    });
    return out;
  }

  function importWorkspace(payload, mode) {
    const verification = verifyExport(payload);
    if (!verification.ok) throw new Error(verification.error);
    const ctx = currentContext();
    const incoming = JSON.parse(JSON.stringify(payload.workspace));
    const oldEmployees = ctx.ws.employees || [];
    function restoreEmployeeSecrets(employee) {
      const old = oldEmployees.find((e) => e.id === employee.id);
      if (old) { employee.salt = old.salt; employee.passwordHash = old.passwordHash; }
      return employee;
    }
    if (mode === "replace") {
      const fresh = defaultWorkspace();
      fresh.schemaVersion = incoming.schemaVersion || SCHEMA_VERSION;
      fresh.settings = mergeObjects(fresh.settings, incoming.settings || {});
      EXPORT_COLLECTIONS.forEach((key) => {
        fresh[key] = Array.isArray(incoming[key]) ? incoming[key] : [];
      });
      fresh.employees = fresh.employees.map(restoreEmployeeSecrets);
      ctx.ws = fresh;
    } else {
      // Merge by id. Existing records are never overwritten by an import.
      ctx.ws.settings = mergeObjects(ctx.ws.settings, incoming.settings || {});
      EXPORT_COLLECTIONS.forEach((key) => {
        const target = col(key);
        const existing = new Set(target.map((r) => r.id));
        (incoming[key] || []).forEach((record) => {
          if (!existing.has(record.id)) {
            if (key === "employees") restoreEmployeeSecrets(record);
            target.push(record);
          }
        });
      });
    }
    persist();
    logActivity("system", "Data import completed (mode: " + mode + ").");
  }

  global.DB = {
    /* storage */
    ROOT, SCHEMA_VERSION,
    readRaw, writeRaw, assertWritable,
    /* crypto */
    uid, hashPassword, makeSalt,
    /* clients */
    getClients, findClientByEmail, findClientById, createClient, verifyClient,
    updateClientPassword, setSetupComplete, updateClient,
    /* session */
    setSession, getSession, clearSession, sessionClient,
    /* workspace */
    getWorkspace, saveWorkspace, defaultWorkspace,
    currentContext, refreshContext,
    /* collections */
    col, listColl, saveColl, getRecord, insert, update, remove, persist,
    /* activity / notify */
    logActivity, notify, markRead, markAllRead, unreadCount,
    /* refs */
    nextRef,
    /* destructive */
    clearAllData,
    /* io */
    exportWorkspace, checksum, verifyExport, importWorkspace,
  };
})(window);
