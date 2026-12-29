# GroceryPOS v1.1.0 — Testing summary

Test date: 2026-12-27 (America/Los_Angeles)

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
