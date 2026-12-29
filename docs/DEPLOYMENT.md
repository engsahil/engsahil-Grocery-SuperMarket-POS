# GroceryPOS deployment and operations guide

GroceryPOS v1.1.0 is a static, offline-first web application. It has no database server, CDN, or third-party runtime dependency. The browser stores each business workspace in `localStorage`; the only server-side state is an optional remote pause/resume flag served by two lightweight Vercel functions in `api/`.

## 1. Choose a deployment method

### Local or LAN preview

From the folder containing `index.html`:

```bash
python3 -m http.server 4173 --bind 0.0.0.0
```

Then open `http://localhost:4173` on the computer running the server. Other devices on the network can use the server's LAN address, for example `http://192.168.1.20:4173`.

Use HTTPS rather than plain HTTP for a shared or production deployment. Web Crypto, used for PBKDF2 password hashing, requires a secure context in supported browsers; `localhost` is normally treated as secure, while a plain-HTTP LAN address may not be.

### Production build

With Node.js 18 or newer, run:

```bash
npm run build
```

The build uses only Node built-in modules. It copies `index.html`, `admin.html`, `css/`, `js/`, `docs/`, and `README.md` to `dist/`, checks every local asset referenced by both HTML pages, and writes a file manifest. QA screenshots, backups, CSV exports, caches, dependencies, and temporary files are not build inputs.

### Static hosting and Vercel

Upload the contents of `dist/` to a static HTTPS host. For Vercel, the included `vercel.json` runs `npm run build` and publishes `dist/`, and the `api/` folder in the project root is deployed automatically as serverless functions for remote pause/resume. The source folder can also be uploaded directly to hosts that serve static files without a build step — in that case pause/resume is unavailable and clients show a clear local-only banner.

A typical production structure is:

```text
your-site/
  index.html
  README.md
  build-manifest.json
  css/styles.css
  js/...
  docs/DEPLOYMENT.md
```

If the app is hosted under a subpath, keep all relative asset paths and serve the whole folder at that subpath. Avoid changing the document's origin after users have created data: browser storage is isolated by protocol, host, and port.

### Remote pause / resume (one-time setup)

The deployed app exposes `GET /api/status` and a token-protected
`POST /api/admin/status`, and adds a control panel at `/admin.html`.
Complete these steps once:

1. Attach **Vercel KV / Upstash for Redis** to the project (one key is used).
   The integration supplies `KV_REST_API_URL` and `KV_REST_API_TOKEN`
   (`UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` also work).
2. Add `REMOTE_STATUS_ADMIN_TOKEN` with a long random value
   (`openssl rand -hex 32`) in Project → Settings → Environment Variables.
3. Redeploy once to load the variables.

After that, pause and resume from `https://<your-deployment>/admin.html`.
Status changes are stored in Redis, so they take effect immediately for every
open browser and survive deployments. **Environment variables are never the
live switch** — changing them would require a redeploy.

Full details, API reference, network-failure behaviour and troubleshooting:
[`REMOTE-STATUS.md`](REMOTE-STATUS.md).

## 2. First setup

1. Open the deployed site in a current Chromium, Firefox, or Safari browser.
2. On **Welcome**, choose **Continue**.
3. Enter only **Owner Name**, **Username**, and **Password** on the second screen, then choose **Continue**.
4. Sign in with the administrator username and password on the login screen.
5. Open **Business Profile** to add the store name, contact details, description, currency, tax, receipt settings, and an optimized logo.
6. Add products, categories, suppliers, and customers before entering transactions.

Setup does not request business details and does not sign the owner directly into the app. No demo records are inserted automatically. Test records created during QA are not part of this application or its source ZIP.

## 3. Optional demo data

Open **Settings → Data & Security → Demo Data Management**. The initial state is **Not loaded**. Only the owner or an administrator can use **Load Demo Data**, and a confirmation dialog is required.

The dataset uses the 15 requested Pakistani grocery categories and clearly marked sample records. Products include SKU/barcode, category, cost/price, stock, unit, minimum stock, tax, expiry, and batch details. Suppliers, customers, purchases, sales, payments, expenses, movements, and adjustments use realistic sample values and the application's own ledger calculations. Sample contacts contain demo labels and `example.com` addresses; they are not genuine accounts.

The panel displays loaded state, record counts, and last-loaded date. Duplicate loading is blocked. **Remove Demo Data** requires confirmation and removes only records marked with the demo dataset identifier. Genuine records are preserved. If a genuine record depends on a demo record, removal is blocked and an explanation is shown instead of deleting data. **Remove Demo Data** and **Clear All Data** are separate operations. Clear All Data also removes stale demo metadata.

