/* ============================================================
   GET /api/status — public, read-only authoritative app status
   ------------------------------------------------------------
   Always uncached. The browser polls this endpoint and follows it.
   Storage problems return 503 so a client can never mistake an
   outage for "active".
   ============================================================ */
import { methodNotAllowed, sendJson } from "./_lib/http.js";
import { DEFAULT_POLL_MS, StatusStoreError, readStatus } from "./_lib/status-store.js";

export default async function handler(req, res) {
  if (req.method !== "GET" && req.method !== "HEAD") {
    return methodNotAllowed(res, ["GET"]);
  }

  try {
    const status = await readStatus();
    return sendJson(res, 200, {
      ok: true,
      status,
      serverTime: new Date().toISOString(),
      pollIntervalMs: DEFAULT_POLL_MS,
    });
  } catch (error) {
    const code = error instanceof StatusStoreError ? error.code : "status_unavailable";
    console.error("[remote-status] status read failed:", error && error.message);
    return sendJson(res, 503, {
      ok: false,
      code,
      // Deliberately generic: no storage URLs, tokens or internals leak.
      error: "The application status could not be verified right now.",
      retryAfterMs: 3000,
    });
  }
}
