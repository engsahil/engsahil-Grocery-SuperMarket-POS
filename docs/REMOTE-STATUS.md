# Remote Pause / Resume — operating guide

GroceryPOS can be paused and resumed remotely from its Vercel deployment.
Every browser that has the application open follows the server status
automatically — no refresh, no cache clearing, no redeployment.

- Control panel: `https://<your-deployment>/admin.html`
- Public status API: `GET /api/status`
- Remote control API: `GET|POST /api/admin/status` (Bearer token)
- Authoritative status record: one JSON value in Vercel KV / Upstash Redis

Business data is **not** moved to the server. Each browser keeps its own
LocalStorage workspace exactly as before; the server only stores whether the
application is `active` or `paused`.

---

## 1. How it behaves

| Situation | What the client does |
| --- | --- |
| Server status `active` | Normal application. |
| Server status `paused` | Full-screen **Application Paused** gate, all writes blocked, all data preserved. |
| Status flips to `paused` while open | Gate appears automatically within ~2.5 s, no reload. |
| Status flips back to `active` | Gate disappears automatically within ~2.5 s; the running app (scroll position, open view, even the in-page state) is reused instead of reloading. |
| Tab in background | Polling stops to save resources; an immediate check runs when the tab becomes visible again. |
| Browser goes offline | Polling pauses; the last confirmed status is kept. An explicit warning is shown. No default `active` is ever assumed. |
| Browser comes back online | Immediate status check, then normal polling resumes. |
| Status API fails / times out | Exponential backoff (2 s → 15 s) with jitter. A paused client stays paused; a client that has never verified stays blocked; an active client keeps working and shows a warning banner. |
| Opened brand new tab while paused | Immediate paused screen (a session hint avoids any flash of the working app). |

Polling cadence: **2.5 seconds** while the tab is visible, plus immediate
checks on `visibilitychange`, `online`, `focus` and bfcache `pageshow`.
Only one request is ever in flight, and each response must carry a newer
`revision` than the last applied status, so a delayed reply can never
re-activate a paused application.

Status responses are marked `Cache-Control: no-store`, `CDN-Cache-Control:
no-store`, `Vercel-CDN-Cache-Control: no-store`, and the client requests them
with `cache: "no-store"` and a unique `?t=` parameter.

---

## 2. One-time Vercel setup

1. **Create the status store.** In Vercel open **Storage → Create Database**
   and add **Upstash for Redis** (Vercel KV) to the project. Choose the region
   closest to your users. Any plan works; the app uses one key.
2. **Confirm the environment variables** were added by the integration:
   - `KV_REST_API_URL`
   - `KV_REST_API_TOKEN`

   If you use Upstash directly, the equivalent names
   `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` are also supported.

   The code never exposes these values to the browser: they are read only in
   `api/_lib/status-store.js`, which runs on the server.
3. **Add the admin token.** In **Project → Settings → Environment Variables**
   create `REMOTE_STATUS_ADMIN_TOKEN` with a long random value, for example
   from `openssl rand -hex 32`. Tick Production (and Preview if you want to
   pause preview deployments too).
4. **Redeploy once** so the function picks up the variables. This is the only
   deployment needed — every later pause/resume is a stored value, **not** an
   environment variable change.
5. Open `https://<your-deployment>/admin.html`, paste the token and press
   **Connect**. The panel shows the current status, revision, storage backend
   and lets you pause/resume with an optional message.

### Variables summary

| Name | Required | Purpose |
| --- | --- | --- |
| `KV_REST_API_URL`, `KV_REST_API_TOKEN` | yes (or Upstash pair) | Persistent status storage. Server-side only. |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | alternative | Same, for a directly connected Upstash database. |
| `REMOTE_STATUS_ADMIN_TOKEN` | yes | Bearer token accepted by `/api/admin/status`. Server-side only. |
| `REMOTE_STATUS_ADMIN_TOKEN` alias `ADMIN_STATUS_SECRET` | alternative | Either name works; the first non-empty one is used. |

Never put these values in `js/`, `admin.html` or any committed file. The panel
keeps the token you type in that tab's `sessionStorage` and drops it when the
tab is closed or **Lock panel** is pressed.

---

## 3. Using the control panel

1. Open `/admin.html` on the deployment.
2. Paste the token → **Connect**.
3. Type an optional message for staff (shown on the paused screen).
4. **Pause application** → confirm. Every open client shows the paused screen.
5. **Resume application** → every open client returns to work automatically.

The panel refreshes the status every 5 seconds, so a second administrator (or
another tab) sees changes immediately.

