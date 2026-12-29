/* ============================================================
   tests/remote-status.e2e.mjs — real-browser Pause/Resume suite
   ------------------------------------------------------------
   Boots scripts/dev-server.mjs (which runs the real api/ handlers
   with a local status file), drives two isolated Chrome profiles
   and verifies remote pause/resume end-to-end.

   Requirements (not app dependencies):
     npm install --no-save puppeteer-core
     a Chrome/Chromium binary in CHROME_EXECUTABLE, or Puppeteer's
     bundled browser

   Run:
     CHROME_EXECUTABLE=/path/to/chrome npm run test:remote

   Every check asserts browser behaviour, not just the API.
   ============================================================ */
import { spawn } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const PORT = Number(process.env.TEST_PORT || 4181);
const BASE = "http://127.0.0.1:" + PORT;
const ADMIN_TOKEN = "e2e-token-" + Date.now().toString(36);
const STATUS_FILE = join(ROOT, ".dev", "e2e-status-" + process.pid + ".json");
const OWNER = { name: "QA Owner", user: "qa.owner", pass: "secret123" };
const results = [];
let browser;
let server;

/* ---------- tiny test harness ---------- */
async function step(name, fn) {
  const started = Date.now();
  try {
    const detail = await fn();
    results.push({ name, ok: true, ms: Date.now() - started });
    console.log(`PASS  ${name}${detail ? "  (" + detail + ")" : ""}`);
  } catch (error) {
    results.push({ name, ok: false, ms: Date.now() - started, error: error.message });
    console.log(`FAIL  ${name}\n      ${error.message}`);
  }
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

/* ---------- server helpers ---------- */
async function waitForServer(timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(BASE + "/api/status", { cache: "no-store" });
      if (response.ok) return;
    } catch (error) {
      /* not ready yet */
    }
    await sleep(200);
  }
  throw new Error("dev server did not become ready");
}

async function setRemoteStatus(state, message) {
  const response = await fetch(BASE + "/api/admin/status", {
    method: "POST",
    headers: { Authorization: "Bearer " + ADMIN_TOKEN, "Content-Type": "application/json" },
    body: JSON.stringify({ state, message: message || "" }),
    cache: "no-store",
  });
  const payload = await response.json();
  if (!response.ok || !payload.ok) throw new Error("remote control failed: " + JSON.stringify(payload));
  return payload.status;
}

/* ---------- page helpers ---------- */
async function phaseOf(page) {
  return page.evaluate(() => (window.RemoteStatus ? window.RemoteStatus.getState().phase : "module-missing"));
}

async function waitForPhase(page, expected, timeoutMs = 9000) {
  const deadline = Date.now() + timeoutMs;
  let last = null;
  while (Date.now() < deadline) {
    last = await phaseOf(page);
    if (last === expected) return;
    await sleep(120);
  }
  throw new Error(`expected phase "${expected}" but stayed "${last}"`);
}

async function gateMode(page) {
  return page.evaluate(() => {
    const gate = document.getElementById("gpStatusGate");
    return gate ? { visible: true, mode: gate.dataset.mode, title: gate.querySelector("h2").textContent } : { visible: false };
  });
}

async function waitForGate(page, mode, timeoutMs = 9000) {
  const deadline = Date.now() + timeoutMs;
  let last = null;
  while (Date.now() < deadline) {
    last = await gateMode(page);
    if (last.visible && last.mode === mode) return last;
    await sleep(120);
  }
  throw new Error(`expected gate mode "${mode}" but saw ${JSON.stringify(last)}`);
}

async function waitForNoGate(page, timeoutMs = 9000) {
  await page.waitForFunction(() => !document.getElementById("gpStatusGate"), { timeout: timeoutMs });
}

async function setupWorkspace(page) {
  await page.goto(BASE + "/#/setup", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => !document.getElementById("gpStatusGate"), { timeout: 15000 });
  await page.waitForSelector("#next", { timeout: 10000 });
  await page.click("#next");
  await page.waitForSelector("#o_user", { timeout: 10000 });
  await page.type("#o_name", OWNER.name);
  await page.type("#o_user", OWNER.user);
  await page.type("#o_pw", OWNER.pass);
  await page.click("#next");
  await page.waitForSelector("#loginId", { timeout: 30000 });
  await page.type("#loginId", OWNER.user);
  await page.type("#loginPw", OWNER.pass);
  await page.click("#loginBtn");
  await page.waitForSelector(".content .panel, .content .dash, #content", { timeout: 30000 });
  await page.waitForFunction(() => !!document.querySelector(".nav-item[data-route='pos']"), { timeout: 15000 });
  await page.evaluate(() => {
    window.__gpLoadMarker = Date.now();
    window.__gpNavigations = (window.__gpNavigations || 0) + 1;
  });
}

