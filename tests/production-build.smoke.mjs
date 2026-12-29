/* ============================================================
   tests/production-build.smoke.mjs
   ------------------------------------------------------------
   Builds dist/, serves that exact production output (with the
   real api/ handlers) and verifies in a browser that:
     • the built app loads with no failed asset requests
     • setup → login → dashboard works from dist
     • remote pause shows the paused screen without a reload
     • remote resume restores the app without a reload
     • /admin.html from dist loads and shows the control panel

   Run: CHROME_EXECUTABLE=/path/to/chrome node tests/production-build.smoke.mjs
   ============================================================ */
import { execFileSync } from "node:child_process";
import { spawn } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const PORT = Number(process.env.TEST_BUILD_PORT || 4178);
const BASE = "http://127.0.0.1:" + PORT;
const TOKEN = "build-token-" + Date.now().toString(36);
const STATUS_FILE = join(ROOT, ".dev", "build-status-" + process.pid + ".json");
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

async function waitForServer(timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(BASE + "/api/status", { cache: "no-store" });
      if (response.ok) return;
    } catch (error) {
      /* starting */
    }
    await sleep(150);
  }
  throw new Error("production server did not become ready");
}

async function control(state, message) {
  const response = await fetch(BASE + "/api/admin/status", {
    method: "POST",
    headers: { Authorization: "Bearer " + TOKEN, "Content-Type": "application/json" },
    body: JSON.stringify({ state, message: message || "" }),
    cache: "no-store",
  });
  if (!response.ok) throw new Error("remote control failed with " + response.status);
}

let server;
let browser;

try {
  console.log(execFileSync("npm", ["run", "build"], { cwd: ROOT, encoding: "utf8" }).trim());
  assert(existsSync(join(ROOT, "dist", "admin.html")), "dist/admin.html is missing");
  assert(existsSync(join(ROOT, "dist", "js", "remote-status.js")), "dist/js/remote-status.js is missing");

  server = spawn(process.execPath, [join(ROOT, "scripts", "dev-server.mjs")], {
    cwd: ROOT,
    env: Object.assign({}, process.env, {
      PORT: String(PORT),
      STATIC_ROOT: "dist",
      GP_STATUS_FILE: STATUS_FILE,
      REMOTE_STATUS_ADMIN_TOKEN: TOKEN,
      DEV_LOG: "0",
    }),
    stdio: "ignore",
  });
  await waitForServer();

  browser = await puppeteer.launch({
    executablePath: process.env.CHROME_EXECUTABLE || puppeteer.executablePath(),
    headless: true,
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage", "--disable-gpu"],
  });
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  await page.setViewport({ width: 1440, height: 900 });
  const errors = [];
  const failedRequests = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("response", (response) => {
    if (response.status() >= 400) failedRequests.push(response.status() + " " + response.url());
  });

  await step("Production build loads and serves every asset from dist", async () => {
    await page.goto(BASE + "/", { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => !!window.RemoteStatus && !document.getElementById("gpStatusGate"), { timeout: 15000 });
    const version = await page.evaluate(() => RemoteStatus.version);
    return "remote-status v" + version;
  });

  await step("Setup, login and dashboard work in the production build", async () => {
    await page.goto(BASE + "/#/setup", { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => !document.getElementById("gpStatusGate"));
    await page.waitForSelector("#next");
    await page.click("#next");
    await page.waitForSelector("#o_user");
    await page.type("#o_name", "Build Owner");
    await page.type("#o_user", "build.owner");
    await page.type("#o_pw", "secret123");
    await page.click("#next");
    await page.waitForSelector("#loginId", { timeout: 30000 });
    await page.type("#loginId", "build.owner");
    await page.type("#loginPw", "secret123");
    await page.click("#loginBtn");
    await page.waitForFunction(() => !!document.querySelector(".nav-item[data-route='pos']"), { timeout: 30000 });
    await page.evaluate(() => { window.__buildMarker = (window.__buildMarker || 0) + 1; });
    return "dashboard rendered";
  });

  await step("Remote pause and resume work against the production build", async () => {
    await control("paused", "Production build pause");
    await page.waitForFunction(() => document.getElementById("gpStatusGate")?.dataset.mode === "paused", { timeout: 8000 });
    const marker = await page.evaluate(() => window.__buildMarker);
    assert(marker === 1, "the pause must not reload the page");
    await control("active");
    await page.waitForFunction(() => !document.getElementById("gpStatusGate"), { timeout: 9000 });
    const markerAfter = await page.evaluate(() => window.__buildMarker);
    assert(markerAfter === 1, "the resume must not reload the page");
    return "no reload on pause or resume";
  });

  await step("Remote control panel is included in the production build", async () => {
    const panel = await context.newPage();
    await panel.goto(BASE + "/admin.html", { waitUntil: "domcontentloaded" });
    await panel.waitForSelector("#adminToken");
    await panel.type("#adminToken", TOKEN);
    await panel.click("#connectBtn");
    await panel.waitForFunction(() => document.getElementById("statusPill").textContent.includes("ACTIVE"), { timeout: 8000 });
    await panel.close();
    return "panel connected";
  });

  await step("No browser errors or failed requests", async () => {
    assert(errors.length === 0, "browser errors: " + [...new Set(errors)].join(" | "));
    assert(failedRequests.length === 0, "failed requests: " + failedRequests.join(" | "));
    return "clean";
  });
} catch (error) {
  console.error("SUITE ERROR:", error);
  results.push({ name: "suite", ok: false, error: error.message });
} finally {
  if (browser) await browser.close().catch(() => {});
  if (server) server.kill("SIGTERM");
  rmSync(STATUS_FILE, { force: true });
}

const passed = results.filter((item) => item.ok).length;
console.log(`\n${passed}/${results.length} checks passed`);
if (passed !== results.length) {
  for (const item of results.filter((entry) => !entry.ok)) console.log(" - " + item.name + ": " + item.error);
  process.exit(1);
}
