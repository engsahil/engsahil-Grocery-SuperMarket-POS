import { randomBytes, randomUUID, pbkdf2 as pbkdf2Callback } from "node:crypto";
import { promisify } from "node:util";
import {
  APP_VERSION, COLLECTIONS, MAX_BODY_BYTES, ROLE_CAPS, ROLE_LABEL, SESSION_COOKIE, SESSION_TTL_MS,
  can, capsFor, checksum, clone, customerBalance, defaultWorkspace, exportPayload, findUser,
  hashToken, logActivity, nextRef, notify, publicClient, publicWorkspace, requireCap, round2,
  saleBalance, safeEqual, userFor, verifyBackup, normalizeWorkspace, refreshDerived, withoutCredentials,
} from "./model.mjs";
import { validateTransition } from "./transition.mjs";

const pbkdf2 = promisify(pbkdf2Callback);
const JSON_HEADERS = { "Content-Type": "application/json; charset=utf-8" };
const BUSINESS_COLLECTIONS = new Set(COLLECTIONS.filter((name) => !["employees", "notifications", "activities"].includes(name)));
const ALLOWED_WORKSPACE_KEYS = new Set(["schemaVersion", "settings", ...COLLECTIONS]);

function id(prefix) { return `${prefix}_${randomUUID()}`; }
function now() { return new Date().toISOString(); }
function error(status, message, code = "REQUEST_ERROR") {
  const result = new Error(message); result.status = status; result.code = code; return result;
}
function asString(value, max = 500) { return typeof value === "string" ? value.slice(0, max) : ""; }
function asNumber(value) { const number = Number(value); return Number.isFinite(number) ? number : 0; }
function asArray(value) { return Array.isArray(value) ? value : []; }
function same(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
function mergeObjects(base, extra) {
  const out = base && typeof base === "object" && !Array.isArray(base) ? clone(base) : {};
  if (!extra || typeof extra !== "object" || Array.isArray(extra)) return out;
  for (const [key, value] of Object.entries(extra)) {
    if (["__proto__", "constructor", "prototype"].includes(key)) continue;
    if (value && typeof value === "object" && !Array.isArray(value) && out[key] && typeof out[key] === "object" && !Array.isArray(out[key])) out[key] = mergeObjects(out[key], value);
    else out[key] = clone(value);
  }
  return out;
}

async function hashPassword(password, salt) {
  const derived = await pbkdf2(String(password), String(salt), 120000, 32, "sha256");
  return derived.toString("hex");
}
async function makeSalt() { return randomBytes(16).toString("hex"); }
async function verifyPassword(password, salt, expected) {
  const actual = await hashPassword(password, salt);
  return safeEqual(actual, expected);
}

function send(res, status, body, extraHeaders = {}) {
  const payload = status === 204 ? "" : JSON.stringify(body);
  res.writeHead(status, {
    ...JSON_HEADERS,
    "Cache-Control": "no-store, max-age=0",
    "Pragma": "no-cache",
    "Expires": "0",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    ...extraHeaders,
  });
  res.end(payload);
}

async function readJson(req) {
  const length = Number(req.headers["content-length"] || 0);
  if (length > MAX_BODY_BYTES) throw error(413, "Request body is too large.");
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw error(413, "Request body is too large.");
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("JSON body must be an object.");
    return parsed;
  } catch (cause) {
    if (cause.status) throw cause;
    throw error(400, cause.message === "JSON body must be an object." ? cause.message : "Request body must be valid JSON.");
  }
}

function parseCookies(req) {
  const result = {};
  for (const part of String(req.headers.cookie || "").split(";")) {
    const index = part.indexOf("=");
    if (index > 0) {
      try { result[part.slice(0, index).trim()] = decodeURIComponent(part.slice(index + 1).trim()); }
      catch { /* ignore malformed cookie values and treat the session as absent */ }
    }
  }
  return result;
}

