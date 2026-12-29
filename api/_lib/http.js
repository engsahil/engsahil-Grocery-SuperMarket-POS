/* ============================================================
   api/_lib/http.js — tiny helpers shared by the status endpoints
   ------------------------------------------------------------
   Deliberately dependency-free: Vercel functions run on Node 18+,
   which provides fetch, crypto and AbortSignal.timeout natively.
   ============================================================ */
import { createHash, timingSafeEqual } from "node:crypto";

/**
 * No client, CDN, Vercel edge cache or intermediate proxy may reuse a
 * status response. A stale "active" answer would re-enable a paused app.
 */
export const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0, s-maxage=0",
  "CDN-Cache-Control": "no-store",
  "Vercel-CDN-Cache-Control": "no-store",
  Pragma: "no-cache",
  Expires: "0",
};

export class HttpError extends Error {
  constructor(message, code, statusCode) {
    super(message);
    this.name = "HttpError";
    this.code = code || "bad_request";
    this.statusCode = statusCode || 400;
  }
}

export function applyNoStore(res) {
  for (const [name, value] of Object.entries(NO_STORE_HEADERS)) res.setHeader(name, value);
}

export function sendJson(res, statusCode, payload) {
  applyNoStore(res);
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.end(JSON.stringify(payload));
}

export function methodNotAllowed(res, allowed) {
  res.setHeader("Allow", allowed.join(", "));
  sendJson(res, 405, {
    ok: false,
    code: "method_not_allowed",
    error: "This endpoint only accepts " + allowed.join(" / ") + ".",
  });
}

/** Reads a small JSON body. Vercel pre-parses JSON bodies; raw streams are supported too. */
export async function readJsonBody(req, maxBytes = 4096) {
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === "object" && !Buffer.isBuffer(req.body)) return req.body;
    const text = Buffer.isBuffer(req.body) ? req.body.toString("utf8") : String(req.body);
    return parseJson(text, maxBytes);
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBytes) throw new HttpError("The request body is too large.", "payload_too_large", 413);
    chunks.push(chunk);
  }
  return parseJson(Buffer.concat(chunks).toString("utf8"), maxBytes);
}

function parseJson(text, maxBytes) {
  if (Buffer.byteLength(text, "utf8") > maxBytes) {
    throw new HttpError("The request body is too large.", "payload_too_large", 413);
  }
  if (!text.trim()) throw new HttpError("A JSON request body is required.", "invalid_request", 400);
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new HttpError("The request body must be valid JSON.", "invalid_request", 400);
  }
}

/** Constant-time string comparison that also works for different lengths. */
export function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const left = createHash("sha256").update(a, "utf8").digest();
  const right = createHash("sha256").update(b, "utf8").digest();
  return timingSafeEqual(left, right);
}

export function bearerToken(req) {
  const header = req.headers && req.headers.authorization;
  if (!header || typeof header !== "string") return "";
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : "";
}

/**
 * Remote control must only ever be driven from this deployment's own admin
 * page. Browsers send an Origin header on cross-site POSTs, so rejecting a
 * foreign origin blocks CSRF attempts even if a token were cached.
 */
export function isSameOrigin(req) {
  const origin = req.headers && req.headers.origin;
  if (!origin) return true; // server-to-server / curl (token still required)
  const host = (req.headers && (req.headers["x-forwarded-host"] || req.headers.host)) || "";
  try {
    return new URL(origin).host === String(host).split(",")[0].trim();
  } catch (error) {
    return false;
  }
}