## 4. Storage and recovery

### What is stored locally

Data is namespaced under browser `localStorage` keys beginning with:

- `gpstore_v1_clients` — local account metadata and password verification data.
- `gpstore_v1_session` — the current browser session.
- `gpstore_v1_ws_<clientId>` — one business workspace, including its records and settings.

Clearing site data, using a private window, changing browsers, or using another device does not migrate this data. Browser storage is not a substitute for an external backup.

### Export a backup

Open **Settings → Data & Security → Export JSON Backup**. Keep the downloaded JSON file in a safe location. A backup contains business settings and workspace records, including any marked demo records, but employee password hashes and salts are removed.

The backup includes an `fnv1a32` integrity checksum. The checksum detects accidental damage or modification; it is not encryption and does not replace access control. The exported file can contain sensitive business and customer information, so store it securely.

### Restore a backup

Choose **Restore from JSON**, select the file, and then choose **merge** or **replace** before confirming.

- **Merge** adds records with IDs that are not already present. Existing records are not overwritten.
- **Replace** replaces the business workspace with the backup contents. Current employee credentials are preserved by matching employee IDs where possible; the local owner account is not replaced by backup client metadata.

Invalid formats, unknown workspace sections, invalid collections, or checksum mismatches are rejected before a write. Make a fresh export before replacing data.

### Clear All Data

**Settings → Data & Security → Clear All Data** requires the current owner password and a confirmation phrase. It removes business records while retaining business settings and staff login profiles. Export a backup first; this operation cannot be undone from the app.

## 5. Accounts and permissions

The application supports a local administrator account and staff employee profiles with administrator, manager, cashier, inventory, or custom roles. Passwords are hashed with PBKDF2-SHA256, a random per-account salt, and 120,000 iterations.

This is local account management, not a server identity system:

- Accounts and sessions are available only in the browser where they were created.
- There is no email delivery, identity provider, remote password reset, or cloud synchronization.
- Password recovery requires the current password. It does not claim to verify email ownership.
- A staff member must not share a device or browser profile with another user if separate audit identity matters.

For a real multi-device or multi-user deployment, a server-backed identity and database layer must be added; changing only the hosting provider will not provide that.

## 6. Payments, cash, and accounting

Cash, card, bank, and wallet options are manual ledger classifications. The app does not connect to a payment processor, bank, cash drawer, tax authority, or accounting platform.

Physical-cash reports include entries whose method is cash (or missing on older records). Card, bank, and wallet entries remain available for audit but do not change the calculated physical drawer position. Reconcile shifts with an actual counted amount and review any difference before relying on the totals.

Sale returns can reduce an outstanding balance and refund the previously paid remainder. Equal-value exchanges require replacement items whose value matches the returned items and create a paid replacement invoice. Cancellation is blocked after a return to prevent duplicate stock or payment reversals.

Reports are operational summaries, not certified financial, tax, or audit reports. Confirm rounding, tax treatment, and accounting requirements with your accountant or tax advisor.

## 7. Printing, logos, and barcodes

- Use the receipt or report print button and choose your printer or PDF destination in the browser print dialog.
- Print layout and paper size depend on the browser and printer driver.
- Business logo uploads support browser images including PNG, JPG, WebP, GIF, and SVG. Uploads are converted, resized, and compressed locally to optimized raster data; the logo appears on the dashboard and printable receipts when enabled.
- The dashboard contains one lightweight inline grocery illustration and makes no external artwork requests.
- Product and invoice barcodes use an embedded CODE128 encoder; no external barcode service is needed.
- A USB/Bluetooth scanner that acts as a keyboard can be used by focusing the POS search field and scanning a barcode followed by Enter.

## 8. Security and operational checklist

Before using the app for a live store:

1. Deploy over HTTPS from a trusted source.
2. Use a unique administrator password and review staff roles.
3. Disable or remove staff access when it is no longer needed.
4. Export backups regularly and test restoring one in a separate browser profile.
5. Keep the browser and operating system updated.
6. Do not store sensitive credentials in exported backups, environment files, or source archives.
7. Keep `REMOTE_STATUS_ADMIN_TOKEN` server-side only, use a long random value, and rotate it if it is ever exposed. The control panel keeps it in the tab's session storage only.
8. Test a small set of sales, payments, returns, and reports before processing a full day.
9. For production accounting or multi-user access, add appropriate server-side controls and database infrastructure.

## 9. Version

GroceryPOS **v1.1.0**. The application is self-contained and can be run directly from the source files after extracting them and serving them over HTTP or HTTPS, or deployed from the verified `dist/` build.
