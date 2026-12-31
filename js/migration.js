/* ============================================================
   migration.js — Explicit, read-only legacy browser-data migration
   ------------------------------------------------------------
   This file is not a persistence or authentication mechanism. It reads the
   old gpstore_v1_* keys only when a user opens the migration UI, strips all
   credential fields, and sends a sanitized backup to the authorized server.
   It never removes or rewrites the legacy browser data.
   ============================================================ */
(function (global) {
  "use strict";
  const ROOT = "gpstore_v1";
  const CLIENTS_KEY = ROOT + "_clients";
  const SESSION_KEY = ROOT + "_session";
  const WS_PREFIX = ROOT + "_ws_";
  const CREDENTIAL_KEYS = new Set(["password", "passwordhash", "salt", "token", "session", "sessiontoken", "credentials", "credential", "secret", "apikey", "privatekey"]);

  function read(key) {
    try {
      const value = global.localStorage.getItem(key);
      return value == null ? null : JSON.parse(value);
    } catch { return null; }
  }
  function clone(value) { return value == null ? value : JSON.parse(JSON.stringify(value)); }
  function credentialKey(key) { return CREDENTIAL_KEYS.has(String(key || "").toLowerCase().replace(/[^a-z]/g, "")); }
  function sanitize(value) {
    if (Array.isArray(value)) return value.map(sanitize);
    if (!value || typeof value !== "object") return value;
    const result = {};
    for (const [key, child] of Object.entries(value)) {
      if (["__proto__", "constructor", "prototype"].includes(key)) continue;
      if (!credentialKey(key)) result[key] = sanitize(child);
    }
    return result;
  }
  function containsCredentials(value) {
    if (Array.isArray(value)) return value.some(containsCredentials);
    if (!value || typeof value !== "object") return false;
    return Object.entries(value).some(([key, child]) => credentialKey(key) || containsCredentials(child));
  }
  function workspaceKeys() {
    const keys = [];
    try {
      for (let index = 0; index < global.localStorage.length; index += 1) {
        const key = global.localStorage.key(index);
        if (key && key.startsWith(WS_PREFIX)) keys.push(key);
      }
    } catch { /* storage can be disabled; the UI reports no readable data */ }
    return keys;
  }
  function publicClient(client, id) {
    return {
      id: client?.id || id, businessName: client?.businessName || "Legacy GroceryPOS store",
      email: client?.email || "", ownerName: client?.ownerName || "",
      logo: client?.logo || null, setupComplete: client?.setupComplete !== false,
      createdAt: client?.createdAt || null,
    };
  }
  function cleanWorkspace(workspace) {
    // Legacy account records and staff sessions are identity material, not
    // business data. Remove credential-like fields at any nesting level before
    // constructing the backup checksum.
    return sanitize(workspace || {});
  }
  function inspect() {
    const storedClients = read(CLIENTS_KEY);
    const clients = Array.isArray(storedClients) ? storedClients.filter((client) => client && typeof client === "object") : [];
    const session = read(SESSION_KEY);
    const keys = workspaceKeys();
    const storedWorkspaces = keys.map((key) => ({ key, clientId: key.slice(WS_PREFIX.length), value: read(key) || {} }));
    const workspaces = storedWorkspaces.map(({ clientId, value: workspace }) => {
      const collections = ["categories", "products", "suppliers", "customers", "sales", "purchases", "expenses", "cash", "stockMovements", "returns", "employees", "notifications", "activities", "shifts"];
      const records = collections.reduce((sum, name) => sum + (Array.isArray(workspace[name]) ? workspace[name].length : 0), 0);
      return { clientId, records, employees: Array.isArray(workspace.employees) ? workspace.employees.length : 0 };
    });
    const ids = new Set([...clients.map((client) => client.id), ...workspaces.map((workspace) => workspace.clientId)].filter(Boolean));
    return {
      available: ids.size > 0,
      clients: [...ids].map((id) => publicClient(clients.find((client) => client.id === id), id)),
      workspaces,
      sessionClientId: session?.clientId || null,
      // Only a boolean is returned; no credential or session value is exposed.
      containsCredentials: containsCredentials(clients) || containsCredentials(session) || storedWorkspaces.some((item) => containsCredentials(item.value)),
    };
  }
  function payloadFor(clientId) {
    const storedClients = read(CLIENTS_KEY);
    const clients = Array.isArray(storedClients) ? storedClients.filter((item) => item && typeof item === "object") : [];
    const client = clients.find((item) => item.id === clientId);
    const workspace = read(WS_PREFIX + clientId);
    if (!workspace || typeof workspace !== "object" || Array.isArray(workspace)) throw new Error("No readable legacy workspace was found for this account.");
    const payload = {
      backupFormat: "GROCERY_POS_BACKUP", formatVersion: 1, appVersion: "1.1.0-legacy",
      exportedAt: new Date().toISOString(), client: publicClient(client, clientId),
      workspace: cleanWorkspace(workspace),
    };
    const body = {
      backupFormat: payload.backupFormat, formatVersion: payload.formatVersion,
      appVersion: payload.appVersion, exportedAt: payload.exportedAt,
      client: payload.client, workspace: payload.workspace,
    };
    payload.integrity = { algorithm: "fnv1a32", checksum: global.DB.checksum(body) };
    const verification = global.DB.verifyExport(payload);
    if (!verification.ok) throw new Error(verification.error);
    return payload;
  }
  async function migrate(clientId, mode, password) {
    if (!global.DB.isOnline() || global.DB.isLocked()) throw new Error("Sign in to the server before migrating browser data.");
    const payload = payloadFor(clientId);
    return global.DB.migrateLegacy(payload, mode, password);
  }
  function download(clientId) {
    const payload = payloadFor(clientId);
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob), anchor = document.createElement("a");
    anchor.href = url; anchor.download = `grocerypos-legacy-${clientId}.json`;
    document.body.appendChild(anchor); anchor.click(); anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    return payload;
  }

  global.LegacyMigration = { inspect, payloadFor, migrate, download };
})(window);
