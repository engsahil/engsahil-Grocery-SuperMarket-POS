/* ============================================================
   /api/admin/status — protected remote control endpoint
   ------------------------------------------------------------
   GET  : current status + storage diagnostics (for the admin panel)
   POST : { state: "active" | "paused", message?: string }

   The admin token only exists as a server-side environment
   variable (REMOTE_STATUS_ADMIN_TOKEN). The browser sends it as a
   Bearer token and keeps it in sessionStorage for the tab only;
   it is never compiled into the frontend bundle.
   ============================================================ */
import {
  HttpError,
  bearerToken,
  isSameOrigin,
  methodNotAllowed,
  readJsonBody,
  safeEqual,
  sendJson,
} from "../_lib/http.js";
import { StatusStoreError, readStatus, storageKind, writeStatus } from "../_lib/status-store.js";

const FAILURE_WINDOW_MS = 60_000;
const MAX_FAILURES_PER_WINDOW = 8;
const failures = new Map();

function configuredToken() {
  return String(process.env.REMOTE_STATUS_ADMIN_TOKEN || process.env.ADMIN_STATUS_SECRET || "").trim();
}

function clientIp(req) {
  const forwarded = req.headers && req.headers["x-forwarded-for"];
  if (typeof forwarded === "string" && forwarded.trim()) return forwarded.split(",")[0].trim();
  return (req.socket && req.socket.remoteAddress) || "unknown";
}

function isRateLimited(ip) {
  const record = failures.get(ip);
  if (!record) return false;
  if (record.resetAt <= Date.now()) {
    failures.delete(ip);
    return false;
  }
  return record.count >= MAX_FAILURES_PER_WINDOW;
}

function recordFailure(ip) {
  const now = Date.now();
  const record = failures.get(ip);
  if (!record || record.resetAt <= now) failures.set(ip, { count: 1, resetAt: now + FAILURE_WINDOW_MS });
  else record.count += 1;
  if (failures.size > 500) {
    for (const [key, value] of failures) if (value.resetAt <= now) failures.delete(key);
  }
}

function respond(res, statusCode, payload) {
  return sendJson(res, statusCode, payload);
}

export default async function handler(req, res) {
  if (req.method !== "GET" && req.method !== "POST") {
    return methodNotAllowed(res, ["GET", "POST"]);
  }
  if (!isSameOrigin(req)) {
    return respond(res, 403, {
      ok: false,
      code: "cross_origin",
      error: "Remote control requests must come from this deployment.",
    });
  }

  const token = configuredToken();
  if (!token) {
    return respond(res, 503, {
      ok: false,
      code: "not_configured",
      error:
        "Remote control is not configured on this deployment. Add REMOTE_STATUS_ADMIN_TOKEN, KV_REST_API_URL and KV_REST_API_TOKEN in Vercel and redeploy once.",
    });
  }

  const ip = clientIp(req);
  if (isRateLimited(ip)) {
    res.setHeader("Retry-After", "60");
    return respond(res, 429, {
      ok: false,
      code: "too_many_attempts",
      error: "Too many failed remote control attempts. Wait a minute and try again.",
    });
  }

  const provided = bearerToken(req);
  if (!provided || !safeEqual(provided, token)) {
    recordFailure(ip);
    return respond(res, 401, {
      ok: false,
      code: "unauthorized",
      error: "Incorrect remote control token.",
    });
  }
  failures.delete(ip);

  try {
    if (req.method === "GET") {
      const status = await readStatus();
      return respond(res, 200, {
        ok: true,
        status,
        storage: storageKind(),
        serverTime: new Date().toISOString(),
      });
    }

    const body = await readJsonBody(req);
    const result = await writeStatus({
      state: body && body.state,
      message: body && body.message,
      updatedBy: "remote-control",
    });
    console.log(
      "[remote-status] state changed to " + result.status.state + " (revision " + result.status.revision + ")"
    );
    return respond(res, 200, {
      ok: true,
      status: result.status,
      previousState: result.previous.state,
      storage: storageKind(),
      serverTime: new Date().toISOString(),
    });
  } catch (error) {
    if (error instanceof HttpError) {
      return respond(res, error.statusCode, { ok: false, code: error.code, error: error.message });
    }
    const code = error instanceof StatusStoreError ? error.code : "status_unavailable";
    console.error("[remote-status] remote control failed:", error && error.message);
    const statusCode = code === "invalid_request" ? 400 : 503;
    return respond(res, statusCode, {
      ok: false,
      code,
      error:
        code === "invalid_request"
          ? "Status must be either active or paused."
          : "The remote status store is unavailable. The previously stored status is unchanged.",
    });
  }
}
