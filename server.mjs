import { createServer } from "node:http";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { JsonStore } from "./server/store.mjs";
import { createApiHandler } from "./server/app.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), ".");
const built = join(root, "dist", "index.html");
const useDist = existsSync(built);
const publicRoot = useDist ? join(root, "dist") : root;
const dataFile = process.env.GROCERYPOS_DATA_FILE || join(root, "data", "grocerypos.json");
const port = Number(process.env.PORT || 4173);
const host = process.env.HOST || "0.0.0.0";
const store = new JsonStore(dataFile);
const api = createApiHandler(store, { secureCookies: process.env.GROCERYPOS_SECURE_COOKIE === "true" });

const MIME = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
  ".webp": "image/webp", ".gif": "image/gif", ".ico": "image/x-icon", ".txt": "text/plain; charset=utf-8",
};
const SECURITY_HEADERS = {
  "Cache-Control": "no-store, max-age=0",
  "Pragma": "no-cache",
  "Expires": "0",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Content-Security-Policy": "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; font-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
};

function staticFile(pathname) {
  let decoded;
  try { decoded = decodeURIComponent(pathname); } catch { return null; }
  if (decoded === "/" || decoded === "") decoded = "/index.html";
  const relative = normalize(decoded).replace(/^([/\\])+/, "");
  // The no-build fallback is for frontend development only. Never expose
  // server source, runtime data, dotfiles, or other repository files.
  if (!useDist && relative !== "index.html" && !["css/", "js/", "docs/"].some((prefix) => relative.startsWith(prefix))) return null;
  if (relative.split(/[\\/]/).some((part) => part.startsWith("."))) return null;
  const absolute = resolve(publicRoot, relative);
  if (absolute !== publicRoot && !absolute.startsWith(publicRoot + sep)) return null;
  if (!existsSync(absolute) || !statSync(absolute).isFile()) return null;
  return absolute;
}

const server = createServer(async (req, res) => {
  let pathname = "/";
  try { pathname = new URL(req.url || "/", "http://localhost").pathname; }
  catch { res.writeHead(400, SECURITY_HEADERS); res.end("Bad request"); return; }
  if (pathname.startsWith("/api/")) {
    await api(req, res, pathname);
    return;
  }
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405, { ...SECURITY_HEADERS, Allow: "GET, HEAD" }); res.end("Method not allowed"); return;
  }
  const file = staticFile(pathname);
  if (!file) {
    res.writeHead(404, { ...SECURITY_HEADERS, "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not found"); return;
  }
  const body = readFileSync(file);
  res.writeHead(200, {
    ...SECURITY_HEADERS,
    "Content-Type": MIME[extname(file).toLowerCase()] || "application/octet-stream",
    "Content-Length": body.length,
  });
  res.end(req.method === "HEAD" ? undefined : body);
});

server.listen(port, host, () => {
  console.log(`GroceryPOS online server listening on http://${host}:${port}`);
  console.log(`Static root: ${publicRoot}`);
  console.log(`Persistent data: ${dataFile}`);
});

function shutdown() { server.close(() => process.exit(0)); }
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
