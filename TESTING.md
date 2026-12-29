# GroceryPOS v1.1.0 — Testing summary

Test date: 2026-12-27 (America/Los_Angeles) · remote pause/resume added and tested 2026-12-28

## Automated browser results

All browser suites ran against the local static preview and reported no page errors or console errors.

| Suite | Result | Coverage |
|---|---:|---|
| Main E2E | 13/13 passed | Setup/login, CRUD, products, expenses/cash, purchases, POS, returns, reports/CSV, employees, backup/import, Clear All Data, staff roles, profile/password update |
| Edge E2E | 11/11 passed | Settings, inventory adjustments/transfers/counts, purchase validation/returns, split/credit payments, held sales, search, reports, cash reconciliation, tampered-backup rejection |
| Accounting E2E | 7/7 passed | Return-aware revenue/COGS, cancellation safeguards, repeated credit returns, exchanges, cash reversal, customer/supplier non-cash payments |
| Request E2E | 9/9 passed | Two-screen setup, password toggles/credentials, Business Profile/logo/receipt, demo integrity, module rendering, confirmed removal, dependency blocking, reload, administrator guard |

Additional checks passed:

- Prospective demo-load conflict rejection and rollback.
- Remove Demo Data versus Clear All Data separation, including stale demo metadata cleanup.
- Genuine-record preservation and genuine-to-demo dependency blocking.
- 390px viewport checks for Dashboard, Business Profile, Settings, POS, Products, and Reports: no horizontal overflow.
- Password recovery with the shared visibility toggle and successful sign-in using the new password.
- SVG logo upload converted to optimized raster data, alongside the existing PNG/JPG/WebP path.
- JavaScript syntax checks for all `js/` files and `scripts/build.mjs`.

## Demo data verification

The optional dataset produced 15 required categories and 44 products (162 marked records in the verified load). Checks confirmed:

- Required product fields, SKU/barcode, category relationships, expiry/batch details, and realistic sample contacts.
- Stock movements reconcile to product stock; no negative stock.
- Invoice subtotal, tax, total, customer balances, and supplier balances reconcile with application calculations.
- Every generated record carries the demo dataset ownership marker.
- Duplicate loading is blocked; removal preserves independent genuine records and blocks when genuine dependencies conflict.
- Dashboard, POS, inventory, purchasing, sales, returns, cash, expenses, and reports render with the dataset.

## Build and packaging

- `npm run build` completed successfully with the dependency-free Node build script.
- The build produced 27 static files plus `build-manifest.json`; all local HTML asset references were validated.
- Source ZIP integrity passed with 33 files; extraction to a separate directory passed.
- The extracted source completed `npm run build`, producing the validated static `dist/` output.
- The extracted production build passed a browser smoke test covering setup/login, demo loading, and dashboard artwork.

QA scripts, screenshots, downloaded backups, CSV exports, caches, dependencies, and temporary files are QA artifacts only and are excluded from the source ZIP. No real credentials or secrets are included.

## Remote pause / resume (2026-12-28)

Tested with headless Chromium 131 driving the real application, Node.js 22,
the real `api/` handlers, and a mock Upstash Redis REST endpoint that speaks the
same protocol as Vercel KV.

| Suite | Result | Scope |
|---|---:|---|
| `tests/remote-status.e2e.mjs` (browser) | **21/21 passed** | Two isolated browser profiles, remote pause/resume, reload-free transitions, write blocking, long pause, polling cadence, hidden tab, offline/online, API failures, fail-closed start, admin panel |
| `tests/status-api.e2e.mjs` (API/storage) | **12/12 passed** | No-store headers, auth, CSRF, method/body validation, Redis persistence across restarts, KV/Upstash variable aliases, 503 on store outage, rate limiting, unconfigured store |
| `tests/production-build.smoke.mjs` (browser, `dist/`) | **5/5 passed** | Built output loads all assets, setup/login/dashboard, pause+resume without reload, `/admin.html`, zero console errors or failed requests |

Browser suite details:

- Browser A and browser B are separate browser profiles with independent
  LocalStorage. Both displayed the paused screen after one remote pause and both
  returned to the working app after one remote resume.
- A `window` marker and navigation counter proved **no page reload** occurred on
  pause or resume; the paused gate is added/removed in the DOM.
- LocalStorage snapshots taken before the pause, during the pause and after the
  resume were byte-identical; the seeded customer record survived.
- Writes during the pause threw `APP_PAUSED`, and `#app` carried the `inert`
  attribute, so the UI could not be operated either.
- A 12-second pause (several poll cycles on the paused screen) stayed paused and
  then resumed automatically.
- Measured cadence: 4 polls in 11 s, average gap **2504 ms**, never more than one
  request in flight.
- A hidden tab suspended polling and checked immediately on becoming visible.
- `navigator.onLine = false` kept the last confirmed state, showed the warning
  banner, and fetched the newly paused status immediately on reconnection.
- Aborting every `/api/status` request while paused kept the paused screen
  (degraded, with an explanation) for 8 s and never activated the app.
- A brand-new profile with an unreachable status endpoint stayed on
  "Status Verification Unavailable" and blocked writes, then opened normally
  once the endpoint returned.
- The `/admin.html` panel rejected a wrong token, accepted the real one, and
  paused/resumed both browsers.
- No page errors and no console errors in any client (deliberate
  `net::ERR_*` messages from simulated outages are excluded).

API suite details:

- Public status responses carry `Cache-Control: no-store`, `CDN-Cache-Control:
  no-store`, `Vercel-CDN-Cache-Control: no-store`, `Pragma: no-cache`.
- Missing/wrong admin token → 401 without changing the status; foreign `Origin`
  → 403; `PUT` → 405; invalid state or JSON → 400.
- A pause was written to the Redis record; a **restarted** function process
  (using the `UPSTASH_*` variable names) returned the same paused status, which
  proves persistence across serverless executions.
- With the Redis endpoint down, `GET /api/status` returned **503 with no status
  object** (never a default ACTIVE) and the stored paused status was unchanged.
- 12 bad tokens in a row produced 429 while the status stayed ACTIVE.
- With no storage configured, `readStatus()` throws `status_store_unavailable`.

Visual QA (screenshots reviewed):

- Paused screen at 1440×900 and 390×780: no overflow, message, pause time,
  automatic-resume notice and "checked" time all render correctly.
- "Status Verification Unavailable" screen with retry control.
- "Status check interrupted" warning banner on a running app.
- Admin panel at 1440×900: status pill, revision, storage backend, message and
  pause/resume actions.

Production build:

- `npm run build` completed successfully: **35 files** including `admin.html`
  and `js/remote-status.js`; all local asset references in both HTML pages were
  validated.
- The built `dist/` output was served with the real API handlers and passed the
  browser smoke suite above.

Static-hosting fallback (no `api/` deployed, plain `python3 -m http.server`):
the application opened normally without a gate, `RemoteStatus` reported
`unsupported`, writes were allowed, and the explicit
"Remote status control is not available from this host" banner was shown —
the existing static deployment path is not broken.

Limitations of this run: a real Vercel deployment and a real Upstash database
were not contacted from the test environment; the storage protocol is covered
by the mock REST endpoint. Chromium is the automated browser; Firefox and Safari
use the same standard `fetch`, `sessionStorage` and visibility APIs.
