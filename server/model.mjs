import { createHash, timingSafeEqual } from "node:crypto";

export const APP_VERSION = "2.0.0";
export const SESSION_COOKIE = "gp_session";
export const SESSION_TTL_MS = 8 * 60 * 60 * 1000;
export const MAX_BODY_BYTES = 12 * 1024 * 1024;

export const ROLE_CAPS = {
  admin: "*",
  manager: ["dashboard.view", "pos.use", "products.manage", "products.view", "categories.manage",
    "inventory.manage", "purchases.manage", "suppliers.manage", "customers.manage", "sales.view",
    "sales.refund", "returns.manage", "expenses.manage", "cash.manage", "employees.manage",
    "reports.view", "settings.view", "settings.manage", "data.export", "data.import"],
  cashier: ["dashboard.view", "pos.use", "products.view", "customers.manage", "sales.view",
    "sales.refund", "returns.manage", "cash.manage", "reports.view"],
  inventory: ["dashboard.view", "products.manage", "products.view", "categories.manage",
    "inventory.manage", "purchases.manage", "suppliers.manage", "returns.manage", "reports.view"],
  custom: [],
};

export const ROLE_LABEL = {
  admin: "Administrator", manager: "Manager", cashier: "Cashier",
  inventory: "Inventory Manager", custom: "Custom Role",
};

export const COLLECTIONS = [
  "categories", "products", "suppliers", "customers", "sales", "purchases",
  "expenses", "cash", "stockMovements", "returns", "employees", "notifications",
  "activities", "shifts",
];

export function defaultWorkspace() {
  return {
    schemaVersion: 1,
    settings: {
      business: { name: "", address: "", phone: "", email: "", logo: null, taxId: "", description: "", website: "", notes: "" },
      currency: { code: "PKR", symbol: "₨", position: "before", decimal: 2 },
      tax: { enabled: true, defaultRate: 0, inclusive: false, name: "Tax" },
      receipt: { header: "", footer: "Thank you for shopping with us!", width: 80, showLogo: true },
      barcode: { type: "CODE128", prefix: "200" },
      inventory: { allowNegative: false, trackExpiry: true },
      notifications: {
        lowStock: true, expiring: true, expired: true, purchase: true,
        supplierDue: true, customerDue: true, salesEvents: true,
      },
    },
    categories: [], products: [], suppliers: [], customers: [], sales: [], purchases: [],
    expenses: [], cash: [], stockMovements: [], returns: [], employees: [], notifications: [],
    activities: [], shifts: [],
  };
}

export function clone(value) {
  return value == null ? value : JSON.parse(JSON.stringify(value));
}

export function normalizeWorkspace(input) {
  const base = defaultWorkspace();
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Workspace must be an object.");
  const allowed = new Set(["schemaVersion", "settings", ...COLLECTIONS]);
  for (const key of Object.keys(input)) {
    if (!allowed.has(key)) throw new Error("Unknown workspace section: " + key);
  }
  const result = clone(base);
  result.schemaVersion = 1;
  if (input.settings != null) {
    if (typeof input.settings !== "object" || Array.isArray(input.settings)) throw new Error("Workspace settings are invalid.");
    result.settings = { ...result.settings, ...clone(input.settings) };
    for (const key of ["business", "currency", "tax", "receipt", "barcode", "inventory", "notifications"]) {
      if (input.settings[key] != null && (typeof input.settings[key] !== "object" || Array.isArray(input.settings[key]))) throw new Error("Workspace setting " + key + " is invalid.");
      result.settings[key] = { ...base.settings[key], ...(input.settings[key] || {}) };
    }
  }
  for (const key of COLLECTIONS) {
    const value = input[key] == null ? [] : input[key];
    if (!Array.isArray(value)) throw new Error("Workspace collection " + key + " is invalid.");
    if (value.some((record) => !record || typeof record !== "object" || Array.isArray(record))) throw new Error("Workspace collection " + key + " must contain objects.");
    result[key] = clone(value);
  }
  return result;
}

const CREDENTIAL_KEYS = new Set(["password", "passwordhash", "salt", "token", "session", "sessiontoken", "credentials", "credential", "secret", "apikey", "privatekey"]);

/** Remove identity/session material from data crossing a backup or snapshot boundary. */
export function withoutCredentials(value) {
  if (Array.isArray(value)) return value.map(withoutCredentials);
  if (!value || typeof value !== "object") return value;
  const result = {};
  for (const [key, child] of Object.entries(value)) {
    if (["__proto__", "constructor", "prototype"].includes(key)) continue;
    const normalized = key.toLowerCase().replace(/[^a-z]/g, "");
    if (!CREDENTIAL_KEYS.has(normalized)) result[key] = withoutCredentials(child);
  }
  return result;
}

