/* ============================================================
   db.js — Server-authoritative persistence & transaction facade
   ------------------------------------------------------------
   There is deliberately no IndexedDB, localStorage, sessionStorage,
   Service Worker, or offline queue in this application. The only
   persistent identity is an HttpOnly cookie issued by the server.
   Business data exists in memory only after an authorized response.
   ============================================================ */
(function (global) {
  "use strict";

  const API_TIMEOUT = 8000;
  const HEARTBEAT_MS = 15000;
  const SCHEMA_VERSION = 1;
  let CURRENT = null;
  let STATUS = { hasAccounts: false, setupRequired: true };
  let ONLINE = false;
  let LOCKED = false;
  let ACTIVE_TX = null;
  let WRITE_QUEUE = Promise.resolve();
  let PENDING_WRITES = 0;
  let HEARTBEAT = null;
  let GENERATION = 0;

  function clone(value) { return value == null ? value : JSON.parse(JSON.stringify(value)); }
  function deepFreeze(value) {
    if (!value || typeof value !== "object" || Object.isFrozen(value)) return value;
    Object.freeze(value);
    Object.keys(value).forEach((key) => deepFreeze(value[key]));
    return value;
  }
  function failure(message, status = 0, code = "SERVER_UNAVAILABLE") {
    const error = new Error(message); error.status = status; error.code = code;
    error.network = status === 0; return error;
  }
  function assertOnline() {
    if (LOCKED || !ONLINE || !CURRENT) throw failure("The application is locked because the server cannot be validated.", 0, "LOCKED");
  }
  function dispatch(name, detail) {
    try { global.dispatchEvent(new CustomEvent(name, { detail })); } catch { /* older browsers */ }
  }

  async function api(path, options = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), options.timeout || API_TIMEOUT);
    const headers = { Accept: "application/json", ...(options.headers || {}) };
    if (options.body !== undefined) headers["Content-Type"] = "application/json";
    if (options.method && options.method !== "GET") headers["X-GroceryPOS-Request"] = "1";
    try {
      const response = await fetch(path, {
        method: options.method || "GET", headers, credentials: "same-origin", cache: "no-store",
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
        signal: controller.signal,
      });
      let payload = null;
      try { payload = await response.json(); } catch { payload = null; }
      if (!response.ok) {
        const error = failure(payload?.error || `Server request failed (${response.status}).`, response.status, payload?.code || "REQUEST_ERROR");
        error.network = false;
        throw error;
      }
      if (!payload || typeof payload !== "object") throw failure("The server returned an invalid response.", 502, "INVALID_RESPONSE");
      return payload;
    } catch (error) {
      if (error && error.status) throw error;
      const unavailable = failure("The server could not be reached. Protected operations are locked.", 0, "SERVER_UNAVAILABLE");
      unavailable.cause = error;
      throw unavailable;
    } finally { clearTimeout(timer); }
  }

  async function protectedApi(path, options = {}) {
    assertOnline();
    const generation = GENERATION;
    try {
      const data = await api(path, options);
      if (generation !== GENERATION) throw failure("The server session changed while a request was running.", 409, "SESSION_CHANGED");
      return data;
    } catch (error) { handleError(error); throw error; }
  }

  function setSnapshot(data, expectedGeneration = GENERATION) {
    if (expectedGeneration !== GENERATION) throw failure("The server session changed while a request was running.", 409, "SESSION_CHANGED");
    if (!data || !data.client || !data.user || !data.workspace || !Number.isInteger(data.revision)) {
      throw failure("The server returned an invalid workspace snapshot.", 502, "INVALID_RESPONSE");
    }
    CURRENT = {
      client: deepFreeze(clone(data.client)), user: deepFreeze(clone(data.user)),
      ws: deepFreeze(clone(data.workspace)), revision: data.revision,
    };
    ONLINE = true; LOCKED = false;
    STATUS.hasAccounts = true; STATUS.setupRequired = false;
    return CURRENT;
  }

  function clearMemory() { CURRENT = null; ACTIVE_TX = null; ONLINE = false; }
  function lock(message, unauthorized = false) {
    GENERATION += 1;
    clearMemory(); LOCKED = true;
    dispatch("grocerypos:lock", { message: message || "Server validation failed. Protected functionality is locked.", unauthorized });
  }
  function handleError(error) {
    if (!error) return;
    if (error.network || error.status === 401 || error.status >= 500 || error.status === 403 && error.code === "UNAUTHORIZED") {
      lock(error.message, error.status === 401);
    }
  }

  async function bootstrap() {
    const generation = GENERATION;
    const status = await api("/api/status");
    STATUS = { hasAccounts: !!status.hasAccounts, setupRequired: !!status.setupRequired };
    try {
      const data = await api("/api/auth/session");
      setSnapshot(data, generation);
      return { authenticated: true, ...data };
    } catch (error) {
      if (error.status === 401) {
        GENERATION += 1;
        clearMemory(); LOCKED = false;
        return { authenticated: false, ...STATUS };
      }
      throw error;
    }
  }

  async function refresh() {
    if (PENDING_WRITES) await WRITE_QUEUE;
    const data = await protectedApi("/api/workspace");
    return setSnapshot(data);
  }

  async function login(identifier, password) {
    const generation = GENERATION;
    const data = await api("/api/auth/login", { method: "POST", body: { identifier, password } });
    setSnapshot(data, generation); STATUS.hasAccounts = true; STATUS.setupRequired = false;
    return data;
  }
  async function setup(account) {
    const data = await api("/api/auth/setup", { method: "POST", body: account });
    STATUS.hasAccounts = true; STATUS.setupRequired = false;
    return data;
  }
  async function logout() {
    try {
      await api("/api/auth/logout", { method: "POST", body: {} });
      GENERATION += 1;
      clearMemory(); LOCKED = false;
    } catch (error) { handleError(error); throw error; }
  }
  async function changePassword(currentPassword, newPassword) {
    const data = await protectedApi("/api/auth/password", { method: "POST", body: { currentPassword, newPassword } });
    return setSnapshot(data);
  }
  async function verifyPassword(password) {
    return protectedApi("/api/auth/verify-password", { method: "POST", body: { password } });
  }
  async function updateProfile(patch) {
    const data = await protectedApi("/api/profile", { method: "POST", body: patch });
    return setSnapshot(data);
  }
  async function saveEmployee(employee, existingId) {
    const data = await protectedApi(existingId ? `/api/employees/${encodeURIComponent(existingId)}` : "/api/employees", {
      method: existingId ? "PUT" : "POST", body: employee,
    });
    return setSnapshot(data);
  }
  async function deleteEmployee(employeeId) {
    const data = await protectedApi(`/api/employees/${encodeURIComponent(employeeId)}`, { method: "DELETE", body: {} });
    return setSnapshot(data);
  }
  async function completeSale(payload) {
    const data = await protectedApi("/api/pos/sales", { method: "POST", body: payload });
    setSnapshot(data);
    return data;
  }
  async function holdSale(payload) {
    const data = await protectedApi("/api/pos/sales", { method: "POST", body: { ...payload, hold: true } });
    setSnapshot(data);
    return data;
  }

  /* ---------- transient context and read-only collection facade ---------- */
  function currentContext() {
    assertOnline();
    return ACTIVE_TX ? ACTIVE_TX.context : CURRENT;
  }
  function getSession() {
    if (!CURRENT) return null;
    return { clientId: CURRENT.client.id, userId: CURRENT.user.id, role: CURRENT.user.role, name: CURRENT.user.name };
  }
  function sessionClient() { return CURRENT ? CURRENT.client : null; }
  function hasAccounts() { return !!STATUS.hasAccounts; }
  function getClients() { return CURRENT ? [CURRENT.client] : []; }
  function findClientByEmail(identifier) {
    const value = String(identifier || "").trim().toLowerCase();
    return CURRENT && String(CURRENT.client.email || "").toLowerCase() === value ? CURRENT.client : null;
  }
  function findClientById(clientId) { return CURRENT && CURRENT.client.id === clientId ? CURRENT.client : null; }
  function getWorkspace(clientId) {
    const ctx = currentContext();
    if (ctx.client.id !== clientId) throw failure("Workspace access requires a server session for that workspace.", 403, "FORBIDDEN");
    return ctx.ws;
  }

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
        notifications: { lowStock: true, expiring: true, expired: true, purchase: true, supplierDue: true, customerDue: true, salesEvents: true },
      },
      categories: [], products: [], suppliers: [], customers: [], sales: [], purchases: [], expenses: [], cash: [],
      stockMovements: [], returns: [], employees: [], notifications: [], activities: [], shifts: [],
    };
  }

  function col(name) {
    const ctx = currentContext();
    if (!ctx.ws[name]) {
      if (ACTIVE_TX) ctx.ws[name] = [];
      else return [];
    }
    return ctx.ws[name];
  }
  function listColl(name) { return col(name).slice(); }
  function getRecord(name, recordId) { return col(name).find((record) => record.id === recordId) || null; }
  function nextRef(prefix, name, field) {
    const records = col(name), key = field || "ref";
    let max = 0;
    records.forEach((record) => {
      const match = String(record[key] || "").match(/(\d+)$/);
      if (match) max = Math.max(max, parseInt(match[1], 10));
    });
    return prefix + "-" + String(max + 1).padStart(6, "0");
  }
  function uid(prefix) {
    const random = global.crypto?.randomUUID ? global.crypto.randomUUID() : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}`;
    return `${prefix ? prefix + "_" : ""}${random}`;
  }

  function applyInsert(name, record) {
    const ctx = currentContext();
    if (!ctx.ws[name]) ctx.ws[name] = [];
    ctx.ws[name].push(record);
    return record;
  }
  function applyUpdate(name, recordId, patch) {
    const records = col(name), index = records.findIndex((record) => record.id === recordId);
    if (index === -1) return null;
    records[index] = Object.assign({}, records[index], clone(patch));
    return records[index];
  }
  function applyRemove(name, recordId) {
    const records = col(name), index = records.findIndex((record) => record.id === recordId);
    if (index === -1) return false;
    records.splice(index, 1); return true;
  }
  function applyActivity(type, message) {
    const ctx = currentContext();
    const record = { id: uid("act"), type, message, at: new Date().toISOString(), by: ctx.user?.name || "System" };
    if (!ctx.ws.activities) ctx.ws.activities = [];
    ctx.ws.activities.unshift(record);
    if (ctx.ws.activities.length > 500) ctx.ws.activities.length = 500;
    return record;
  }
  function applyNotify(kind, title, description, link) {
    const ctx = currentContext();
    const record = { id: uid("ntf"), kind, title, desc: description, link: link || null, read: false, at: new Date().toISOString() };
    if (!ctx.ws.notifications) ctx.ws.notifications = [];
    ctx.ws.notifications.unshift(record);
    return record;
  }

  /**
   * Run a synchronous group of existing DB calls as one atomic server write.
   * The callback works on a private draft; it is never sent anywhere until
   * the server has authorized the complete revision-checked transaction.
   */
  function transaction(callback, options = {}) {
    if (ACTIVE_TX) {
      const result = callback();
      if (result && typeof result.then === "function") throw new Error("Nested transactions must be synchronous.");
      return result;
    }
    assertOnline();
    if (typeof callback !== "function") throw new TypeError("A transaction callback is required.");
    const run = async () => {
      assertOnline();
      const previous = CURRENT;
      const requestGeneration = GENERATION;
      const draft = clone(previous.ws);
      const context = { client: previous.client, user: previous.user, ws: draft, revision: previous.revision };
      ACTIVE_TX = { context };
      let result;
      try {
        result = callback();
        if (result && typeof result.then === "function") throw new Error("Transaction callbacks must be synchronous; await form input before starting the transaction.");
      } catch (error) {
        ACTIVE_TX = null;
        throw error;
      }
      ACTIVE_TX = null;
      PENDING_WRITES += 1;
      try {
        const data = await api("/api/workspace/commit", {
          method: "POST", body: { baseRevision: previous.revision, workspace: draft, intent: options.intent || "crud" },
        });
        setSnapshot(data, requestGeneration);
        return result;
      } catch (error) {
        handleError(error);
        throw error;
      } finally { PENDING_WRITES -= 1; }
    };
    const promise = WRITE_QUEUE.then(run, run);
    WRITE_QUEUE = promise.catch(() => {});
    return promise;
  }

  function insert(name, record) {
    if (ACTIVE_TX) return applyInsert(name, clone(record));
    return transaction(() => applyInsert(name, clone(record)));
  }
  function update(name, recordId, patch) {
    if (ACTIVE_TX) return applyUpdate(name, recordId, patch);
    return transaction(() => applyUpdate(name, recordId, patch));
  }
  function remove(name, recordId) {
    if (ACTIVE_TX) return applyRemove(name, recordId);
    return transaction(() => applyRemove(name, recordId));
  }
  function saveColl(name, records) {
    if (ACTIVE_TX) { currentContext().ws[name] = clone(records); return currentContext().ws[name]; }
    return transaction(() => { currentContext().ws[name] = clone(records); return currentContext().ws[name]; });
  }
  function saveWorkspace(clientId, workspace) {
    if (!ACTIVE_TX) throw new Error("Direct workspace writes are disabled. Use DB.transaction or a server endpoint.");
    if (currentContext().client.id !== clientId) throw new Error("Workspace session mismatch.");
    currentContext().ws = workspace;
    return workspace;
  }
  function persist() {
    if (ACTIVE_TX) return;
    throw new Error("Direct workspace persistence is disabled. Use DB.transaction or a server endpoint.");
  }
  function logActivity(type, message) {
    if (ACTIVE_TX) return applyActivity(type, message);
    return transaction(() => applyActivity(type, message), { intent: "activity" });
  }
  function notify(kind, title, description, link) {
    if (ACTIVE_TX) return applyNotify(kind, title, description, link);
    return transaction(() => applyNotify(kind, title, description, link), { intent: "notification" });
  }
  async function markRead(recordId) {
    if (ACTIVE_TX) { const record = getRecord("notifications", recordId); if (record) record.read = true; return record; }
    const data = await protectedApi("/api/notifications/read", { method: "POST", body: { ids: [recordId] } });
    setSnapshot(data); return getRecord("notifications", recordId);
  }
  async function markAllRead() {
    if (ACTIVE_TX) { col("notifications").forEach((record) => { record.read = true; }); return; }
    const data = await protectedApi("/api/notifications/read", { method: "POST", body: { all: true } });
    setSnapshot(data);
  }
  function unreadCount() { return col("notifications").filter((record) => !record.read).length; }

  async function clearAllData(password) {
    const data = await protectedApi("/api/workspace/clear", { method: "POST", body: { password } });
    return setSnapshot(data);
  }

  /* ---------- backup / restore (the server repeats every validation) ---------- */
  const EXPORT_COLLECTIONS = ["categories", "products", "suppliers", "customers", "sales", "purchases", "expenses", "cash", "stockMovements", "returns", "employees", "notifications", "activities", "shifts"];
  function canonical(value) {
    if (value === null || typeof value !== "object") return JSON.stringify(value);
    if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
    return "{" + Object.keys(value).sort().filter((key) => value[key] !== undefined).map((key) => JSON.stringify(key) + ":" + canonical(value[key])).join(",") + "}";
  }
  function checksum(value) {
    const text = canonical(value); let hash = 5381;
    for (let index = 0; index < text.length; index += 1) hash = ((hash << 5) + hash + text.charCodeAt(index)) >>> 0;
    return ("00000000" + hash.toString(16)).slice(-8);
  }
  function exportBody(payload) {
    return { backupFormat: payload.backupFormat, formatVersion: payload.formatVersion, appVersion: payload.appVersion, exportedAt: payload.exportedAt, client: payload.client, workspace: payload.workspace };
  }
  async function exportWorkspace() { return protectedApi("/api/workspace/export"); }
  function verifyExport(payload) {
    if (!payload || payload.backupFormat !== "GROCERY_POS_BACKUP") return { ok: false, error: "This is not a GroceryPOS backup file." };
    if (payload.formatVersion !== 1) return { ok: false, error: "Unsupported backup format version." };
    if (!payload.workspace || typeof payload.workspace !== "object" || Array.isArray(payload.workspace)) return { ok: false, error: "Backup has no valid workspace." };
    if (!payload.integrity || payload.integrity.algorithm !== "fnv1a32" || !payload.integrity.checksum) return { ok: false, error: "Backup integrity checksum is missing." };
    if (checksum(exportBody(payload)) !== payload.integrity.checksum) return { ok: false, error: "Backup checksum does not match; the file may be damaged or modified." };
    const allowed = new Set(["schemaVersion", "settings"].concat(EXPORT_COLLECTIONS));
    for (const key of Object.keys(payload.workspace)) if (!allowed.has(key)) return { ok: false, error: "Backup contains an unknown workspace section: " + key };
    if (payload.workspace.settings && (typeof payload.workspace.settings !== "object" || Array.isArray(payload.workspace.settings))) return { ok: false, error: "Backup settings are invalid." };
    for (const key of EXPORT_COLLECTIONS) if (payload.workspace[key] != null && !Array.isArray(payload.workspace[key])) return { ok: false, error: "Backup collection " + key + " is invalid." };
    return { ok: true };
  }
  async function importWorkspace(payload, mode) {
    const verification = verifyExport(payload);
    if (!verification.ok) throw new Error(verification.error);
    const data = await protectedApi("/api/workspace/import", { method: "POST", body: { payload, mode } });
    return setSnapshot(data);
  }
  async function migrateLegacy(payload, mode, password) {
    const verification = verifyExport(payload);
    if (!verification.ok) throw new Error(verification.error);
    const data = await protectedApi("/api/workspace/import", { method: "POST", body: { payload, mode, legacy: true, password } });
    return setSnapshot(data);
  }

  /* ---------- availability / fail-closed lifecycle ---------- */
  async function heartbeatCheck() {
    if (PENDING_WRITES) return;
    if (!CURRENT && !LOCKED) {
      try { await api("/api/health", { timeout: 5000 }); }
      catch (error) { if (error.network || error.status >= 500) lock(error.message, false); }
      return;
    }
    try {
      const wasLocked = LOCKED;
      const data = await api("/api/auth/session", { timeout: 5000 });
      setSnapshot(data);
      if (wasLocked) dispatch("grocerypos:restored", {});
    } catch (error) {
      if (error.status === 401) lock(error.message, true);
      else if (error.network || error.status >= 500) lock(error.message, false);
    }
  }
  function startHeartbeat() {
    if (HEARTBEAT) clearInterval(HEARTBEAT);
    HEARTBEAT = setInterval(heartbeatCheck, HEARTBEAT_MS);
    global.addEventListener("offline", () => lock("Internet connection is unavailable. Protected functionality is locked.", false));
    global.addEventListener("online", () => { if (LOCKED && typeof global.Boot === "function") global.Boot(); });
    document.addEventListener("visibilitychange", () => { if (!document.hidden) heartbeatCheck(); });
  }

  global.DB = {
    SCHEMA_VERSION,
    bootstrap, refresh, login, setup, logout, changePassword, verifyPassword, updateProfile,
    saveEmployee, deleteEmployee, completeSale, holdSale,
    currentContext, getSession, sessionClient, hasAccounts, getClients, findClientByEmail, findClientById, getWorkspace,
    defaultWorkspace,
    col, listColl, saveColl, getRecord, insert, update, remove, persist, transaction,
    logActivity, notify, markRead, markAllRead, unreadCount, nextRef, uid,
    saveWorkspace, clearAllData, exportWorkspace, checksum, verifyExport, importWorkspace, migrateLegacy,
    startHeartbeat, lock,
    inTransaction: () => !!ACTIVE_TX,
    isLocked: () => LOCKED, isOnline: () => ONLINE && !LOCKED,
  };
})(window);
