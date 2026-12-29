/* ============================================================
   scripts/dev-server.mjs — local preview + API for development
   ------------------------------------------------------------
   Serves the static application and runs the real files in api/
   (the same handlers Vercel deploys), so remote pause/resume can
   be tested locally without a cloud deployment.

   Usage:
     REMOTE_STATUS_ADMIN_TOKEN=my-secret npm run dev
     open http://localhost:4173/          (application)
     open http://localhost:4173/admin.html (remote control panel)

   Without Upstash/Vercel KV credentials the status is stored in
   .dev/remote-status.json (git-ignored). Production code in api/
   keeps using Redis only; the file fallback is enabled here by
   setting GP_STATUS_FILE explicitly.
   ============================================================ */
import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const port = Number(process.env.PORT || 4173);
// Serve the source tree by default. STATIC_ROOT=dist serves the production
// build while still using the real api/ handlers.
const staticRoot = process.env.STATIC_ROOT ? resolve(root, process.env.STATIC_ROOT) : root;
if (!staticRoot.startsWith(root)) throw new Error("STATIC_ROOT must stay inside the project");

process.env.REMOTE_STATUS_ADMIN_TOKEN = process.env.REMOTE_STATUS_ADMIN_TOKEN || "local-dev-token";
if (!process.env.KV_REST_API_URL && !process.env.UPSTASH_REDIS_REST_URL && !process.env.GP_STATUS_FILE) {
  process.env.GP_STATUS_FILE = join(root, ".dev", "remote-status.json");
}

const { default: statusHandler } = await import("../api/status.js");
const { default: adminHandler } = await import("../api/admin/status.js");
const { storageKind } = await import("../api/_lib/status-store.js");

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".md": "text/markdown; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
};

function serveStatic(req, res) {
  const url = new URL(req.url, "http://localhost");
  let pathname = decodeURIComponent(url.pathname);
  if (pathname === "/") pathname = "/index.html";
  const filePath = resolve(join(staticRoot, normalize(pathname)));
  if (!filePath.startsWith(staticRoot + sep) || !existsSync(filePath) || !statSync(filePath).isFile()) {
    res.statusCode = 404;
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.end("Not found");
    return;
  }
  res.statusCode = 200;
  res.setHeader("Content-Type", MIME[extname(filePath).toLowerCase()] || "application/octet-stream");
  // Same spirit as production: HTML and JS must never be served stale.
  res.setHeader("Cache-Control", "no-cache");
  createReadStream(filePath).pipe(res);
}

const server = createServer(async (req, res) => {
  const pathname = new URL(req.url, "http://localhost").pathname;
  const started = Date.now();
  res.on("finish", () => {
    if (process.env.DEV_LOG !== "0") {
      console.log(`${req.method} ${pathname} -> ${res.statusCode} (${Date.now() - started}ms)`);
    }
  });

  if (!req.headers["x-forwarded-for"]) {
    req.headers["x-forwarded-for"] = req.socket.remoteAddress || "127.0.0.1";
  }

  try {
    if (pathname === "/api/status" || pathname === "/api/status/") {
      await statusHandler(req, res);
      return;
    }
    if (pathname === "/api/admin/status" || pathname === "/api/admin/status/") {
      await adminHandler(req, res);
      return;
    }
    if (pathname.startsWith("/api/")) {
      res.statusCode = 404;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.setHeader("Cache-Control", "no-store");
      res.end(JSON.stringify({ ok: false, code: "not_found" }));
      return;
    }
    serveStatic(req, res);
  } catch (error) {
    console.error("[dev-server] unhandled error:", error);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
    }
    res.end(JSON.stringify({ ok: false, code: "server_error" }));
  }
});

server.listen(port, "0.0.0.0", () => {
  console.log(`GroceryPOS dev server: http://localhost:${port}${staticRoot === root ? "" : " (serving " + process.env.STATIC_ROOT + ")"}`);
  console.log(`Remote control panel:  http://localhost:${port}/admin.html`);
  console.log(`Status API:            http://localhost:${port}/api/status`);
  console.log(`Admin token:           ${process.env.REMOTE_STATUS_ADMIN_TOKEN}`);
  const kind = storageKind();
  console.log(`Status storage:        ${kind === "redis" ? "Vercel KV / Upstash Redis" : kind === "file" ? process.env.GP_STATUS_FILE : "NOT CONFIGURED"}`);
});
