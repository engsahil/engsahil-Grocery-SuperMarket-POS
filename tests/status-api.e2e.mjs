/* ============================================================
   tests/status-api.e2e.mjs — serverless status API / storage suite
   ------------------------------------------------------------
   Runs the real api/ handlers against a mock Upstash Redis REST
   endpoint (the protocol used by Vercel KV) and verifies:

     • uncacheable public status responses
     • admin authentication, timing-safe token checks and rate limiting
     • cross-origin rejection and method/body validation
     • persistence across separate serverless executions (process restarts)
     • KV_REST_API_* and UPSTASH_REDIS_REST_* environment variables
     • 503 (never "active") when the status store is unreachable
     • fail-closed behaviour when no status store is configured

   Run: node tests/status-api.e2e.mjs
   ============================================================ */
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const API_PORT = Number(process.env.TEST_API_PORT || 4177);
const REDIS_PORT = Number(process.env.TEST_REDIS_PORT || 4399);
const BASE = "http://127.0.0.1:" + API_PORT;
const ADMIN_TOKEN = "api-token-" + Date.now().toString(36);
const results = [];

async function step(name, fn) {
  try {
    const detail = await fn();
    results.push({ name, ok: true });
    console.log(`PASS  ${name}${detail ? "  (" + detail + ")" : ""}`);
  } catch (error) {
    results.push({ name, ok: false, error: error.message });
    console.log(`FAIL  ${name}\n      ${error.message}`);
  }
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

/* ---------- mock Upstash Redis REST endpoint ---------- */
const store = new Map();
let redisOnline = true;
let redisCalls = 0;
let redisAuthHeader = "";
const redisServer = createServer(async (req, res) => {
  if (!redisOnline) {
    req.destroy();
    return;
  }
  redisCalls += 1;
  redisAuthHeader = String(req.headers.authorization || "");
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  let command;
  try {
    command = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch (error) {
    res.writeHead(400, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "bad command" }));
    return;
  }
  if (redisAuthHeader !== "Bearer mock-redis-token") {
    res.writeHead(401, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "unauthorized" }));
    return;
  }
  const [verb, key, value] = command;
  let result = null;
  if (String(verb).toUpperCase() === "GET") result = store.has(key) ? store.get(key) : null;
  else if (String(verb).toUpperCase() === "SET") {
    store.set(key, value);
    result = "OK";
  } else if (String(verb).toUpperCase() === "DEL") result = store.delete(key) ? 1 : 0;
  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ result }));
});

/* ---------- app server (real api/ handlers) ---------- */
let appServer = null;
function startAppServer(env) {
  appServer = spawn(process.execPath, [join(ROOT, "scripts", "dev-server.mjs")], {
    cwd: ROOT,
    env: Object.assign({}, process.env, { PORT: String(API_PORT), DEV_LOG: "0", GP_STATUS_FILE: "" }, env),
    stdio: ["ignore", "pipe", "pipe"],
  });
  appServer.stdout.on("data", (chunk) => process.stdout.write("[api] " + chunk));
  appServer.stderr.on("data", (chunk) => process.stderr.write("[api] " + chunk));
  appServer.on("exit", (code) => console.log("[api] exited with " + code));
}
async function stopAppServer() {
  if (!appServer) return;
  const proc = appServer;
  appServer = null;
  proc.kill("SIGTERM");
  await new Promise((done) => proc.once("exit", done));
  await sleep(150);
}
async function waitForApp(timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(BASE + "/api/status", { cache: "no-store" });
      if (response.status === 200 || response.status === 503) return response;
    } catch (error) {
      if (process.env.DEBUG_WAIT) console.log("wait:", error.message, error.cause && error.cause.message);
    }
    await sleep(150);
  }
  throw new Error("app server did not become ready");
}