async function newClientPage(context) {
  const page = await context.newPage();
  // Desktop viewport so the sidebar (and its navigation) is off-canvas-free.
  await page.setViewport({ width: 1440, height: 900 });
  return page;
}

async function storageSnapshot(page) {
  return page.evaluate(() => {
    const entries = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      entries.push([key, localStorage.getItem(key)]);
    }
    return JSON.stringify(entries.sort((a, b) => a[0].localeCompare(b[0])));
  });
}

async function seedBusinessData(page, label) {
  return page.evaluate((name) => {
    const record = DB.insert("customers", {
      id: DB.uid("cus"),
      name,
      phone: "0300-0000000",
      balance: 0,
      createdAt: new Date().toISOString(),
    });
    return record.id;
  }, label);
}

function waitForRequestCount(page, predicate, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  return (async () => {
    while (Date.now() < deadline) {
      if (predicate()) return;
      await sleep(100);
    }
    throw new Error("request count condition not met");
  })();
}

/* ---------- main ---------- */
async function main() {
  rmSync(STATUS_FILE, { force: true });

  server = spawn(process.execPath, [join(ROOT, "scripts", "dev-server.mjs")], {
    cwd: ROOT,
    env: Object.assign({}, process.env, {
      PORT: String(PORT),
      GP_STATUS_FILE: STATUS_FILE,
      REMOTE_STATUS_ADMIN_TOKEN: ADMIN_TOKEN,
      DEV_LOG: "0",
    }),
    stdio: ["ignore", "pipe", "pipe"],
  });
  server.stdout.on("data", () => {});
  server.stderr.on("data", (chunk) => process.stderr.write("[server] " + chunk));
  await waitForServer();

  browser = await puppeteer.launch({
    executablePath: process.env.CHROME_EXECUTABLE || puppeteer.executablePath(),
    headless: true,
    args: [
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--disable-dev-shm-usage",
      "--disable-gpu",
      "--no-first-run",
      "--disable-background-timer-throttling",
      "--disable-backgrounding-occluded-windows",
      "--disable-renderer-backgrounding",
    ],
  });

  const contextA = await browser.createBrowserContext();
  const contextB = await browser.createBrowserContext();
  const pageA = await newClientPage(contextA);
  const pageB = await newClientPage(contextB);
  const consoleErrors = [];
  for (const page of [pageA, pageB]) {
    page.on("pageerror", (error) => consoleErrors.push(String(error)));
    page.on("console", (message) => {
      // net::ERR_* messages are produced on purpose by the offline /
      // API-failure scenarios; they are not application errors.
      if (message.type() === "error" && !/net::ERR_/.test(message.text())) consoleErrors.push(message.text());
    });
  }

  let snapshotBeforePause = "";
  let clientRecordId = "";

  await step("Browser A: first visit verifies status and opens normally", async () => {
    await setupWorkspace(pageA);
    const state = await pageA.evaluate(() => RemoteStatus.getState());
    assert(state.phase === "active", "phase should be active after verification, got " + state.phase);
    assert(state.confirmed && state.confirmed.revision >= 0, "server status should be confirmed");
    return "phase=active";
  });

  await step("Status endpoint responses are marked uncacheable", async () => {
    const headers = await pageA.evaluate(async () => {
      const response = await fetch("api/status", { cache: "no-store" });
      return {
        status: response.status,
        cacheControl: response.headers.get("cache-control") || "",
        cdn: response.headers.get("cdn-cache-control") || "",
        vercelCdn: response.headers.get("vercel-cdn-cache-control") || "",
      };
    });
    assert(headers.status === 200, "status endpoint should answer 200");
    assert(/no-store/.test(headers.cacheControl), "Cache-Control must contain no-store, got: " + headers.cacheControl);
    assert(/no-store/.test(headers.cdn), "CDN-Cache-Control must be no-store");
    return headers.cacheControl;
  });

  await step("Browser B (separate profile) also opens normally", async () => {
    await setupWorkspace(pageB);
    await waitForPhase(pageB, "active");
    return "independent localStorage profile";
  });

  await step("Existing business data is present before pausing", async () => {
    clientRecordId = await seedBusinessData(pageA, "Pre-Pause Customer");
    snapshotBeforePause = await storageSnapshot(pageA);
    assert(snapshotBeforePause.includes("Pre-Pause Customer"), "seed record should be stored");
    return "customer inserted";
  });

  await step("Remote PAUSE shows the paused screen in browser A without a reload", async () => {
    await setRemoteStatus("paused", "Stock take in progress. Back in 10 minutes.");
    const gate = await waitForGate(pageA, "paused");
    const navs = await pageA.evaluate(() => window.__gpNavigations);
    assert(navs === 1, "page must not navigate/reload (navigations=" + navs + ")");
    assert(/Application Paused/.test(gate.title), "paused screen title missing, got " + gate.title);
    return "gate shown after remote pause";
  });

  await step("Remote PAUSE also reaches browser B without a reload", async () => {
    await waitForGate(pageB, "paused");
    const navs = await pageB.evaluate(() => window.__gpNavigations);
    assert(navs === 1, "browser B must not reload (navigations=" + navs + ")");
    return "second client follows";
  });

  await step("Paused screen shows the administrator message and stays watched", async () => {
    const text = await pageA.evaluate(() => document.getElementById("gpStatusGate").innerText);
    assert(text.includes("Stock take in progress"), "admin message missing from paused screen");
    assert(/checking every 2\.5/i.test(text) || /resume/i.test(text), "paused screen should indicate automatic resume");
    return "message rendered";
  });

  await step("Every write is blocked while paused and LocalStorage is untouched", async () => {
    const result = await pageA.evaluate(() => {
      try {
        DB.insert("customers", { id: DB.uid("cus"), name: "Should Not Exist", balance: 0 });
        return "NOT_BLOCKED";
      } catch (error) {
        return error.code || error.message;
      }
    });
    assert(result === "APP_PAUSED", "write should throw APP_PAUSED, got " + result);
    const snapshot = await storageSnapshot(pageA);
    assert(snapshot === snapshotBeforePause, "paused app must not modify LocalStorage");
    const inert = await pageA.evaluate(() => document.getElementById("app").hasAttribute("inert"));
    assert(inert, "application surface should be inert while paused");
    return "writes rejected, storage identical";
  });

  await step("A client that is opened while paused starts on the paused screen", async () => {
    const reopened = await newClientPage(contextA);
    await reopened.goto(BASE + "/", { waitUntil: "domcontentloaded" });
    await waitForGate(reopened, "paused", 10000);
    const blocked = await reopened.evaluate(() => RemoteStatus.isWriteBlocked());
    assert(blocked, "a client opened during a pause must block writes");
    await reopened.close();
    return "paused screen on startup";
  });

  await step("Remote RESUME restores browser A automatically without a reload", async () => {
    await setRemoteStatus("active", "");
    await waitForNoGate(pageA);
    await waitForPhase(pageA, "active");
    const navs = await pageA.evaluate(() => window.__gpNavigations);
    assert(navs === 1, "page must not reload on resume (navigations=" + navs + ")");
    const inert = await pageA.evaluate(() => document.getElementById("app").hasAttribute("inert"));
    assert(!inert, "application surface must be interactive again");
    return "paused screen removed automatically";
  });

  await step("Remote RESUME restores browser B automatically without a reload", async () => {
    await waitForNoGate(pageB);
    await waitForPhase(pageB, "active");
    const navs = await pageB.evaluate(() => window.__gpNavigations);
    assert(navs === 1, "browser B must not reload");
    return "second client recovered";
  });

  await step("The restored application is usable and data is intact", async () => {
    const snapshot = await storageSnapshot(pageA);
    assert(snapshot === snapshotBeforePause, "business records must be unchanged by pause/resume");
    const id = await seedBusinessData(pageA, "Post-Resume Customer");
    const stored = await pageA.evaluate((recordId) => !!DB.getRecord("customers", recordId), id);
    assert(stored, "write should succeed after resume");
    const stillThere = await pageA.evaluate((recordId) => !!DB.getRecord("customers", recordId), clientRecordId);
    assert(stillThere, "pre-pause record must still exist");
    await pageA.evaluate(() => App.go("pos"));
    await pageA.waitForFunction(() => location.hash === "#/pos", { timeout: 5000 });
    return "write accepted, navigation works";
  });

  await step("A long pause keeps following the server, then resumes on demand", async () => {
    await setRemoteStatus("paused", "Extended maintenance");
    await waitForGate(pageA, "paused");
    await sleep(12000); // several poll cycles while sitting on the paused screen
    const phase = await phaseOf(pageA);
    assert(phase === "paused", "must remain paused during a long pause, got " + phase);
    const checks = await pageA.evaluate(() => RemoteStatus.getState().lastSuccessAt);
    assert(checks > 0, "client should keep confirming the status while paused");
    await setRemoteStatus("active", "");
    await waitForNoGate(pageA, 9000);
    await waitForPhase(pageA, "active");
    return "12s pause survived";
  });

  await step("Only one poll runs at a time and the cadence is about 2.5s", async () => {
    const stamps = [];
    let inFlight = 0;
    let maxConcurrent = 0;
    const onRequest = (request) => {
      if (!request.url().includes("/api/status")) return;
      stamps.push(Date.now());
      inFlight += 1;
      maxConcurrent = Math.max(maxConcurrent, inFlight);
    };
    const onFinished = (request) => {
      if (request.url().includes("/api/status")) inFlight -= 1;
    };
    pageA.on("request", onRequest);
    pageA.on("requestfinished", onFinished);
    pageA.on("requestfailed", onFinished);
    await sleep(11000);
    pageA.off("request", onRequest);
    pageA.off("requestfinished", onFinished);
    pageA.off("requestfailed", onFinished);
    const count = stamps.length;
    assert(count >= 3 && count <= 6, "expected 3-6 polls in 11s at 2.5s cadence, got " + count);
    assert(maxConcurrent <= 1, "requests must not overlap, saw " + maxConcurrent);
    const gaps = stamps.slice(1).map((value, index) => value - stamps[index]);
    const average = gaps.reduce((sum, value) => sum + value, 0) / (gaps.length || 1);
    assert(average > 2000 && average < 3400, "average poll gap should be ~2500ms, got " + Math.round(average));
    return count + " polls, avg gap " + Math.round(average) + "ms";
  });

  await step("A background tab stops polling and re-checks the moment it is visible", async () => {
    await setRemoteStatus("active", "");
    await waitForPhase(pageB, "active");
    // Chromium keeps every tab "visible" in headless mode, so drive the
    // exact document.visibilityState the handler listens to.
    await pageB.evaluate(() => {
      Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await setRemoteStatus("paused", "Visibility check");
    await sleep(1200);
    const phaseWhileHidden = await phaseOf(pageB);
    assert(phaseWhileHidden === "active", "a hidden tab should suspend polling, got " + phaseWhileHidden);
    await pageB.evaluate(() => {
      Object.defineProperty(document, "hidden", { configurable: true, get: () => false });
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await waitForGate(pageB, "paused", 3000);
    await pageB.evaluate(() => {
      delete document.hidden;
      delete document.visibilityState;
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await setRemoteStatus("active", "");
    await waitForNoGate(pageB);
    return "poll suspended while hidden, immediate check on visible";
  });

  await step("Network loss never falsely marks a paused app active or active app paused", async () => {
    await setRemoteStatus("active", "");
    await waitForPhase(pageA, "active");
    await pageA.setOfflineMode(true);
    await sleep(4000);
    const offlineState = await pageA.evaluate(() => RemoteStatus.getState());
    assert(offlineState.phase === "active", "last confirmed ACTIVE should be kept while offline");
    assert(offlineState.degraded === true, "offline state should be flagged as degraded");
    const banner = await pageA.evaluate(() => {
      const node = document.getElementById("gpStatusBanner");
      return node ? node.textContent : "";
    });
    assert(/Status check interrupted/i.test(banner), "an explicit verification warning should be shown");
    await setRemoteStatus("paused", "Raised while client offline");
    await sleep(2000);
    const stillActive = await phaseOf(pageA);
    assert(stillActive === "active", "server failure must not flip state on its own");
    await pageA.setOfflineMode(false);
    await waitForGate(pageA, "paused", 5000);
    await setRemoteStatus("active", "");
    await waitForNoGate(pageA);
    return "offline kept last confirmed status; reconnect fetched paused";
  });

  await step("Status API failures cannot activate a paused client", async () => {
    await setRemoteStatus("paused", "API failure test");
    await waitForGate(pageA, "paused");
    await pageA.setRequestInterception(true);
    const failApi = (request) => {
      if (request.url().includes("/api/status")) request.abort("failed");
      else request.continue();
    };
    pageA.on("request", failApi);
    await sleep(8000);
    const state = await pageA.evaluate(() => RemoteStatus.getState());
    assert(state.phase === "paused", "must stay paused when the API fails, got " + state.phase);
    assert(state.degraded === true, "paused + failing API should be marked degraded");
    const text = await pageA.evaluate(() => document.getElementById("gpStatusGate").innerText);
    assert(/still paused|interrupted/i.test(text), "paused screen should explain the interrupted check");
    pageA.off("request", failApi);
    await pageA.setRequestInterception(false);
    await setRemoteStatus("active", "");
    await waitForNoGate(pageA, 12000);
    await waitForPhase(pageA, "active", 12000);
    return "paused state held through failures";
  });

  await step("A brand-new client cannot open while the status cannot be verified", async () => {
    const contextC = await browser.createBrowserContext();
    const pageC = await newClientPage(contextC);
    await pageC.setRequestInterception(true);
    const failApi = (request) => {
      if (request.url().includes("/api/status")) request.abort("failed");
      else request.continue();
    };
    pageC.on("request", failApi);
    await pageC.goto(BASE + "/", { waitUntil: "domcontentloaded" });
    await waitForGate(pageC, "unverified", 12000);
    const blocked = await pageC.evaluate(() => RemoteStatus.isWriteBlocked());
    assert(blocked, "unverified client must block writes");
    const text = await pageC.evaluate(() => document.getElementById("gpStatusGate").innerText);
    assert(/Status Verification Unavailable/i.test(text), "verification failure screen missing");
    pageC.off("request", failApi);
    await pageC.setRequestInterception(false);
    await waitForNoGate(pageC, 15000);
    await contextC.close();
    return "fail-closed startup verified";
  });

  await step("Remote control panel drives pause/resume over the real API", async () => {
    const contextD = await browser.createBrowserContext();
    const panel = await contextD.newPage();
    const errors = [];
    panel.on("dialog", (dialog) => dialog.accept());
    panel.on("pageerror", (error) => errors.push(String(error)));
    await panel.goto(BASE + "/admin.html", { waitUntil: "domcontentloaded" });
    await panel.waitForSelector("#adminToken");

    await panel.type("#adminToken", "wrong-token");
    await panel.click("#connectBtn");
    await panel.waitForFunction(() => /Incorrect remote control token/i.test(document.getElementById("alert").textContent), { timeout: 8000 });

    await panel.evaluate(() => { document.getElementById("adminToken").value = ""; });
    await panel.type("#adminToken", ADMIN_TOKEN);
    await panel.click("#connectBtn");
    await panel.waitForFunction(() => document.getElementById("statusPill").textContent.includes("ACTIVE"), { timeout: 8000 });

    await panel.click("#pauseBtn");
    await panel.waitForFunction(() => document.getElementById("statusPill").textContent.includes("PAUSED"), { timeout: 8000 });
    await waitForGate(pageA, "paused", 8000);
    await waitForGate(pageB, "paused", 8000);

    await panel.click("#resumeBtn");
    await panel.waitForFunction(() => document.getElementById("statusPill").textContent.includes("ACTIVE"), { timeout: 8000 });
    await waitForNoGate(pageA, 8000);
    await waitForNoGate(pageB, 8000);
    await contextD.close();
    assert(errors.length === 0, "admin panel threw: " + errors.join("; "));
    return "pause/resume applied from the panel";
  });

  await step("No page errors or console errors in any client", async () => {
    const unique = [...new Set(consoleErrors)];
    assert(unique.length === 0, "browser errors: " + unique.join(" | "));
    return "clean console";
  });

  await step("Final status is ACTIVE and stored server-side", async () => {
    await setRemoteStatus("active", "");
    const response = await fetch(BASE + "/api/status?final=1", { cache: "no-store" });
    const payload = await response.json();
    assert(payload.status.state === "active", "final server state should be active");
    assert(payload.status.revision > 0, "revision should have advanced through the tests");
    return "revision " + payload.status.revision;
  });

  await pageA.close();
  await pageB.close();
  await browser.close();
  browser = null;
}

try {
  await main();
} catch (error) {
  console.error("SUITE ERROR:", error);
  results.push({ name: "suite", ok: false, error: error.message });
} finally {
  if (browser) await browser.close().catch(() => {});
  if (server) server.kill("SIGTERM");
  if (existsSync(STATUS_FILE)) rmSync(STATUS_FILE, { force: true });
}

const passed = results.filter((result) => result.ok).length;
console.log(`\n${passed}/${results.length} checks passed`);
if (passed !== results.length) {
  console.log("Failures:");
  for (const result of results.filter((item) => !item.ok)) console.log(" - " + result.name + ": " + result.error);
  process.exit(1);
}