function secureCookie(req, options) {
  return options.secureCookies || req.headers["x-forwarded-proto"] === "https" || req.socket.encrypted;
}
function sessionCookie(req, options, token, maxAge = SESSION_TTL_MS / 1000) {
  const secure = secureCookie(req, options) ? "; Secure" : "";
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${Math.floor(maxAge)}${secure}`;
}
function clearSessionCookie(req, options) {
  const secure = secureCookie(req, options) ? "; Secure" : "";
  return `${SESSION_COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${secure}`;
}

function currentSession(store, req) {
  const token = parseCookies(req)[SESSION_COOKIE];
  if (!token) return null;
  const tokenHash = hashToken(token);
  const session = store.data.sessions.find((item) => item.tokenHash === tokenHash && Number(item.expiresAt) > Date.now());
  if (!session) return null;
  const client = store.client(session.clientId);
  const user = findUser(store, client, session);
  if (!user) return null;
  return { token, tokenHash, session, client, user };
}

function requireAuth(store, req) {
  const auth = currentSession(store, req);
  if (!auth) throw error(401, "Your server session is missing, expired, or no longer authorized.", "UNAUTHORIZED");
  return auth;
}

// A request can wait behind another queued transaction. Re-resolve its session
// inside that transaction so role changes, password rotation, logout, and
// employee disablement cannot be bypassed with a stale request snapshot.
function reauthenticate(store, auth) {
  const session = store.data.sessions.find((item) => item.tokenHash === auth.tokenHash && Number(item.expiresAt) > Date.now());
  const client = session ? store.client(session.clientId) : null;
  const user = session && client ? findUser(store, client, session) : null;
  if (!session || !client || !user) throw error(401, "Your server session is no longer authorized.", "UNAUTHORIZED");
  return { token: auth.token, tokenHash: auth.tokenHash, session, client, user };
}

function requireMutation(req) {
  if (req.headers["x-grocerypos-request"] !== "1") throw error(403, "A same-origin API request header is required.", "CSRF");
  const origin = req.headers.origin;
  if (origin) {
    try {
      const originUrl = new URL(origin);
      const host = req.headers.host;
      if (originUrl.host !== host) throw error(403, "Cross-origin API requests are not allowed.", "CSRF");
    } catch (cause) {
      if (cause.status) throw cause;
      throw error(403, "Invalid request origin.", "CSRF");
    }
  }
}

function snapshot(store, client, user) {
  return {
    appVersion: APP_VERSION,
    client: publicClient(client),
    user,
    workspace: publicWorkspace(store.workspace(client.id)),
    revision: store.revision(client.id),
    serverTime: now(),
  };
}

function refreshedSnapshot(store, auth) {
  const client = store.client(auth.client.id);
  const user = findUser(store, client, { clientId: client.id, userId: auth.user.id }) || auth.user;
  return snapshot(store, client, user);
}

function createSession(store, client, user) {
  const token = randomBytes(32).toString("base64url");
  const session = {
    tokenHash: hashToken(token), clientId: client.id, userId: user.id,
    userType: user.isOwner ? "owner" : "employee",
    createdAt: now(), expiresAt: Date.now() + SESSION_TTL_MS,
  };
  store.data.sessions.push(session);
  // Keep the session list bounded without invalidating unrelated active users.
  if (store.data.sessions.length > 5000) store.data.sessions = store.data.sessions.slice(-5000);
  return token;
}

function revokeUserSessions(store, clientId, userId) {
  store.removeSessions((session) => session.clientId === clientId && session.userId === userId);
}

function findAccount(store, identifier) {
  const normalized = String(identifier || "").trim().toLowerCase();
  if (!normalized) return null;
  for (const client of store.data.clients) {
    if (String(client.email || "").trim().toLowerCase() === normalized) {
      return { client, employee: null };
    }
    const employees = store.workspace(client.id).employees || [];
    for (const employee of employees) {
      if (typeof employee.id !== "string" || !employee.id) continue;
      if (String(employee.username || "").trim().toLowerCase() !== normalized || employee.status === "disabled") continue;
      // Duplicate IDs make session identity ambiguous; do not issue a session
      // for one of those records. Staff roles never include owner/admin.
      if (employees.filter((item) => item.id === employee.id).length !== 1) continue;
      if (!["manager", "cashier", "inventory", "custom"].includes(employee.role)) continue;
      return { client, employee };
    }
  }
  return null;
}

function validateUsername(username) {
  const value = String(username || "").trim();
  if (value.length < 3 || value.length > 80 || !/^[a-zA-Z0-9._@-]+$/.test(value)) {
    throw error(400, "Username must be 3–80 characters using letters, numbers, dots, dashes, underscores, or @.");
  }
  return value;
}
function validatePassword(password) {
  if (typeof password !== "string" || password.length < 6 || password.length > 256) throw error(400, "Password must be between 6 and 256 characters.");
  return password;
}
function validateRole(role) {
  if (!["manager", "cashier", "inventory", "custom"].includes(role)) throw error(400, "Choose a valid staff role.");
  return role;
}
function validatePermissions(role, permissions) {
  if (role !== "custom") return [];
  const allowed = new Set([...ROLE_CAPS.manager, ...ROLE_CAPS.cashier, ...ROLE_CAPS.inventory, "employees.manage", "settings.manage", "data.export", "data.import"]);
  const result = [...new Set(asArray(permissions).map(String))].filter((cap) => allowed.has(cap));
  if (result.length !== asArray(permissions).length) throw error(400, "One or more permissions are not valid.");
  return result;
}

function assertUniqueUsername(store, username, except = null) {
  const normalized = username.toLowerCase();
  for (const client of store.data.clients) {
    // Owner and staff logins share the same identifier namespace. Skip only
    // the specific employee being updated, never the owner login.
    if (String(client.email || "").toLowerCase() === normalized) throw error(409, "That username is already registered.");
    for (const employee of store.workspace(client.id).employees || []) {
      const isExcept = except && except.clientId === client.id && except.employeeId === employee.id;
      if (String(employee.username || "").toLowerCase() === normalized && !isExcept) throw error(409, "That username is already registered.");
    }
  }
}

function changedSections(before, after) {
  const changed = [];
  for (const key of Object.keys(after)) {
    if (key === "schemaVersion") {
      if (before[key] !== after[key]) throw error(400, "Workspace schema version cannot be changed.");
      continue;
    }
    if (!same(before[key], after[key])) changed.push(key);
  }
  return changed;
}

const COLLECTION_CAPS = {
  // Generic CRUD is used by the small reusable entity pages only. Financial,
  // inventory, and product mutations have dedicated server-side workflows.
  categories: ["categories.manage"], suppliers: ["suppliers.manage"],
  customers: ["customers.manage"],
};

const INTENT_RULES = {
  sale_return: { caps: ["returns.manage"], allowed: ["products", "stockMovements", "sales", "returns", "cash", "customers", "activities", "notifications"] },
  sale_cancel: { caps: ["sales.refund"], allowed: ["products", "stockMovements", "sales", "cash", "customers", "activities", "notifications"] },
  purchase_order: { caps: ["purchases.manage"], allowed: ["purchases", "suppliers", "activities", "notifications"] },
  purchase_receive: { caps: ["purchases.manage"], allowed: ["products", "stockMovements", "purchases", "activities", "notifications"] },
  purchase_return: { caps: ["returns.manage", "purchases.manage"], allowed: ["products", "stockMovements", "purchases", "returns", "cash", "suppliers", "activities", "notifications"] },
  customer_payment: { caps: ["customers.manage"], allowed: ["cash", "sales", "customers", "activities", "notifications"] },
  supplier_payment: { caps: ["suppliers.manage", "purchases.manage"], allowed: ["cash", "purchases", "suppliers", "activities", "notifications"] },
  expense: { caps: ["expenses.manage"], allowed: ["expenses", "cash", "activities", "notifications"] },
  inventory: { caps: ["inventory.manage"], allowed: ["products", "stockMovements", "activities", "notifications"] },
  cash: { caps: ["cash.manage"], allowed: ["cash", "shifts", "activities", "notifications"] },
  settings: { caps: ["settings.manage"], allowed: ["settings"] },
  products: { caps: ["products.manage"], allowed: ["products", "stockMovements", "activities", "notifications"] },
  expense_categories: { caps: ["expenses.manage"], allowed: ["settings"] },
  notification: { caps: ["settings.manage"], allowed: ["notifications"] },
  hold: { caps: ["pos.use"], allowed: ["sales"] },
  activity: { anyAuthenticated: true, allowed: ["activities"] },
  demo: { admin: true, allowed: ["settings", ...COLLECTIONS.filter((name) => name !== "employees")] },
};

function anyCap(user, caps) { return caps.some((cap) => can(user, cap)); }

function assertIntent(user, intent, changed, before, after) {
  if (intent === "crud") {
    for (const key of changed) {
      if (key === "employees") throw error(403, "Employee credentials and roles must be changed through the employee API.", "FORBIDDEN");
      if (key === "notifications" || key === "activities") throw error(403, "Audit and notification history requires a dedicated workflow intent.", "FORBIDDEN");
      const caps = COLLECTION_CAPS[key];
      if (!caps) throw error(403, `Workspace section ${key} cannot be changed.`, "FORBIDDEN");
      if (!anyCap(user, caps)) throw error(403, `Your role does not allow changes to ${key}.`, "FORBIDDEN");
    }
    return;
  }
  const rule = INTENT_RULES[intent];
  if (!rule) throw error(400, "Unknown workspace transaction type.");
  if (rule.admin && !(user.isOwner || user.role === "admin")) throw error(403, "Only the store owner or an administrator can perform this operation.", "FORBIDDEN");
  if (rule.anyAuthenticated && !user) throw error(401, "Authentication is required.", "UNAUTHORIZED");
  if (rule.caps && !anyCap(user, rule.caps)) throw error(403, "Your role does not allow this workflow.", "FORBIDDEN");
  const disallowed = changed.filter((key) => !rule.allowed.includes(key));
  if (disallowed.length) throw error(403, `This workflow cannot change: ${disallowed.join(", ")}.`, "FORBIDDEN");

  // Workflow callbacks may append their own audit/notification entries, but
  // they cannot rewrite or erase history. Demo data has separate marked-record
  // rules below because removing demo fixtures also removes their audit rows.
  if (intent !== "demo") {
    for (const key of ["activities", "notifications"]) {
      const oldRecords = before[key] || [], newRecords = after[key] || [];
      const newById = new Map(newRecords.map((record) => [record.id, record]));
      for (const old of oldRecords) {
        const current = newById.get(old.id);
        if (!current || !same(old, current)) throw error(403, `Existing ${key} are immutable in this workflow.`, "FORBIDDEN");
      }
    }
  }
  if (intent === "activity") {
    const oldIds = new Set((before.activities || []).map((record) => record.id));
    const added = (after.activities || []).filter((record) => !oldIds.has(record.id));
    if (added.length !== 1 || (after.activities || []).length !== (before.activities || []).length + 1) throw error(403, "Activity transactions must append exactly one entry.", "FORBIDDEN");
  }
  if (intent === "notification") {
    const oldIds = new Set((before.notifications || []).map((record) => record.id));
    if ((after.notifications || []).some((record) => !oldIds.has(record.id) && record.read)) throw error(403, "New notifications must start unread.", "FORBIDDEN");
  }

  if (intent === "expense_categories") {
    const oldSettings = { ...(before.settings || {}) }, newSettings = { ...(after.settings || {}) };
    delete oldSettings.expenseCategories; delete newSettings.expenseCategories;
    if (!same(oldSettings, newSettings)) throw error(403, "Expense category management cannot change other settings.", "FORBIDDEN");
  }
  if (intent === "hold") {
    const beforeSales = new Map((before.sales || []).map((record) => [record.id, record]));
    const afterSales = new Map((after.sales || []).map((record) => [record.id, record]));
    for (const [recordId, record] of afterSales) {
      const old = beforeSales.get(recordId);
      if (!old) throw error(403, "Held sales must be created through the server-priced POS hold endpoint.", "FORBIDDEN");
      if (old && !same(old, record)) throw error(403, "Existing invoices cannot be edited through the hold workflow.", "FORBIDDEN");
    }
    for (const [recordId, record] of beforeSales) if (!afterSales.has(recordId) && record.status !== "held") throw error(403, "Only held sales can be removed.", "FORBIDDEN");
  }
  if (intent === "demo") assertDemoTransaction(before, after);
}

function isDemo(record) { return record?.demoDatasetId === "pakistani-grocery-demo-v1"; }
function assertDemoTransaction(before, after) {
  for (const key of COLLECTIONS) {
    if (key === "employees") continue;
    const oldRecords = before[key] || [], newRecords = after[key] || [];
    const oldMap = new Map(oldRecords.map((record) => [record.id, record]));
    const newMap = new Map(newRecords.map((record) => [record.id, record]));
    for (const record of newRecords) {
      const old = oldMap.get(record.id);
      if (!old && !isDemo(record)) throw error(403, "Demo loading can only add marked demo records.", "FORBIDDEN");
      if (old && !isDemo(old) && !same(old, record)) throw error(403, "Demo loading cannot modify genuine records.", "FORBIDDEN");
    }
    for (const record of oldRecords) if (!newMap.has(record.id) && !isDemo(record)) throw error(403, "Demo removal cannot delete genuine records.", "FORBIDDEN");
    for (const record of newRecords) {
      const old = oldMap.get(record.id);
      if (old && isDemo(old) && !isDemo(record)) throw error(403, "Demo records cannot be converted into genuine records.", "FORBIDDEN");
    }
  }
  const oldSettings = before.settings || {}, newSettings = after.settings || {};
  const oldDemo = oldSettings.demoData, newDemo = newSettings.demoData;
  const oldWithoutDemo = { ...oldSettings }, newWithoutDemo = { ...newSettings };
  delete oldWithoutDemo.demoData; delete newWithoutDemo.demoData;
  if (!same(oldWithoutDemo, newWithoutDemo)) throw error(403, "Demo operations cannot change other business settings.", "FORBIDDEN");
  if (newDemo && newDemo.datasetId !== "pakistani-grocery-demo-v1") throw error(403, "Invalid demo metadata.", "FORBIDDEN");
  if (oldDemo && !newDemo && (after.categories || []).some((record) => !isDemo(record) && (before.categories || []).some((old) => old.id === record.id && !same(old, record)))) throw error(403, "Invalid demo removal.", "FORBIDDEN");
}

async function commitWorkspace(store, auth, body) {
  auth = reauthenticate(store, auth);
  const client = auth.client;
  const baseRevision = Number(body.baseRevision);
  if (!Number.isInteger(baseRevision) || baseRevision !== store.revision(client.id)) {
    throw error(409, "This workspace changed in another session. Refresh and try again.", "REVISION_CONFLICT");
  }
  const current = store.workspace(client.id);
  let submitted;
  try { submitted = withoutCredentials(normalizeWorkspace(body.workspace)); }
  catch (cause) { throw error(400, cause.message || "Workspace data is invalid."); }
  // Password hashes and salts never travel to or from the browser. Preserve
  // server-held secrets when merging the public employee list.
  const oldEmployees = new Map((current.employees || []).map((employee) => [employee.id, employee]));
  submitted.employees = submitted.employees.map((employee) => {
    const old = oldEmployees.get(employee.id);
    if (old) { employee.salt = old.salt; employee.passwordHash = old.passwordHash; }
    else if (employee.salt || employee.passwordHash) throw error(403, "Employee credentials cannot be supplied through a workspace commit.", "FORBIDDEN");
    return employee;
  });
  const before = publicWorkspace(refreshDerived(clone(current)));
  const intent = asString(body.intent, 40) || "crud";
  if (intent === "products") {
    // Product managers may create/edit a product through the API as well as
    // the form. Keep the inventory audit trail complete if a client omitted
    // its optional opening/adjustment movement.
    const oldProducts = new Map((current.products || []).map((product) => [product.id, product]));
    const existingMovements = new Set((current.stockMovements || []).map((movement) => movement.id));
    for (const product of submitted.products || []) {
      const old = oldProducts.get(product.id);
      const delta = round2(asNumber(product.stock) - asNumber(old?.stock));
      if (Math.abs(delta) < 0.001) continue;
      const hasMovement = (submitted.stockMovements || []).some((movement) => !existingMovements.has(movement.id) && movement.productId === product.id);
      if (hasMovement) continue;
      submitted.stockMovements.push({
        id: id("sm"), date: now(), productId: product.id, productName: product.name,
        type: old ? "adjustment" : "opening", qty: delta, reason: old ? "Product edit adjustment" : "Opening stock",
        ref: product.sku || "", by: auth.user.name, createdAt: now(),
      });
    }
  }
  // Recalculate derived balances on the server, then authorize the final
  // diff as well. A workflow cannot hide an unrelated derived-record write.
  refreshDerived(submitted);
  const finalAfter = publicWorkspace(submitted);
  const changed = changedSections(before, finalAfter);
  assertIntent(auth.user, intent, changed, before, finalAfter);
  validateTransition(before, finalAfter, intent);
  if (!changed.length) return snapshot(store, client, auth.user);
  store.saveWorkspace(client.id, submitted);
  return snapshot(store, client, auth.user);
}

async function createSale(store, auth, body) {
  auth = reauthenticate(store, auth);
  const client = auth.client, user = auth.user;
  requireCap(user, "pos.use");
  const baseRevision = Number(body.baseRevision);
  if (!Number.isInteger(baseRevision) || baseRevision !== store.revision(client.id)) throw error(409, "The inventory changed in another session. Refresh and try again.", "REVISION_CONFLICT");
  const workspace = store.workspace(client.id);
  const settings = workspace.settings;
  const inputItems = asArray(body.items);
  if (!inputItems.length || inputItems.length > 1000) throw error(400, "Add at least one valid cart item.");
  if (inputItems.some((input) => !input || typeof input !== "object" || Array.isArray(input))) throw error(400, "Every cart item must be an object.");
  if (body.resumingSaleId != null && typeof body.resumingSaleId !== "string") throw error(400, "The held-sale identifier is invalid.");
  const resumingSaleId = asString(body.resumingSaleId, 200);
  const heldSale = resumingSaleId ? (workspace.sales || []).find((sale) => sale.id === resumingSaleId) : null;
  if (resumingSaleId && (!heldSale || heldSale.status !== "held")) throw error(409, "The held sale is no longer available. Refresh and try again.", "REVISION_CONFLICT");
  // A resumed cart keeps the prices and tax rates captured when it was held.
  // New items use the current server product record; neither source trusts
  // browser-supplied prices or costs.
  const heldLines = heldSale ? [...(heldSale.items || [])] : [];
  const lines = inputItems.map((input) => {
    const product = (workspace.products || []).find((item) => item.id === input.productId);
    if (!product || product.status === "archived" && !heldLines.some((line) => line.productId === product.id)) throw error(400, "A product in the cart is no longer available.");
    const heldIndex = heldLines.findIndex((line) => line.productId === input.productId && (input.variant == null || line.variant === input.variant));
    const heldLine = heldIndex >= 0 ? heldLines.splice(heldIndex, 1)[0] : null;
    if (!product || product.status === "archived" && !heldLine) throw error(400, "A product in the cart is no longer available.");
    const qty = asNumber(input.qty);
    if (qty <= 0 || qty > 1000000) throw error(400, "Cart quantities must be greater than zero.");
    const discountPct = Math.min(100, Math.max(0, asNumber(input.discountPct)));
    const discountFixed = Math.max(0, asNumber(input.discountFixed));
    const price = heldLine ? asNumber(heldLine.price) : asNumber(product.price);
    const gross = price * qty;
    const total = round2(Math.max(0, gross - (gross * discountPct) / 100 - discountFixed));
    return {
      productId: product.id, name: heldLine?.name || product.name, sku: heldLine?.sku || product.sku || "", barcode: heldLine?.barcode || product.barcode || "",
      unit: heldLine?.unit || product.unit || "", variant: input.variant || heldLine?.variant || null, qty, price, cost: heldLine ? asNumber(heldLine.cost) : asNumber(product.cost),
      discountPct, discountFixed, taxRate: heldLine?.taxRate != null ? asNumber(heldLine.taxRate) : (product.taxRate != null ? asNumber(product.taxRate) : asNumber(settings.tax.defaultRate)), total,
    };
  });
  const quantities = new Map();
  for (const line of lines) quantities.set(line.productId, (quantities.get(line.productId) || 0) + line.qty);
  for (const [productId, qty] of quantities) {
    const product = workspace.products.find((item) => item.id === productId);
    if (!settings.inventory.allowNegative && asNumber(product.stock) + 0.001 < qty) throw error(409, `Insufficient stock for ${product.name}.`);
  }
  const subtotal = round2(lines.reduce((sum, line) => sum + line.total, 0));
  let tax = 0;
  if (settings.tax.enabled) {
    const groups = new Map();
    for (const line of lines) groups.set(line.taxRate, (groups.get(line.taxRate) || 0) + line.total);
    for (const [rate, base] of groups) tax += settings.tax.inclusive ? base - base / (1 + rate / 100) : base * rate / 100;
  }
  tax = round2(tax);
  const total = round2(settings.tax.inclusive ? subtotal : subtotal + tax);
  if (body.hold === true) {
    // Holding is a server-priced operation too. The browser supplies only
    // product IDs, quantities, discounts and an optional held-sale ID.
    const heldCustomer = body.customerId ? (workspace.customers || []).find((item) => item.id === body.customerId) : null;
    if (body.customerId && !heldCustomer) throw error(400, "The selected customer no longer exists.");
    const timestamp = now(), ref = nextRef(workspace, "sales", "HOLD");
    const held = {
      id: id("sale"), ref, date: timestamp, customerId: heldCustomer?.id || null, customerName: heldCustomer?.name || "Walk-in",
      items: lines, subtotal, tax, total, taxInclusive: !!settings.tax.inclusive, taxEnabled: !!settings.tax.enabled,
      paid: 0, balance: total, returnedAmount: 0, refundedAmount: 0, creditApplied: 0,
      paymentMethod: "hold", payments: [], type: "hold", status: "held", cashier: user.name,
      note: asString(body.note, 500), createdAt: timestamp,
    };
    if (heldSale) {
      const heldIndex = workspace.sales.findIndex((sale) => sale.id === heldSale.id);
      if (heldIndex < 0) throw error(409, "The held sale changed before it could be updated.", "REVISION_CONFLICT");
      workspace.sales.splice(heldIndex, 1);
    }
    workspace.sales.push(held);
    refreshDerived(workspace);
    logActivity(workspace, user, "sale", `Sale ${ref} held — ${total}`);
    store.saveWorkspace(client.id, workspace);
    return { ...snapshot(store, client, user), sale: held };
  }
  const payments = asArray(body.payments).map((payment) => {
    if (!payment || typeof payment !== "object" || Array.isArray(payment)) throw error(400, "Every payment must be an object.");
    const method = asString(payment.method, 30).toLowerCase();
    const amount = round2(asNumber(payment.amount));
    if (!["cash", "card", "bank", "wallet"].includes(method) || amount <= 0) throw error(400, "Payment methods and amounts are invalid.");
    return { method, amount };
  });
  const paid = round2(payments.reduce((sum, payment) => sum + payment.amount, 0));
  if (paid > total + 0.001) throw error(400, "Payments cannot exceed the sale total.");
  const balance = round2(Math.max(0, total - paid));
  const customer = body.customerId ? (workspace.customers || []).find((item) => item.id === body.customerId) : null;
  if (body.customerId && !customer) throw error(400, "The selected customer no longer exists.");
  if (balance > 0.001) {
    if (!customer) throw error(400, "Walk-in sales must be paid in full.");
    const limit = asNumber(customer.creditLimit);
    const existing = customerBalance(workspace, customer.id);
    if (limit <= 0 || existing + balance > limit + 0.001) throw error(409, "This sale exceeds the customer's available credit limit.");
  }
  const timestamp = now();
  const ref = nextRef(workspace, "sales", "INV");
  const sale = {
    id: id("sale"), ref, date: timestamp, customerId: customer?.id || null, customerName: customer?.name || "Walk-in",
    items: lines, subtotal, tax, total, taxInclusive: !!settings.tax.inclusive, taxEnabled: !!settings.tax.enabled,
    paid, balance, returnedAmount: 0, refundedAmount: 0, creditApplied: 0,
    paymentMethod: balance > 0.001 ? (paid > 0.001 ? "split" : "credit") : (payments.length > 1 ? "split" : (payments[0]?.method || "cash")),
    payments, type: balance > 0.001 ? "credit" : "sale", status: "completed", cashier: user.name,
    note: asString(body.note, 500), createdAt: timestamp,
  };
  for (const [productId, qty] of quantities) {
    const product = workspace.products.find((item) => item.id === productId);
    product.stock = round2(asNumber(product.stock) - qty);
    workspace.stockMovements.push({
      id: id("sm"), date: timestamp, productId, productName: product.name, type: "sale", qty: -qty,
      reason: `Sale ${ref}`, ref, by: user.name, createdAt: timestamp,
    });
  }
  if (heldSale) {
    const heldIndex = workspace.sales.findIndex((sale) => sale.id === heldSale.id);
    if (heldIndex < 0) throw error(409, "The held sale changed before checkout.", "REVISION_CONFLICT");
    workspace.sales.splice(heldIndex, 1);
  }
  workspace.sales.push(sale);
  for (const payment of payments.filter((payment) => payment.method === "cash")) {
    workspace.cash.push({ id: id("cash"), type: "sale", amount: payment.amount, method: "cash", saleId: sale.id, saleRef: ref, ref, note: `Sale ${ref}`, date: timestamp, by: user.name, createdAt: timestamp });
  }
  refreshDerived(workspace);
  logActivity(workspace, user, "sale", `Sale ${ref} completed — ${total}`);
  if (balance > 0) notify(workspace, "customerDue", "Credit Sale Recorded", `${ref} has outstanding ${balance}`, "customers");
  store.saveWorkspace(client.id, workspace);
  return { ...snapshot(store, client, user), sale };
}

async function employeePayload(store, auth, body, existing = null) {
  const name = asString(body.name, 120).trim(), username = validateUsername(body.username);
  const phone = asString(body.phone, 80).trim(), role = validateRole(body.role || existing?.role || "manager");
  const status = body.status === "disabled" ? "disabled" : "active";
  const permissions = validatePermissions(role, body.permissions);
  if (!name) throw error(400, "Employee name is required.");
  assertUniqueUsername(store, username, existing ? { clientId: auth.client.id, employeeId: existing.id } : null);
  const result = {
    ...(existing || {}), id: existing?.id || id("emp"), name, username, phone, role, status, permissions,
    createdAt: existing?.createdAt || now(), lastActive: existing?.lastActive || now(),
  };
  const activatingImportedAccount = existing?.status === "disabled" && status !== "disabled" && !existing.passwordHash;
  if (activatingImportedAccount && !body.password) {
    throw error(400, "Set a password before enabling this imported employee account.");
  }
  if (!existing || body.password) {
    const password = validatePassword(body.password);
    result.salt = await makeSalt(); result.passwordHash = await hashPassword(password, result.salt);
  }
  return result;
}

function assertEmployeeIds(workspace) {
  const ids = new Set();
  for (const employee of workspace.employees || []) {
    if (!employee || typeof employee.id !== "string" || !employee.id || ids.has(employee.id)) {
      throw error(400, "Employee account IDs must be present and unique.");
    }
    ids.add(employee.id);
  }
}

async function importWorkspace(store, auth, body) {
  auth = reauthenticate(store, auth);
  if (!can(auth.user, "data.import") && !can(auth.user, "settings.manage")) throw error(403, "Your role does not allow data import.", "FORBIDDEN");
  if (!["merge", "replace"].includes(body.mode)) throw error(400, "Choose merge or replace import mode.");
  const legacyRequest = body.legacy === true || body.payload?.appVersion === "1.1.0-legacy";
  if (legacyRequest) {
    const account = auth.user.isOwner ? auth.client : (auth.client.workspace.employees || []).find((employee) => employee.id === auth.user.id);
    if (!account || !(await verifyPassword(body.password || "", account.salt, account.passwordHash))) throw error(403, "Password confirmation failed for legacy data migration.", "FORBIDDEN");
  }
  let incoming, incomingSettings;
  try {
    incoming = withoutCredentials(verifyBackup(body.payload));
    // Merge uses the original sanitized settings so omitted nested fields are
    // not replaced by normalization defaults. Replace uses normalized data.
    incomingSettings = withoutCredentials(body.payload.workspace.settings || {});
  } catch (cause) { if (cause.status) throw cause; throw error(400, cause.message || "Backup data is invalid."); }
  // Never mutate the live workspace while validating an import. The store
  // transaction also rolls back on failure, but a private draft makes the
  // operation safe even if this function is reused by another adapter.
  const current = clone(store.workspace(auth.client.id));
  const oldEmployees = new Map((current.employees || []).map((employee) => [employee.id, employee]));
  const restoreSecrets = (employee) => {
    const old = oldEmployees.get(employee.id);
    // Backup files are data, not credential stores. New imported staff must be
    // enabled and given a password by an authorized administrator.
    employee.salt = old ? old.salt : "";
    employee.passwordHash = old ? old.passwordHash : "";
    if (!old) employee.status = "disabled";
    if (old) {
      // A backup must never take over an existing server login's username,
      // role, permissions, or disabled state. Those changes belong in the
      // employee-management API, not in a data import.
      employee.username = old.username; employee.role = old.role;
      employee.status = old.status; employee.permissions = old.permissions;
    }
    return employee;
  };
  let workspace;
  if (body.mode === "replace") {
    incoming.employees = incoming.employees.map(restoreSecrets);
    if (!auth.user.isOwner && !incoming.employees.some((employee) => employee.id === auth.user.id && employee.status !== "disabled")) {
      throw error(400, "Replace import would remove or disable the signed-in staff account.");
    }
    workspace = incoming;
  } else {
    workspace = current;
    for (const key of COLLECTIONS) {
      const existing = new Set((workspace[key] || []).map((record) => record.id));
      for (const record of incoming[key] || []) {
        if (existing.has(record.id)) continue;
        if (key === "employees") restoreSecrets(record);
        workspace[key].push(record);
        existing.add(record.id);
      }
    }
    workspace.settings = mergeObjects(workspace.settings, incomingSettings);
  }
  assertEmployeeIds(workspace);
  refreshDerived(workspace);
  logActivity(workspace, auth.user, "system", `Data import completed (mode: ${body.mode}).`);
  store.saveWorkspace(auth.client.id, workspace);
  const activeEmployees = new Map((workspace.employees || []).filter((employee) => employee.status !== "disabled").map((employee) => [employee.id, employee]));
  store.removeSessions((session) => session.clientId === auth.client.id && session.userId !== auth.client.id && !activeEmployees.has(session.userId));
  return refreshedSnapshot(store, auth);
}

async function clearWorkspace(store, auth, body) {
  auth = reauthenticate(store, auth);
  requireCap(auth.user, "settings.manage");
  const client = auth.client;
  const isOwner = auth.user.isOwner;
  const account = isOwner ? client : (client.workspace.employees || []).find((employee) => employee.id === auth.user.id);
  if (!account || !(await verifyPassword(body.password, account.salt, account.passwordHash))) throw error(403, "Password confirmation failed.");
  const current = store.workspace(client.id);
  const settings = current.settings, employees = current.employees;
  const fresh = defaultWorkspace(); fresh.settings = clone(settings); fresh.employees = employees;
  delete fresh.settings.demoData;
  logActivity(fresh, auth.user, "system", "All business data was cleared by an administrator.");
  store.saveWorkspace(client.id, fresh);
  return refreshedSnapshot(store, auth);
}

export function createApiHandler(store, options = {}) {
  return async function apiHandler(req, res, pathname) {
    try {
      if (pathname === "/api/health" && req.method === "GET") {
        return send(res, 200, { ok: true, appVersion: APP_VERSION, serverTime: now() });
      }
      if (pathname === "/api/status" && req.method === "GET") {
        return send(res, 200, { ok: true, hasAccounts: store.data.clients.length > 0, setupRequired: store.data.clients.length === 0, appVersion: APP_VERSION });
      }
      if (pathname === "/api/auth/setup" && req.method === "POST") {
        requireMutation(req);
        const body = await readJson(req);
        const ownerName = asString(body.ownerName, 120).trim(), username = validateUsername(body.username);
        if (!ownerName) throw error(400, "Owner name is required.");
        const password = validatePassword(body.password);
        const client = {
          id: id("cli"), businessName: asString(body.businessName, 160).trim() || "My Grocery Store",
          email: username.toLowerCase(), ownerName, logo: null, setupComplete: true, createdAt: now(),
          salt: await makeSalt(), passwordHash: "",
        };
        client.passwordHash = await hashPassword(password, client.salt);
        const workspace = defaultWorkspace(); workspace.settings.business.name = client.businessName;
        client.workspace = workspace;
        await store.transaction(() => {
          // The check belongs inside the serialized transaction: two first-run
          // requests must not both be able to create an owner.
          if (store.data.clients.length && !options.allowSetup) throw error(409, "Store setup has already been completed.");
          assertUniqueUsername(store, username);
          store.addClient(client);
        });
        return send(res, 201, { ok: true, client: publicClient(client) });
      }
      if (pathname === "/api/auth/login" && req.method === "POST") {
        requireMutation(req);
        const body = await readJson(req);
        let account, user, token;
        await store.transaction(async () => {
          // Resolve the account and its current disabled/role state in the same
          // serialized write as session creation.
          account = findAccount(store, body.identifier);
          const valid = account && await verifyPassword(body.password || "", account.employee?.salt || account.client.salt, account.employee?.passwordHash || account.client.passwordHash);
          if (!valid) throw error(401, "Invalid credentials.", "INVALID_CREDENTIALS");
          user = userFor(account.client, account.employee);
          token = createSession(store, account.client, user);
          logActivity(store.workspace(account.client.id), user, "auth", `${user.name} signed in.`);
          store.saveWorkspace(account.client.id, store.workspace(account.client.id));
        });
        return send(res, 200, { ...snapshot(store, account.client, user) }, { "Set-Cookie": sessionCookie(req, options, token) });
      }
      if (pathname === "/api/auth/session" && req.method === "GET") {
        const auth = requireAuth(store, req);
        return send(res, 200, snapshot(store, auth.client, auth.user));
      }
      if (pathname === "/api/auth/logout" && req.method === "POST") {
        requireMutation(req);
        const auth = currentSession(store, req);
        if (auth) {
          await store.transaction((data) => {
            logActivity(store.workspace(auth.client.id), auth.user, "auth", `${auth.user.name} signed out.`);
            store.saveWorkspace(auth.client.id, store.workspace(auth.client.id));
            store.removeSessions((session) => session.tokenHash === auth.tokenHash);
          });
        }
        return send(res, 200, { ok: true }, { "Set-Cookie": clearSessionCookie(req, options) });
      }
      if (pathname === "/api/auth/verify-password" && req.method === "POST") {
        requireMutation(req);
        const auth = requireAuth(store, req), body = await readJson(req);
        const account = auth.user.isOwner ? auth.client : (auth.client.workspace.employees || []).find((employee) => employee.id === auth.user.id);
        if (!account || !(await verifyPassword(body.password || "", account.salt, account.passwordHash))) throw error(403, "Password confirmation failed.");
        return send(res, 200, { ok: true });
      }
      if (pathname === "/api/auth/password" && req.method === "POST") {
        requireMutation(req);
        let auth = requireAuth(store, req);
        const body = await readJson(req);
        const next = validatePassword(body.newPassword);
        let token;
        await store.transaction(async () => {
          auth = reauthenticate(store, auth);
          const account = auth.user.isOwner ? auth.client : (auth.client.workspace.employees || []).find((employee) => employee.id === auth.user.id);
          if (!account || !(await verifyPassword(body.currentPassword || "", account.salt, account.passwordHash))) throw error(403, "Current password is incorrect.");
          account.salt = await makeSalt(); account.passwordHash = await hashPassword(next, account.salt);
          revokeUserSessions(store, auth.client.id, auth.user.id);
          token = createSession(store, auth.client, auth.user);
          logActivity(store.workspace(auth.client.id), auth.user, "auth", `${auth.user.name} changed their password.`);
          store.saveWorkspace(auth.client.id, store.workspace(auth.client.id));
        });
        return send(res, 200, snapshot(store, auth.client, auth.user), { "Set-Cookie": sessionCookie(req, options, token) });
      }
      if (pathname === "/api/profile" && req.method === "POST") {
        requireMutation(req);
        let auth = requireAuth(store, req);
        const body = await readJson(req);
        if (body.business !== undefined && (!body.business || typeof body.business !== "object" || Array.isArray(body.business))) {
          throw error(400, "Business profile must be an object.");
        }
        await store.transaction(() => {
          auth = reauthenticate(store, auth);
          if (body.business !== undefined) requireCap(auth.user, "settings.manage");
          if (!auth.user.isOwner && (body.businessName !== undefined || body.logo !== undefined || body.ownerName !== undefined)) {
            throw error(403, "Only the store owner can change owner identity fields.", "FORBIDDEN");
          }
          if ((body.businessName !== undefined || body.logo !== undefined) && !can(auth.user, "settings.manage")) throw error(403, "Your role does not allow this profile change.", "FORBIDDEN");
          const client = auth.client;
          const workspace = clone(store.workspace(client.id));
          const business = { ...(workspace.settings.business || {}) };
          if (body.business !== undefined) {
            for (const key of ["name", "phone", "address", "email", "taxId", "description", "website", "notes"]) {
              if (body.business[key] !== undefined) business[key] = asString(body.business[key], key === "description" || key === "notes" ? 4000 : 500).trim();
            }
            if (body.business.logo !== undefined) business.logo = typeof body.business.logo === "string" && body.business.logo.length <= 2 * 1024 * 1024 ? body.business.logo : null;
          }
          if (auth.user.isOwner) {
            if (body.ownerName != null) client.ownerName = asString(body.ownerName, 120).trim() || client.ownerName;
            if (body.businessName != null) client.businessName = asString(body.businessName, 160).trim() || client.businessName;
            if (body.logo !== undefined) client.logo = typeof body.logo === "string" && body.logo.length <= 2 * 1024 * 1024 ? body.logo : null;
            if (body.businessName != null || body.logo !== undefined || body.business !== undefined) {
              if (body.businessName != null) business.name = client.businessName;
              if (body.logo !== undefined) business.logo = client.logo;
            }
          } else {
            const employee = (workspace.employees || []).find((item) => item.id === auth.user.id);
            if (!employee) throw error(404, "Employee account not found.");
            if (body.name != null) employee.name = asString(body.name, 120).trim() || employee.name;
            if (body.phone != null) employee.phone = asString(body.phone, 80).trim();
          }
          workspace.settings.business = business;
          logActivity(workspace, auth.user, "profile", `${auth.user.name} updated their profile.`);
          store.saveWorkspace(client.id, workspace);
        });
        return send(res, 200, refreshedSnapshot(store, auth));
      }
      if (pathname === "/api/workspace" && req.method === "GET") {
        const auth = requireAuth(store, req);
        return send(res, 200, snapshot(store, auth.client, auth.user));
      }
      if (pathname === "/api/workspace/commit" && req.method === "POST") {
        requireMutation(req);
        const auth = requireAuth(store, req), body = await readJson(req);
        const result = await store.transaction((data) => commitWorkspace(store, auth, body));
        return send(res, 200, result);
      }
      if (pathname === "/api/workspace/export" && req.method === "GET") {
        const auth = requireAuth(store, req);
        if (!can(auth.user, "data.export") && !can(auth.user, "settings.manage")) throw error(403, "Your role does not allow data export.", "FORBIDDEN");
        return send(res, 200, exportPayload(auth.client, store.workspace(auth.client.id)));
      }
      if (pathname === "/api/workspace/import" && req.method === "POST") {
        requireMutation(req);
        const auth = requireAuth(store, req), body = await readJson(req);
        const result = await store.transaction((data) => importWorkspace(store, auth, body));
        return send(res, 200, result);
      }
      if (pathname === "/api/workspace/clear" && req.method === "POST") {
        requireMutation(req);
        const auth = requireAuth(store, req), body = await readJson(req);
        const result = await store.transaction((data) => clearWorkspace(store, auth, body));
        return send(res, 200, result);
      }
      if (pathname === "/api/notifications/read" && req.method === "POST") {
        requireMutation(req);
        let auth = requireAuth(store, req), body = await readJson(req);
        const ids = new Set(asArray(body.ids).map(String));
        await store.transaction(() => {
          auth = reauthenticate(store, auth);
          requireCap(auth.user, "settings.manage");
          const workspace = store.workspace(auth.client.id);
          for (const notification of workspace.notifications || []) {
            if (body.all || ids.has(notification.id)) notification.read = true;
          }
          store.saveWorkspace(auth.client.id, workspace);
        });
        return send(res, 200, snapshot(store, auth.client, auth.user));
      }
      if (pathname === "/api/employees" && req.method === "POST") {
        requireMutation(req);
        let auth = requireAuth(store, req);
        const body = await readJson(req);
        await store.transaction(async () => {
          auth = reauthenticate(store, auth);
          requireCap(auth.user, "employees.manage");
          const employee = await employeePayload(store, auth, body);
          store.workspace(auth.client.id).employees.push(employee);
          logActivity(store.workspace(auth.client.id), auth.user, "employees", `Added employee ${employee.name}.`);
          store.saveWorkspace(auth.client.id, store.workspace(auth.client.id));
        });
        return send(res, 201, refreshedSnapshot(store, auth));
      }
      const employeeMatch = pathname.match(/^\/api\/employees\/([^/]+)$/);
      if (employeeMatch && (req.method === "PUT" || req.method === "DELETE")) {
        requireMutation(req);
        let auth = requireAuth(store, req);
        let employeeId;
        try { employeeId = decodeURIComponent(employeeMatch[1]); }
        catch { throw error(400, "Invalid employee identifier."); }
        const body = req.method === "PUT" ? await readJson(req) : {};
        await store.transaction(async () => {
          auth = reauthenticate(store, auth);
          requireCap(auth.user, "employees.manage");
          const employee = (auth.client.workspace.employees || []).find((item) => item.id === employeeId);
          if (!employee) throw error(404, "Employee account not found.");
          if (req.method === "DELETE") {
            if (!auth.user.isOwner) throw error(403, "Only the store owner can remove employee accounts.", "FORBIDDEN");
            if (employee.id === auth.user.id) throw error(400, "You cannot remove the account you are currently using.");
            auth.client.workspace.employees = auth.client.workspace.employees.filter((item) => item.id !== employeeId);
            revokeUserSessions(store, auth.client.id, employeeId);
            logActivity(store.workspace(auth.client.id), auth.user, "employees", `Removed employee ${employee.name}.`);
            store.saveWorkspace(auth.client.id, store.workspace(auth.client.id));
            return;
          }
          const updated = await employeePayload(store, auth, { ...employee, ...body }, employee);
          const index = auth.client.workspace.employees.findIndex((item) => item.id === employeeId);
          if (index < 0) throw error(404, "Employee account not found.");
          auth.client.workspace.employees[index] = updated;
          if (employee.status !== "disabled" && updated.status === "disabled") revokeUserSessions(store, auth.client.id, employee.id);
          logActivity(store.workspace(auth.client.id), auth.user, "employees", `Updated employee ${updated.name}.`);
          store.saveWorkspace(auth.client.id, store.workspace(auth.client.id));
        });
        return send(res, 200, refreshedSnapshot(store, auth));
      }
      if (pathname === "/api/pos/sales" && req.method === "POST") {
        requireMutation(req);
        const auth = requireAuth(store, req), body = await readJson(req);
        const result = await store.transaction((data) => createSale(store, auth, body));
        return send(res, 201, result);
      }
      return send(res, 404, { ok: false, error: "API endpoint not found." });
    } catch (cause) {
      const status = Number(cause.status) || 500;
      if (status >= 500) console.error("GroceryPOS API error", cause);
      return send(res, status, { ok: false, error: status >= 500 ? "The server could not complete the request." : cause.message, code: cause.code || "REQUEST_ERROR" });
    }
  };
}