export function publicClient(client) {
  if (!client) return null;
  return {
    id: client.id, businessName: client.businessName, email: client.email,
    ownerName: client.ownerName, logo: client.logo || null,
    setupComplete: !!client.setupComplete, createdAt: client.createdAt,
  };
}

export function publicWorkspace(workspace) {
  const result = withoutCredentials(clone(workspace));
  result.employees = (result.employees || []).map((employee) => {
    const clean = { ...employee };
    delete clean.salt;
    delete clean.passwordHash;
    return clean;
  });
  return result;
}

export function capsFor(role, permissions) {
  if (role === "admin") return "*";
  if (role === "custom") return Array.isArray(permissions) ? [...permissions] : [];
  return [...(ROLE_CAPS[role] || [])];
}

export function userFor(client, employee = null) {
  const isOwner = !employee;
  const role = isOwner ? "admin" : employee.role;
  const username = isOwner ? client.email : employee.username;
  const name = isOwner ? (client.ownerName || client.businessName) : employee.name;
  return {
    id: isOwner ? client.id : employee.id,
    clientId: client.id,
    name, role, username, isOwner,
    permissions: isOwner ? [] : (employee.permissions || []),
    caps: capsFor(role, isOwner ? [] : employee.permissions),
    roleLabel: ROLE_LABEL[role] || role,
  };
}

export function findUser(store, client, session) {
  if (!client || !session || session.clientId !== client.id) return null;
  if (typeof session.userId !== "string" || !session.userId) return null;
  // New sessions carry their account type. Never infer owner privileges from
  // an employee ID merely because it happens to equal the client ID.
  if (session.userType === "owner") {
    return session.userId === client.id ? userFor(client) : null;
  }
  if (session.userType && session.userType !== "employee") return null;
  const employees = (client.workspace?.employees || []).filter((item) => item.id === session.userId);
  if (session.userType === "employee" || session.userId !== client.id) {
    if (employees.length !== 1) return null;
    const employee = employees[0];
    if (employee.status === "disabled" || !["manager", "cashier", "inventory", "custom"].includes(employee.role)) return null;
    return userFor(client, employee);
  }
  // Sessions written by older versions have no account-type marker. Preserve
  // only unambiguous owner sessions; an employee with the same ID fails closed.
  return employees.length === 0 ? userFor(client) : null;
}

export function can(user, capability) {
  if (!user) return false;
  return user.caps === "*" || (Array.isArray(user.caps) && user.caps.includes(capability));
}

export function requireCap(user, capability) {
  if (!can(user, capability)) {
    const error = new Error("Your role does not allow this operation.");
    error.status = 403;
    error.code = "FORBIDDEN";
    throw error;
  }
}

export function hashToken(token) {
  return createHash("sha256").update(token).digest("hex");
}

export function safeEqual(actual, expected) {
  const a = Buffer.from(String(actual || ""));
  const b = Buffer.from(String(expected || ""));
  return a.length === b.length && timingSafeEqual(a, b);
}

export function round2(value) {
  return Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100;
}

export function nextRef(workspace, collection, prefix, field = "ref") {
  let max = 0;
  for (const record of workspace[collection] || []) {
    const match = String(record[field] || "").match(/(\d+)$/);
    if (match) max = Math.max(max, Number(match[1]));
  }
  return `${prefix}-${String(max + 1).padStart(6, "0")}`;
}

export function canonical(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  return "{" + Object.keys(value).sort().filter((key) => value[key] !== undefined)
    .map((key) => JSON.stringify(key) + ":" + canonical(value[key])).join(",") + "}";
}

export function checksum(value) {
  let hash = 5381;
  const text = canonical(value);
  for (let index = 0; index < text.length; index += 1) {
    hash = ((hash << 5) + hash + text.charCodeAt(index)) >>> 0;
  }
  return ("00000000" + hash.toString(16)).slice(-8);
}

