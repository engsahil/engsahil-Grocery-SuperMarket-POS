# GroceryPOS v2.0.0

GroceryPOS is a grocery and supermarket point-of-sale application with inventory, purchasing, customer and supplier ledgers, returns, cash management, reports, staff roles, and JSON backup/restore. Version 2 is **server-authoritative and online-only**: business records and authentication snapshots come from an authorized Node server, not from browser storage.

The interface has no runtime npm dependencies. The server uses Node.js built-in modules and stores its data in an atomically written JSON file.

## Run the online application

Node.js 18 or newer is required.

```bash
npm run build
GROCERYPOS_DATA_FILE=/absolute/path/to/grocerypos.json PORT=4173 npm start
```

Open `http://localhost:4173`. For a shared or production deployment, use HTTPS and a durable data volume as described in [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md).

`npm start` serves the built `dist/` application and the `/api/*` routes from the same origin. Do not serve only `dist/` with a static file server: the application intentionally has no offline fallback and will not work without its API.

The data file is created on first use. For production, choose a persistent volume or durable storage location; a temporary directory such as `/tmp` is suitable only for tests. The JSON store is intended for a single Node writer process. Back up the data file regularly and protect it with appropriate filesystem permissions.

## First setup and sign-in

The first visit opens exactly two setup screens:

1. **Welcome → Continue**
2. **Owner Name, Username, Password → Continue**

Setup creates the owner account with PBKDF2-SHA256 hashing, a random salt, and 120,000 iterations. It returns to the **Username / Password** login screen; signing in creates an HttpOnly, SameSite=Strict server session. Business details are entered after login. Password fields include visibility controls.

The application starts with zero demo products and zero sample transactions.

## Included workflows

- POS catalog search, SKU/barcode scanning, cart discounts, tax-inclusive/exclusive calculations, split payments, customer credit, held sales, and printable receipts.
- Product variants, units, images, opening stock, expiry dates, stock movements, adjustments, outbound transfers, and physical counts.
- Purchase orders, partial receiving, supplier payments, purchase returns, and supplier payable tracking.
- Customer credit limits, customer ledgers, balance collection, sale refunds, equal-value exchanges, and sale cancellation safeguards.
- Cash opening/in/out entries, non-cash payment audit entries, shift reconciliation, expenses, reports, and CSV export.
- Owner, manager, cashier, inventory, and custom roles with server-enforced workflow permissions, profile/password management, and current-password recovery.
- Server snapshots, revision-checked transactions, sanitized JSON backups with integrity checksums, merge/replace import, and password-confirmed Clear All Data.

Prices, costs, tax calculations, stock changes, invoice references, cash entries, and derived balances are calculated or verified by the server. Browser transactions are private drafts until the server accepts the complete revision-checked write.

## Business Profile, logo, and dashboard

Open **Business Profile** from the sidebar, the header/sidebar logo, or the dashboard business-logo control. The profile includes store name, address, phone, email, description, website, tax/NTN details, currency, sales tax, and receipt settings.

Logo upload supports PNG, JPG, WebP, GIF, and SVG. The browser converts, resizes, and compresses the image locally to optimized raster data before sending it to the server; no image service is used. The optimized logo appears in the dashboard/header and printable receipts when **Show business logo** is enabled.

## Optional demo data

**Settings → Data & Security → Demo Data Management** starts in a not-loaded state. Only the store owner or an administrator can load demo data, and loading requires explicit confirmation and a server transaction.

The optional dataset contains clearly marked Pakistani grocery categories, products, suppliers, customers, purchases, sales, payments, expenses, stock movements, and an adjustment. Sample contacts use demo labels and `example.com` addresses.

Every generated record carries `demoDatasetId: "pakistani-grocery-demo-v1"`. The panel shows loaded state, record counts, and last-loaded date. Duplicate loading is blocked. **Remove Demo Data** requires administrator confirmation, preserves genuine records, and is blocked when a genuine record depends on demo data. **Clear All Data** remains a separate, password-confirmed operation.

## Migrating browser-local GroceryPOS v1 data

The explicit migration UI is under **Settings → Data & Security → Existing Browser Data**.

- Legacy `gpstore_v1_*` keys are read only when this inspector or migration action is opened; they are not used as runtime persistence.
- The inspector reports account and record counts without exposing credential values.
- Downloaded migration backups and server imports remove password hashes, salts, passwords, tokens, session fields, and other credential-like fields recursively.
- Migration requires an authorized server session, import permission, the current server password, and confirmation. Replace mode requires a second destructive-action confirmation.
- Merge is the safe default. Replace replaces server business data and should be preceded by a fresh server export.
- Existing server staff retain their server credentials and access rules. Newly imported staff start disabled until an administrator sets a password.
- Legacy browser keys are never silently deleted or rewritten. The application does not write accounts, sessions, or business records to browser storage.

## Project layout

```text
index.html                 Entry point and script order
package.json               Build and Node server commands
server.mjs                 HTTP static/API server and configuration
server/model.mjs           Schema, normalization, and derived balances
server/store.mjs           Durable JSON persistence and transaction rollback
server/app.mjs             Authentication, API, authorization, import/export
server/transition.mjs      Financial and inventory transition validation
css/styles.css             Responsive design and print rules
js/db.js                   Server snapshots, auth facade, and transactions
js/migration.js            On-demand legacy inspection and sanitization
js/core.js                 Formatting, calculations, barcodes, ledger helpers
js/ui.js                   Icons, password controls, images, and modals
js/charts.js               Dependency-free SVG charts
js/kit.js                  Reusable forms and CRUD helpers
js/demo-data.js            Marked, removable Pakistani demo dataset
js/app.js                  Setup, authentication, shell, router, permissions
js/modules/                Feature modules
docs/DEPLOYMENT.md         Deployment and operational notes
scripts/build.mjs          Static production build and asset validation
```

## Important limits

This is not an offline-first application. If the server cannot be validated, protected functionality locks and the last authorized snapshot is cleared from browser memory. Reconnect and revalidate to continue; there is no local business-data fallback.

The backup checksum detects accidental or modified files; it does not encrypt the backup. Employee credentials and session tokens are excluded from exports. The JSON data file contains server-side credential hashes and hashed session tokens, so it must be stored securely and included in durable backups.

Static-only hosting, including the former Vercel static configuration, is not supported because it cannot provide the required API or durable persistence. Use the Node server with persistent storage, or add a separately reviewed durable backend adapter before using a serverless platform.

See [`TESTING.md`](TESTING.md) for the verification results and current browser-test limitations.