const auth = { Authorization: "Bearer " + ADMIN_TOKEN };
async function getStatus() {
  const response = await fetch(BASE + "/api/status", { cache: "no-store" });
  const payload = await response.json();
  return { response, payload };
}
async function control(body, headers) {
  const response = await fetch(BASE + "/api/admin/status", {
    method: "POST",
    headers: Object.assign({ "Content-Type": "application/json" }, auth, headers || {}),
    body: typeof body === "string" ? body : JSON.stringify(body),
    cache: "no-store",
  });
  const payload = await response.json().catch(() => null);
  return { response, payload };
}

async function main() {
  await new Promise((done) => redisServer.listen(REDIS_PORT, "127.0.0.1", done));
  startAppServer({
    KV_REST_API_URL: "http://127.0.0.1:" + REDIS_PORT,
    KV_REST_API_TOKEN: "mock-redis-token",
    REMOTE_STATUS_ADMIN_TOKEN: ADMIN_TOKEN,
  });
  await waitForApp();

  await step("Public status is ACTIVE by default and read from Redis", async () => {
    const { response, payload } = await getStatus();
    assert(response.status === 200, "expected 200, got " + response.status);
    assert(payload.ok === true, "ok flag missing");
    assert(payload.status.state === "active", "default state should be active");
    assert(payload.status.initialized === false, "store should report it was never written");
    assert(redisAuthHeader === "Bearer mock-redis-token", "the Redis REST token must be sent server-side");
    return "revision " + payload.status.revision;
  });

  await step("Public status responses forbid every cache layer", async () => {
    const { response } = await getStatus();
    assert(/no-store/.test(response.headers.get("cache-control") || ""), "missing no-store Cache-Control");
    assert(response.headers.get("cdn-cache-control") === "no-store", "missing CDN-Cache-Control");
    assert(response.headers.get("vercel-cdn-cache-control") === "no-store", "missing Vercel-CDN-Cache-Control");
    return "no-store everywhere";
  });

  await step("Unknown API routes return JSON 404 (clients see 'not supported', not 'active')", async () => {
    const response = await fetch(BASE + "/api/does-not-exist", { cache: "no-store" });
    assert(response.status === 404, "expected 404, got " + response.status);
    const payload = await response.json();
    assert(payload.ok === false, "unknown route must not look like a status response");
    return "404 json";
  });

  await step("Admin endpoint rejects missing and wrong tokens with 401", async () => {
    const missing = await fetch(BASE + "/api/admin/status");
    assert(missing.status === 401, "missing token should be 401, got " + missing.status);
    const wrong = await control({ state: "paused" }, { Authorization: "Bearer nope" });
    assert(wrong.response.status === 401, "wrong token should be 401, got " + wrong.response.status);
    const state = (await getStatus()).payload.status.state;
    assert(state === "active", "failed auth must not change the status");
    return "401 without touching the status";
  });

  await step("Cross-origin remote control requests are rejected", async () => {
    const result = await control({ state: "paused" }, { Origin: "https://evil.example.com" });
    assert(result.response.status === 403, "expected 403, got " + result.response.status);
    const sameOrigin = await control({ state: "paused" }, { Origin: BASE });
    assert(sameOrigin.response.status === 200, "same-origin request should succeed, got " + sameOrigin.response.status);
    await control({ state: "active" });
    return "403 for foreign origin, 200 for same origin";
  });

  await step("Method and payload validation", async () => {
    const put = await fetch(BASE + "/api/admin/status", { method: "PUT", headers: auth });
    assert(put.status === 405, "PUT should be 405, got " + put.status);
    const invalid = await control({ state: "sleeping" });
    assert(invalid.response.status === 400, "invalid state should be 400, got " + invalid.response.status);
    const broken = await control("{not json");
    assert(broken.response.status === 400, "invalid JSON should be 400, got " + broken.response.status);
    return "405 / 400 handled";
  });

  await step("Pausing writes the authoritative status to Redis", async () => {
    const result = await control({ state: "paused", message: "Closing for maintenance" });
    assert(result.response.status === 200, "pause failed: " + result.response.status);
    assert(result.payload.status.state === "paused", "response should report paused");
    assert(result.payload.previousState === "active", "previous state should be reported");
    assert(store.size === 1, "exactly one status record should exist");
    const stored = JSON.parse(store.values().next().value);
    assert(stored.state === "paused", "Redis record should be paused");
    const publicStatus = (await getStatus()).payload.status;
    assert(publicStatus.state === "paused", "public endpoint should report paused");
    assert(publicStatus.message === "Closing for maintenance", "message should round-trip");
    return "revision " + result.payload.status.revision;
  });

  await step("A brand-new serverless execution sees the same paused status", async () => {
    await stopAppServer();
    // Restart using the Upstash variable names to prove both aliases work.
    startAppServer({
      UPSTASH_REDIS_REST_URL: "http://127.0.0.1:" + REDIS_PORT,
      UPSTASH_REDIS_REST_TOKEN: "mock-redis-token",
      REMOTE_STATUS_ADMIN_TOKEN: ADMIN_TOKEN,
    });
    await waitForApp();
    const payload = (await getStatus()).payload;
    assert(payload.status.state === "paused", "status must survive a function restart");
    assert(payload.status.message === "Closing for maintenance", "message must survive too");
    return "persisted across executions";
  });

  await step("Status store outage returns 503 and never a default ACTIVE", async () => {
    redisOnline = false;
    const { response, payload } = await getStatus();
    assert(response.status === 503, "expected 503, got " + response.status);
    assert(payload.ok === false, "outage must not return ok:true");
    assert(!payload.status, "outage must not include a status object");
    const write = await control({ state: "active" });
    assert(write.response.status === 503, "remote control should also fail with 503, got " + write.response.status);
    redisOnline = true;
    const recovered = (await getStatus()).payload.status;
    assert(recovered.state === "paused", "the stored paused status must be unchanged by the outage");
    return "fail-closed during outage";
  });

  await step("Resuming restores ACTIVE for all clients", async () => {
    const result = await control({ state: "active" });
    assert(result.response.status === 200, "resume failed");
    assert(result.payload.status.state === "active", "response should report active");
    const publicStatus = (await getStatus()).payload.status;
    assert(publicStatus.state === "active", "public endpoint should report active");
    assert(publicStatus.revision > 0, "revision should be set");
    return "revision " + publicStatus.revision;
  });

  await step("Brute-force protection throttles repeated bad tokens", async () => {
    let limited = false;
    for (let attempt = 0; attempt < 12; attempt += 1) {
      const result = await control({ state: "paused" }, { Authorization: "Bearer wrong-" + attempt });
      if (result.response.status === 429) { limited = true; break; }
    }
    assert(limited, "repeated failures should eventually return 429");
    const state = (await getStatus()).payload.status.state;
    assert(state === "active", "throttled attempts must not change the status");
    return "429 after repeated failures";
  });

  await step("No status store configured fails closed", async () => {
    const output = spawnSync(process.execPath, ["-e", `
      import(${JSON.stringify(join(ROOT, "api/_lib/status-store.js"))})
        .then(async (store) => {
          try { await store.readStatus(); console.log("NO_ERROR"); }
          catch (error) { console.log(error.code); }
        });
    `], {
      cwd: ROOT,
      env: { PATH: process.env.PATH, NODE_ENV: "test" },
      encoding: "utf8",
    });
    const code = output.stdout.trim().split("\n").pop();
    assert(code === "status_store_unavailable", "expected status_store_unavailable, got " + JSON.stringify(output.stdout + output.stderr));
    return "throws status_store_unavailable";
  });
}

try {
  await main();
} catch (error) {
  console.error("SUITE ERROR:", error);
  results.push({ name: "suite", ok: false, error: error.message });
} finally {
  await stopAppServer();
  await new Promise((done) => redisServer.close(done));
}

const passed = results.filter((result) => result.ok).length;
console.log(`\n${passed}/${results.length} checks passed`);
if (passed !== results.length) {
  for (const result of results.filter((item) => !item.ok)) console.log(" - " + result.name + ": " + result.error);
  process.exit(1);
}
