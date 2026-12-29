/* ============================================================
   api/_lib/status-store.js — the single authoritative app status
   ------------------------------------------------------------
   Stored in Upstash Redis / Vercel KV over the REST API, so the
   value survives every serverless invocation and deployment and
   can be changed live without redeploying.

   Supported environment variables (first match wins):
     KV_REST_API_URL / KV_REST_API_TOKEN              (Vercel KV)
     UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN (Upstash)

   GP_STATUS_FILE is a development-only fallback used by
   scripts/dev-server.mjs so the flow can be tested without cloud
   credentials. Production deployments should configure Redis.
   ============================================================ */
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

export const STATUS_KEY = "grocerypos:remote-status:v1";
export const DEFAULT_POLL_MS = 2500;
export const VALID_STATES = ["active", "paused"];
const REQUEST_TIMEOUT_MS = 5000;

export class StatusStoreError extends Error {
  constructor(message, code) {
    super(message);
    this.name = "StatusStoreError";
    this.code = code || "status_store_unavailable";
  }
}

function env(name) {
  const value = process.env[name];
  return value && String(value).trim() ? String(value).trim() : "";
}

export function redisConfig() {
  const url = env("KV_REST_API_URL") || env("UPSTASH_REDIS_REST_URL");
  const token = env("KV_REST_API_TOKEN") || env("UPSTASH_REDIS_REST_TOKEN");
  return url && token ? { url: url.replace(/\/+$/, ""), token } : null;
}

/** "redis" | "file" (development only) | "unconfigured" */
export function storageKind() {
  if (redisConfig()) return "redis";
  if (env("GP_STATUS_FILE")) return "file";
  return "unconfigured";
}

async function redisCommand(command) {
  const config = redisConfig();
  if (!config) throw new StatusStoreError("Remote status storage is not configured.");
  let response;
  try {
    response = await fetch(config.url, {
      method: "POST",
      headers: {
        Authorization: "Bearer " + config.token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(command),
      cache: "no-store",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    const reason = error && error.name === "TimeoutError" ? "timed out" : "is unreachable";
    throw new StatusStoreError("Remote status storage " + reason + ".", "status_store_unreachable");
  }
  let payload;
  try {
    payload = await response.json();
  } catch (error) {
    throw new StatusStoreError("Remote status storage returned an invalid response.", "status_store_invalid");
  }
  if (!response.ok || (payload && payload.error)) {
    throw new StatusStoreError("Remote status storage rejected the request.", "status_store_rejected");
  }
  return payload ? payload.result : null;
}

function filePath() {
  return env("GP_STATUS_FILE");
}

async function readFileStatus() {
  const target = filePath();
  try {
    return await readFile(target, "utf8");
  } catch (error) {
    if (error && error.code === "ENOENT") return null;
    throw new StatusStoreError("The local status file could not be read.", "status_store_invalid");
  }
}

async function writeFileStatus(serialized) {
  const target = filePath();
  await mkdir(dirname(target), { recursive: true });
  const temporary = target + "." + process.pid + ".tmp";
  await writeFile(temporary, serialized, "utf8");
  await rename(temporary, target);
}

/**
 * Turns whatever storage returned into the public status shape.
 * An untouched store means "active": the app is usable until somebody
 * explicitly pauses it on the server. This is a server answer, never a
 * client-side assumption.
 */
export function normalizeStatus(raw) {
  let parsed = raw;
  if (typeof raw === "string") {
    try {
      parsed = JSON.parse(raw);
    } catch (error) {
      parsed = null;
    }
  }
  if (!parsed || typeof parsed !== "object") {
    return {
      state: "active",
      message: "",
      revision: 0,
      updatedAt: null,
      updatedBy: "default",
      initialized: false,
    };
  }
  const revision = Number(parsed.revision);
  return {
    state: parsed.state === "paused" ? "paused" : "active",
    message: typeof parsed.message === "string" ? parsed.message.slice(0, 300) : "",
    revision: Number.isFinite(revision) && revision > 0 ? Math.floor(revision) : 0,
    updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : null,
    updatedBy: typeof parsed.updatedBy === "string" ? parsed.updatedBy.slice(0, 60) : "remote-control",
    initialized: true,
  };
}

export async function readStatus() {
  const kind = storageKind();
  if (kind === "redis") return normalizeStatus(await redisCommand(["GET", STATUS_KEY]));
  if (kind === "file") return normalizeStatus(await readFileStatus());
  throw new StatusStoreError("Remote status storage is not configured on this deployment.");
}

/**
 * Writes the new status and returns it. The revision is always newer than
 * the previous one, so an out-of-order or duplicated response can never
 * overwrite a fresher status on the client.
 */
export async function writeStatus(input) {
  const requested = input && typeof input.state === "string" ? input.state.trim().toLowerCase() : "";
  if (VALID_STATES.indexOf(requested) === -1) {
    throw new StatusStoreError('Status must be either "active" or "paused".', "invalid_request");
  }
  const message = input && typeof input.message === "string" ? input.message.trim().slice(0, 300) : "";
  const updatedBy = input && typeof input.updatedBy === "string" ? input.updatedBy.trim().slice(0, 60) : "remote-control";

  // Read first so revision is strictly greater than the stored one, even if
  // the server clock is adjusted backwards between two updates.
  const current = await readStatus();
  const revision = Math.max(Date.now(), current.revision + 1);
  const status = {
    state: requested,
    message,
    revision,
    updatedAt: new Date().toISOString(),
    updatedBy: updatedBy || "remote-control",
  };
  const serialized = JSON.stringify(status);

  const kind = storageKind();
  if (kind === "redis") await redisCommand(["SET", STATUS_KEY, serialized]);
  else if (kind === "file") await writeFileStatus(serialized);
  else throw new StatusStoreError("Remote status storage is not configured on this deployment.");

  return { status: normalizeStatus(serialized), previous: current };
}
