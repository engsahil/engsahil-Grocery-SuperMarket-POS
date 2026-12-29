# GroceryPOS v1.1.0

A self-contained grocery and supermarket point-of-sale web app with inventory, purchasing, customer/supplier ledgers, returns, cash management, reports, staff roles, and JSON backup/restore. The interface uses the existing Graphite Blue design and has no runtime dependencies. Business data stays in the browser; no backend, database, API, or external service is required.

## Run it

The source can be served directly; no installation is required:

```bash
python3 -m http.server 4173 --bind 0.0.0.0
```

Open `http://localhost:4173` on the same machine. For deployment, use HTTPS as described in [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md). Web Crypto is required for password hashing and is available in secure browser contexts (HTTPS or localhost).

For a production build with Node.js 18 or newer:

```bash
npm run build
```

The dependency-free build script copies the static application to `dist/`, validates local asset references, and writes `dist/build-manifest.json`. `vercel.json` uses this build command and `dist` as its static output directory. No npm packages or environment secrets are required.

## First setup and sign-in

The first visit opens exactly two setup screens:

1. **Welcome → Continue**
2. **Owner Name, Username, Password → Continue**

Setup creates a secure administrator account with PBKDF2-SHA256 hashing, a random per-account salt, and 120,000 iterations. It then returns to the existing **Username / Password** login screen; it does not sign you directly into the app. Business details are entered after login. Setup and login password fields have inside-field eye/eye-off visibility controls.

The application starts with zero demo products and zero sample transactions.

## Included workflows

- POS catalog search, SKU/barcode scanning, cart discounts, tax-inclusive/exclusive calculations, split payments, customer credit, held sales, and printable receipts.
- Product variants, units, images, opening stock, expiry dates, stock movements, adjustments, outbound transfers, and physical counts.
- Purchase orders, partial receiving, supplier payments, purchase returns, and supplier payable tracking.
- Customer credit limits, customer ledgers, balance collection, sale refunds, equal-value exchanges, and sale cancellation safeguards.
- Cash opening/in/out entries, non-cash payment audit entries, shift reconciliation, expenses, reports, and CSV export.
- Administrator/manager/cashier/inventory/custom roles, PBKDF2 password hashing, profile/password management, and local password recovery with current-password confirmation.
- Namespaced browser workspaces, sanitized JSON backups with integrity checksums, merge/replace import, and password-confirmed Clear All Data.

## Business Profile, logo, and dashboard

Open **Business Profile** from the sidebar, the header/sidebar logo, or the dashboard business-logo control. The profile includes store name, address, phone, email, description, website, tax/NTN details, currency, sales tax, and receipt settings.

Logo upload supports browser images including PNG, JPG, WebP, GIF, and SVG. The browser converts, resizes, and compresses the image locally to optimized raster data before storing it; no image service or external dependency is used. The optimized logo appears in the dashboard/header and printable receipts when **Show business logo** is enabled. A single lightweight inline SVG grocery illustration appears on the dashboard; there are no decorative illustrations elsewhere.

## Optional demo data

**Settings → Data & Security → Demo Data Management** starts in a not-loaded state. Only the store owner or an administrator can load demo data, and loading requires explicit confirmation.

The optional dataset contains the 15 requested Pakistani grocery categories, products with SKU/barcode/category/cost/price/stock/unit/minimum-stock/tax/expiry/batch details, suppliers, customers, purchases, sales, payments, expenses, stock movements, and an adjustment. Brand names are established Pakistani/international retail brands; sample contacts use explicit demo labels and `example.com` addresses.

Every generated record carries `demoDatasetId: "pakistani-grocery-demo-v1"`. The panel shows loaded state, record counts, and last-loaded date. Duplicate loading is blocked. **Remove Demo Data** requires administrator confirmation, preserves genuine records, refreshes the current views, and reports the result. Removal is blocked with an explanation when a genuine record references demo data. **Clear All Data** remains a separate, password-confirmed operation.

## Project layout

```text
index.html                 Entry point and script order
package.json               Dependency-free build script
vercel.json                Vercel static deployment configuration
css/styles.css             Responsive design and print rules
js/db.js                   Local persistence, workspaces, auth, backup/import
js/core.js                 Formatting, calculations, CODE128, ledger helpers
js/ui.js                   Icons, password controls, image optimization, modals
js/charts.js               Dependency-free SVG charts
js/kit.js                  Reusable forms and CRUD helpers
js/demo-data.js            Marked, removable Pakistani demo dataset and safety checks
js/app.js                  Two-screen setup, authentication, shell, router, permissions
js/modules/                Feature modules
docs/DEPLOYMENT.md         Deployment and operational notes
scripts/build.mjs          Static production build and asset validation
```

## Important limits

This is an offline-first, browser-local application. Data is stored in the current browser profile under `gpstore_v1_*` keys; it is not synchronized across devices or users. No business records or account credentials are sent to a server. Export regular JSON backups. Browser storage can be cleared by the browser or user, so backups are the recovery mechanism.

The backup checksum detects accidental or modified files; it does not encrypt the backup. Employee password hashes and salts are excluded from exports. Demo data is optional test content, not real customer, supplier, or transaction history.