`/admin.html` is `noindex, nofollow` and never cached. You can additionally
protect it with Vercel **Deployment Protection** if you want a login wall in
front of the token prompt.

---

## 4. What "paused" blocks

While the server status is `paused` (or not yet verified):

- The application surface is `inert`: no clicks, taps or keyboard input reach it.
- Every persistence call is rejected in `js/db.js` (`DB.writeRaw`,
  `insert`, `update`, `remove`, `saveColl`, `persist`) with error code
  `APP_PAUSED`. Sales, purchases, stock changes, payments, expenses, settings
  and backups cannot be written.
- Existing LocalStorage data is only ever **read**. Pausing and resuming never
  deletes, resets or migrates anything.

When the status returns to `active`, writes are accepted again immediately.

---

## 5. API reference

### `GET /api/status` (public)

```json
{
  "ok": true,
  "status": {
    "state": "paused",
    "message": "Stock take in progress",
    "revision": 1798451732980,
    "updatedAt": "2026-12-28T09:55:43.006Z",
    "updatedBy": "remote-control",
    "initialized": true
  },
  "serverTime": "2026-12-28T09:55:44.120Z",
  "pollIntervalMs": 2500
}
```

If the status store cannot be read the endpoint answers **503** with
`{"ok":false,"code":"status_store_unavailable"}` and no status object, so a
client can never fall back to "active".

### `GET /api/admin/status`

Same as above plus `storage` (`redis` | `file` | `unconfigured`).
Requires `Authorization: Bearer <REMOTE_STATUS_ADMIN_TOKEN>`.

### `POST /api/admin/status`

```bash
curl -X POST https://your-app.vercel.app/api/admin/status \
  -H "Authorization: Bearer $REMOTE_STATUS_ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"state":"paused","message":"Closing for stock take"}'
```

- `state` must be `active` or `paused` (400 otherwise).
- Returns the stored status and `previousState`.
- 401 for a missing/wrong token, 403 for a foreign `Origin` header, 429 after
  8 failed attempts per minute per IP (best-effort per function instance),
  503 when the store is unavailable.

The endpoint is same-origin only: remote control from another website is
rejected even if a token were somehow present in the browser.

---

## 6. Local development and testing

The development server runs the real `api/` handlers locally:

```bash
REMOTE_STATUS_ADMIN_TOKEN=local-dev-token npm run dev
# application: http://localhost:4173/
# control panel: http://localhost:4173/admin.html
```

Without Redis credentials the status is kept in `.dev/remote-status.json`
(git-ignored) so the flow can be exercised offline. This file fallback is only
enabled when `GP_STATUS_FILE` is set (the dev server sets it); production code
requires Redis.

Automated suites:

```bash
npm install --no-save puppeteer-core      # test-only, not an app dependency
npm run test:remote                       # real-browser pause/resume suite
node tests/status-api.e2e.mjs             # API, storage and security suite
```

Set `CHROME_EXECUTABLE=/path/to/chrome` if Puppeteer cannot find a browser.

---

## 7. Troubleshooting

| Symptom | Check |
| --- | --- |
| Panel says *Remote control is not configured* | `REMOTE_STATUS_ADMIN_TOKEN` is missing for that environment; add it and redeploy. |
| Panel says *no status storage configured* | The KV/Upstash integration is not attached to this project/environment. |
| `GET /api/status` returns 404 | The `api/` folder was not deployed (for example a static-only host). Clients then run in **local-only mode** with an explicit banner and pause/resume is unavailable. |
| Clients do not change | `GET /api/status` in a private window must show the new state with a newer `revision`. If it does, verify the browser is not blocking `/api/*` (extension/firewall) — the client shows a warning banner in that case. |
| Status resets to active after a while | The Redis database was deleted/recreated (the default is active until the first pause is written). |
| Changes apply to production but not previews | Vercel scopes environment variables and integrations per environment; configure the store/token for Preview too. |

---

## 8. Files involved

```text
api/status.js                  public uncached status endpoint
api/admin/status.js            authenticated remote control endpoint
api/_lib/status-store.js       Vercel KV / Upstash Redis REST storage
api/_lib/http.js               no-store headers, auth, CSRF, body parsing
js/remote-status.js            client synchronisation + paused screen + write gate
js/db.js                       rejects writes while paused/unverified
admin.html                     remote control panel
scripts/dev-server.mjs         local preview that runs the real API handlers
tests/remote-status.e2e.mjs    browser-level pause/resume tests
tests/status-api.e2e.mjs       API/storage/security tests
css/styles.css                 paused screen, banner and panel styles
vercel.json                    no-store headers for /api and the control panel
```

No WebSockets, no background jobs and no database for business data are used.
