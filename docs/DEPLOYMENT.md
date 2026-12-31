# GroceryPOS deployment and operations guide

GroceryPOS v2.0.0 is an **online-only, server-authoritative** application. The browser receives authorized snapshots from a Node API; it does not persist accounts, sessions, or business records in `localStorage`, `sessionStorage`, IndexedDB, or a service worker.

## 1. Requirements and deployment choice

- Node.js 18 or newer.
- A same-origin HTTP server for both the frontend and `/api/*` routes.
- HTTPS for production use and Secure session cookies.
- Durable storage for the server data file (or a separately implemented durable store adapter).
- A single Node writer process for the included JSON store. Multiple writers require a shared transactional store; do not run independent JSON-store processes against one file.

The included server is intended for self-hosting, a VPS, a container with a persistent volume, or another Node host that supports long-lived processes. **Static-only hosting is not supported.** In particular, the former Vercel static configuration was removed because Vercel static output cannot provide the required API, HttpOnly sessions, or durable persistence. Do not upload only `dist/` to a static host.

## 2. Local or LAN preview

From the repository root:

```bash
npm run build
GROCERYPOS_DATA_FILE="$PWD/data/grocerypos.json" PORT=4173 npm start
```

Open `http://localhost:4173`. Other devices can use the host's LAN address, but plain HTTP is appropriate only for a trusted development network. Use HTTPS for shared or production use.

`npm start` serves `dist/` and the API. If `dist/index.html` is absent, the server has a restricted no-build frontend fallback for `index.html`, `css/`, `js/`, and `docs/`; it never serves server source, runtime data, dotfiles, or other repository files. Building first is recommended.

A Python or other static HTTP server is not a substitute: it cannot handle login, snapshots, transactions, or backup APIs.

## 3. Production build and process configuration

```bash
npm run build
GROCERYPOS_DATA_FILE=/var/lib/grocerypos/grocerypos.json \
PORT=4173 HOST=0.0.0.0 npm start
```

Configuration:

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `4173` | HTTP listening port |
| `HOST` | `0.0.0.0` | Listening interface; use a specific interface behind a firewall if desired |
| `GROCERYPOS_DATA_FILE` | `data/grocerypos.json` | Durable JSON data location |
| `GROCERYPOS_SECURE_COOKIE` | `false` | Set to `true` when HTTPS terminates at the app and forwarded-proto detection is not available |

The data directory is ignored by Git. Create it with restrictive permissions and include it in the host's durable backup policy. The JSON file contains business data, password hashes, and hashed session tokens; it is more sensitive than an exported business backup.

For a reverse proxy, preserve the original `Host` and `Origin` headers and forward cookies and the `X-GroceryPOS-Request` header. The API rejects cross-origin mutations and mutations without that same-origin request header. Configure HTTPS at the proxy or app; do not disable cookie security merely to make a proxy work.

## 4. First setup

1. Open the deployed site in a current browser.
2. On **Welcome**, choose **Continue**.
3. Enter **Owner Name**, **Username**, and **Password**, then choose **Continue**.
4. Sign in with the owner username and password.
5. Open **Business Profile** to add the store name, contact details, currency, tax, receipt settings, and logo.
6. Add categories, products, suppliers, and customers before entering transactions.

Setup is available only while no owner account exists. It does not insert demo records or sign the owner in automatically.

## 5. Optional demo data

Open **Settings → Data & Security → Demo Data Management**. Only the owner or an administrator can load or remove the marked Pakistani grocery dataset, and both actions require confirmation and a server transaction.

The panel displays loaded state, record counts, and last-loaded date. Duplicate loading is blocked. **Remove Demo Data** preserves genuine records and is blocked when a genuine record depends on demo data. **Remove Demo Data** and **Clear All Data** are separate operations. Clear All Data also removes stale demo metadata.

## 6. Server storage, snapshots, and recovery

### Authorized snapshots

After login, the browser keeps the latest authorized snapshot in memory only. Every protected operation requires a valid server session. Workspace writes include a base revision; a stale revision is rejected rather than overwriting another session's changes. If the server or session cannot be validated, the UI locks and clears the in-memory snapshot. There is no offline queue or browser-data fallback.

The session cookie is `HttpOnly` and `SameSite=Strict`; the server stores only a SHA-256 hash of the session token. Sessions expire after eight hours. Passwords are verified and hashed on the server with PBKDF2-SHA256, random salts, and 120,000 iterations.