export function exportPayload(client, workspace) {
  const cleanWorkspace = publicWorkspace(workspace);
  const payload = {
    backupFormat: "GROCERY_POS_BACKUP", formatVersion: 1, appVersion: APP_VERSION,
    exportedAt: new Date().toISOString(),
    client: publicClient(client),
    workspace: cleanWorkspace,
  };
  const body = {
    backupFormat: payload.backupFormat, formatVersion: payload.formatVersion,
    appVersion: payload.appVersion, exportedAt: payload.exportedAt,
    client: payload.client, workspace: payload.workspace,
  };
  payload.integrity = { algorithm: "fnv1a32", checksum: checksum(body) };
  return payload;
}

export function verifyBackup(payload) {
  if (!payload || payload.backupFormat !== "GROCERY_POS_BACKUP") throw new Error("This is not a GroceryPOS backup file.");
  if (payload.formatVersion !== 1) throw new Error("Unsupported backup format version.");
  if (!payload.workspace || typeof payload.workspace !== "object" || Array.isArray(payload.workspace)) throw new Error("Backup has no valid workspace.");
  if (!payload.integrity || payload.integrity.algorithm !== "fnv1a32" || !payload.integrity.checksum) throw new Error("Backup integrity checksum is missing.");
  const body = {
    backupFormat: payload.backupFormat, formatVersion: payload.formatVersion,
    appVersion: payload.appVersion, exportedAt: payload.exportedAt,
    client: payload.client, workspace: payload.workspace,
  };
  if (checksum(body) !== payload.integrity.checksum) throw new Error("Backup checksum does not match; the file may be damaged or modified.");
  return normalizeWorkspace(payload.workspace);
}

export function saleReturnTotals(workspace, saleId) {
  const totals = { returnedAmount: 0, refundedAmount: 0, creditApplied: 0, returnCost: 0, returnTax: 0 };
  for (const record of workspace.returns || []) {
    if (record.type !== "sales" || record.saleId !== saleId) continue;
    const exchange = record.returnType === "exchange";
    if (!exchange) totals.returnedAmount += Number(record.amount || 0);
    const refunded = record.refundedAmount != null ? Number(record.refundedAmount) : (!exchange ? Number(record.cashRefund || 0) : 0);
    totals.refundedAmount += refunded;
    if (!exchange) totals.creditApplied += Number(record.creditApplied != null ? record.creditApplied : Math.max(0, Number(record.amount || 0) - refunded));
    for (const item of record.items || []) {
      totals.returnCost += Number(item.cost || 0) * Number(item.qty || 0);
      totals.returnTax += Number(item.tax || 0);
    }
  }
  return totals;
}

export function saleBalance(workspace, sale) {
  if (!sale || (sale.status && sale.status !== "completed" && sale.status !== "credit")) return 0;
  const totals = saleReturnTotals(workspace, sale.id);
  return Math.max(0, Number(sale.total || 0) - Number(sale.paid || 0) - totals.returnedAmount + totals.refundedAmount);
}

export function customerBalance(workspace, customerId) {
  return round2((workspace.sales || [])
    .filter((sale) => sale.customerId === customerId && (sale.status === "completed" || sale.status === "credit"))
    .reduce((sum, sale) => sum + saleBalance(workspace, sale), 0));
}

export function refreshDerived(workspace) {
  for (const sale of workspace.sales || []) {
    if (sale.status !== "completed" && sale.status !== "credit") continue;
    const totals = saleReturnTotals(workspace, sale.id);
    const balance = saleBalance(workspace, sale);
    sale.returnedAmount = round2(totals.returnedAmount);
    sale.refundedAmount = round2(totals.refundedAmount);
    sale.creditApplied = round2(totals.creditApplied);
    sale.balance = round2(balance);
    sale.type = balance > 0.001 ? "credit" : "sale";
  }
  for (const customer of workspace.customers || []) {
    customer.balance = customerBalance(workspace, customer.id);
  }
  for (const supplier of workspace.suppliers || []) {
    supplier.balance = round2((workspace.purchases || [])
      .filter((purchase) => purchase.supplierId === supplier.id)
      .reduce((sum, purchase) => sum + Number(purchase.balance || 0), 0));
  }
  return workspace;
}

export function logActivity(workspace, user, type, message) {
  workspace.activities = workspace.activities || [];
  workspace.activities.unshift({
    id: `act_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`,
    type, message, at: new Date().toISOString(), by: user?.name || "System",
  });
  if (workspace.activities.length > 500) workspace.activities.length = 500;
}

export function notify(workspace, kind, title, description, link = null) {
  workspace.notifications = workspace.notifications || [];
  workspace.notifications.unshift({
    id: `ntf_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`,
    kind, title, desc: description, link, read: false, at: new Date().toISOString(),
  });
}
