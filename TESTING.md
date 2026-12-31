# GroceryPOS v2.0.0 — Verification summary

Test date: **2026-12-31 (UTC)**

## Build and static checks

- JavaScript syntax checks passed for `js/*.js`, `js/modules/*.js`, `server/*.mjs`, `server.mjs`, and `scripts/*.mjs`.
- `git diff --check` passed.
- `npm run build` passed with the dependency-free Node build script. The build produced **28 static files plus `build-manifest.json`**, and all local assets referenced by `index.html` were validated.
- The generated `dist/` directory and runtime data are ignored by Git; QA scripts and browser binaries remain outside the repository.
- Built and no-build static allowlist checks passed: frontend assets and deployment docs were served, while server source, runtime data, dotfiles, and encoded traversal paths were rejected.

## API and workflow verification

Temporary QA harnesses against a clean Node server and a fresh JSON data file passed:

| Suite | Result | Coverage |
|---|---:|---|
| API integration | Passed | Setup, login, safe snapshots, product commit, server-priced POS sale, stale revision rejection, CSRF rejection, password rotation, logout |
| Business workflows | Passed | CRUD, products, purchase/receive/payment, POS/credit/payment, sale refund/cancel, purchase return, expense, cash, settings, export/import |
| Held sales | Passed | Server-priced hold, failed-checkout rollback, atomic held-row replacement, captured prices, stock, cash entries, replay rejection |
| Authorization | Passed | HttpOnly/Strict cookie, unauthenticated rejection, origin/CSRF checks, role denials, manager notification writes, tamper rejection, disabled-session revocation |
| Import safety | Passed | Deep merge, duplicate IDs, owner/staff username collision, staff-role preservation, credential stripping, malformed collection rejection |
| Durability | Passed | Client identity and business/employee records survived a full server restart; revision remained monotonic with login audit writes |
| Transaction hardening | Passed | Concurrent first-run setup created exactly one owner; malformed employee identifiers returned controlled 400 responses; imported-staff activation required a password before login succeeded |
| Account identity | Passed | Typed owner/staff sessions, ambiguous legacy fail-closed behavior, duplicate employee ID rejection, invalid staff role rejection, and owner-ID employee collision received only cashier privileges |

Additional API checks confirmed that malformed backups return controlled 400 responses rather than server crashes and that generic workspace commits cannot inject new held-sale prices. Account and employee writes re-resolve the current session inside their serialized transaction, so queued requests cannot rely on stale role or disabled-state snapshots. New sessions carry an explicit owner/employee account type; ambiguous IDs and non-staff roles fail closed.

## Browser-script verification (jsdom)

The following suites ran against the built application and real API server:

| Suite | Result | Coverage |
|---|---:|---|
| DOM smoke | Passed | Login, shell, server snapshot, zero browser-storage writes, offline lock |
| DOM workflows | Passed | Module rendering and product/customer/supplier/expense/cash/inventory/purchase/receive/POS transactions; zero storage writes |
| POS held/resume | Passed | Hold, resume, checkout, stock deduction, held-row replacement, zero storage writes |
| Migration helper | Passed | On-demand inspection, recursive sanitization, checksum verification, password confirmation, server import, disabled imported staff, unchanged legacy keys, zero storage writes |
| Migration UI | Passed | Settings data tab, detected legacy data, confirmation dialog, server migration, unchanged legacy credentials, zero storage writes |
| Outage/recovery | Passed | Heartbeat lock, no storage fallback, authorized revalidation and shell recovery |

## Real Chromium verification

Real headless **Chromium 158.0.8127.0** was launched through Playwright using an npm-packaged Chromium binary; no Playwright CDN browser download was required. Both real-browser suites passed:

- **Real-browser smoke:** owner login, HttpOnly session cookie not exposed to `document.cookie`, zero browser-storage writes, POS checkout, offline lock, and server recovery.
- **Real-browser migration:** sanitized legacy payload, Settings migration dialog, current-password confirmation, disabled imported staff, unchanged legacy keys, and zero runtime storage writes.

Firefox and Safari were not available in the sandbox, so no Firefox/Safari result is claimed. The Chromium tests used temporary QA dependencies outside the repository; they are not runtime dependencies of GroceryPOS.

## Operational notes

- Tests used isolated usernames and data files under `/tmp`; no real customer or production credentials are included.
- The JSON store was tested with a single Node writer process. Multi-process/shared-storage deployment requires a separate transactional store design.
- Real-browser verification covered Chromium only; responsive layout, printing, and physical payment hardware were not hardware-tested.