### Export a backup

Open **Settings → Data & Security → Export JSON Backup**. Users need export permission or settings-management permission. The file contains business settings and workspace records, including marked demo records, but credential-like fields and session material are removed.

The backup includes an `fnv1a32` integrity checksum. The checksum detects accidental damage or modification; it is not encryption and does not replace access control. Store exported files securely because they can contain sensitive customer and business information.

For full disaster recovery, also back up the durable server data file securely. An exported workspace backup does not contain server account credentials or active sessions.

### Restore a backup

Choose **Restore from JSON**, select a file, and choose **merge** or **replace** before confirming. Import requires import permission or settings-management permission.

- **Merge** recursively merges settings, adds records whose IDs are not already present, and does not overwrite existing records. Duplicate IDs within an import are also skipped.
- **Replace** replaces the business workspace with the backup contents. A fresh server export is strongly recommended first.
- Existing staff keep their server usernames, roles, permissions, disabled state, and credentials. Newly imported staff start disabled until an administrator sets a password. Role and access changes must use the employee-management API.
- Invalid formats, unknown sections, malformed collections, or checksum mismatches are rejected before a write.

### Clear All Data

**Settings → Data & Security → Clear All Data** requires settings-management permission, the current authenticated user's password, and the phrase `CLEAR`. It removes business records while retaining business settings and staff login profiles. Export a backup first; this operation cannot be undone from the app.

### Legacy browser-data migration

Use **Settings → Data & Security → Existing Browser Data** to inspect old `gpstore_v1_*` data on demand. Migration requires an authorized server session, import permission, the current server password, and confirmation. Credential fields are sanitized before download or import. Merge is the safe default; Replace requires additional confirmation.

The original legacy browser keys are not silently deleted or rewritten. Newly imported staff start disabled. See the README migration section for the complete contract.

## 7. Accounts and permissions

The server supports owner, manager, cashier, inventory, and custom roles. Permissions are checked again on every protected API operation; hiding a button is not the security boundary. Disabling or removing a staff account revokes that user's sessions.

Password recovery requires the current password and does not claim to verify email ownership. There is no email delivery, identity provider, password-reset service, or cloud synchronization. Use individual staff accounts rather than sharing a device identity when audit attribution matters.

## 8. Payments, cash, and accounting

Cash, card, bank, and wallet options are manual ledger classifications. The app does not connect to a payment processor, bank, cash drawer, tax authority, or accounting platform.

Physical-cash reports include entries whose method is cash (or missing on older records). Card, bank, and wallet entries remain available for audit but do not change the calculated physical drawer position. Reconcile shifts with an actual counted amount and review differences before relying on totals.

Sale returns can reduce an outstanding balance and refund the previously paid remainder. Equal-value exchanges require replacement items whose value matches the returned items and create a paid replacement invoice. Cancellation is blocked after a return to prevent duplicate stock or payment reversals.

Reports are operational summaries, not certified financial, tax, or audit reports. Confirm rounding, tax treatment, and accounting requirements with an accountant or tax advisor.

## 9. Printing, logos, and barcodes

- Use the receipt or report print button and choose a printer or PDF destination in the browser print dialog.
- Print layout and paper size depend on the browser and printer driver.
- Logo uploads are converted, resized, and compressed locally before being sent to the server.
- Product and invoice barcodes use an embedded CODE128 encoder; no external barcode service is needed.
- A USB/Bluetooth scanner that acts as a keyboard can be used by focusing the POS search field and scanning a barcode followed by Enter.

## 10. Security and operational checklist

Before using the app for a live store:

1. Deploy the Node app over HTTPS from a trusted source.
2. Use a unique owner password and review staff roles.
3. Disable or remove staff access when it is no longer needed.
4. Keep the durable data file and exported backups in secure, tested backup routines.
5. Test a restore and a server restart before relying on the deployment.
6. Keep Node, the host, the reverse proxy, and browsers updated.
7. Do not store credentials in source archives, public data directories, or exported backups.
8. Test sales, payments, returns, reports, migration, and an outage/recovery cycle before processing a full day.
9. Use one JSON-store writer process; do not scale independent writers against the same file.

## 11. Version and verification

GroceryPOS **v2.0.0**. See [`../TESTING.md`](../TESTING.md) for the checks actually run in this workspace, including the distinction between jsdom tests and real-browser verification.
