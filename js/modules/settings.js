/* ============================================================
   settings.js — Business configuration, backups & safe data reset
   ============================================================ */
(function (global) {
  "use strict";
  const DB = global.DB, Core = global.Core, UI = global.UI;

  function render(root, options) {
    if (!global.Auth.can("settings.view")) { root.innerHTML = UI.emptyState("Access restricted", "Your role cannot view settings.", "shield"); return; }
    const canManage = global.Auth.can("settings.manage");
    const canExport = canManage || global.Auth.can("data.export");
    const canImport = canManage || global.Auth.can("data.import");
    const currentUser = global.Auth.currentUser();
    const demoAdministrator = !!(currentUser && (currentUser.isOwner || currentUser.role === "admin"));
    const businessOnly = !!(options && options.businessOnly);
    let tab = "business";
    let logoDraft = null;
    function q(id) { return root.querySelector(id); }

    function draw() {
      const ws = DB.currentContext().ws;
      const s = ws.settings;
      root.innerHTML = `
        <div class="page-head"><h1>${businessOnly ? "Business Profile" : "Settings"}</h1><div class="spacer"></div><span class="pill slate">GroceryPOS v2.0.0</span></div>
        ${businessOnly ? "" : `<div class="tabs">
          ${settingTab("business", "Business")}${settingTab("currency", "Currency & Tax")}${settingTab("receipt", "Receipt")}${settingTab("operations", "Operations")}${settingTab("notifications", "Notifications")}${settingTab("data", "Data & Security")}
        </div>`}
        <div id="settingsBody">${tab === "business" ? businessHtml(s) : tab === "currency" ? currencyHtml(s) : tab === "receipt" ? receiptHtml(s) : tab === "operations" ? operationsHtml(s) : tab === "notifications" ? notificationsHtml(s) : dataHtml(s)}</div>`;
      root.querySelectorAll("[data-setting-tab]").forEach((b) => b.onclick = () => { tab = b.dataset.settingTab; logoDraft = null; draw(); });
      bindBody();

      function settingTab(id, label) { return `<div class="tab ${tab === id ? "active" : ""}" data-setting-tab="${id}">${label}</div>`; }
      function businessHtml(s) {
        const b = s.business || {};
        return `<div class="panel"><div class="panel-head"><h3>Business Profile</h3><span class="sub">Store identity and contact details</span></div><div class="panel-body">
          <div class="form-grid">
            <div class="field"><label>Business / Store Name <span class="req">*</span></label><input class="input" id="setName" value="${Core.escapeHtml(b.name || "")}"></div>
            <div class="field"><label>Phone</label><input class="input" id="setPhone" value="${Core.escapeHtml(b.phone || "")}"></div>
            <div class="field full"><label>Business Address</label><textarea class="input" id="setAddress" rows="2">${Core.escapeHtml(b.address || "")}</textarea></div>
            <div class="field"><label>Business Email</label><input class="input" type="email" id="setEmail" value="${Core.escapeHtml(b.email || "")}"></div>
            <div class="field"><label>Website</label><input class="input" id="setWebsite" value="${Core.escapeHtml(b.website || "")}" placeholder="https://example.com"></div>
            <div class="field"><label>Tax / NTN ID</label><input class="input" id="setTaxId" value="${Core.escapeHtml(b.taxId || "")}"></div>
            <div class="field"><label>Business Registration / Other Details</label><input class="input" id="setNotes" value="${Core.escapeHtml(b.notes || "")}"></div>
            <div class="field full"><label>Business Description</label><textarea class="input" id="setDescription" rows="3" placeholder="Tell customers about your store">${Core.escapeHtml(b.description || "")}</textarea></div>
          </div>
          <div class="divider"></div>
          <div class="flex center gap-2 wrap"><div class="logo-prev" id="setLogoPrev">${b.logo ? `<img src="${b.logo}" alt="Business logo">` : UI.icon("image", 28)}</div><div><input type="file" id="setLogo" accept="image/*" style="font-size:12px"><div class="help">PNG, JPG, WebP, GIF or SVG · automatically resized and compressed</div></div></div>
          <div class="mt-3">${manageButton("saveBusiness", "save", "Save Business Profile")}</div>
        </div></div>
        <div class="grid cols-2 mt-3">${currencyHtml(s)}${receiptHtml(s)}</div>`;
      }
      function currencyHtml(s) {
        const c = s.currency || {}, t = s.tax || {};
        return `<div class="grid cols-2">
          <div class="panel"><div class="panel-head"><h3>Currency</h3></div><div class="panel-body"><div class="row2">
            <div class="field"><label>Code</label><input class="input" id="setCurrencyCode" value="${Core.escapeHtml(c.code || "PKR")}"></div>
            <div class="field"><label>Symbol</label><input class="input" id="setCurrencySymbol" value="${Core.escapeHtml(c.symbol || "₨")}"></div>
            <div class="field"><label>Position</label><select class="select" id="setCurrencyPos"><option value="before" ${c.position !== "after" ? "selected" : ""}>Before amount</option><option value="after" ${c.position === "after" ? "selected" : ""}>After amount</option></select></div>
            <div class="field"><label>Decimal places</label><select class="select" id="setCurrencyDec"><option value="0" ${Number(c.decimal) === 0 ? "selected" : ""}>0</option><option value="2" ${Number(c.decimal) !== 0 ? "selected" : ""}>2</option></select></div>
          </div>${manageButton("saveCurrency", "save", "Save Currency")}</div></div>
          <div class="panel"><div class="panel-head"><h3>Sales Tax</h3></div><div class="panel-body">
            <label class="checkbox-row mb-2"><span class="switch"><input type="checkbox" id="setTaxEnabled" ${t.enabled ? "checked" : ""}><span class="track"></span></span> Enable tax on sales</label>
            <div class="row2"><div class="field"><label>Tax name</label><input class="input" id="setTaxName" value="${Core.escapeHtml(t.name || "Tax")}"></div><div class="field"><label>Default rate (%)</label><input class="input" type="number" step="0.01" min="0" id="setTaxRate" value="${Core.num(t.defaultRate)}"></div></div>
            <label class="checkbox-row"><span class="switch"><input type="checkbox" id="setTaxInclusive" ${t.inclusive ? "checked" : ""}><span class="track"></span></span> Prices include tax</label>
            <div class="mt-3">${manageButton("saveTax", "save", "Save Tax Settings")}</div>
          </div></div>
        </div>`;
      }
      function receiptHtml(s) {
        const r = s.receipt || {};
        return `<div class="panel"><div class="panel-head"><h3>Receipt Configuration</h3></div><div class="panel-body">
          <div class="field"><label>Receipt header</label><input class="input" id="setReceiptHeader" value="${Core.escapeHtml(r.header || "")}" placeholder="Optional slogan or message"></div>
          <div class="field"><label>Receipt footer</label><input class="input" id="setReceiptFooter" value="${Core.escapeHtml(r.footer || "")}"></div>
          <div class="row2"><div class="field"><label>Paper width (mm)</label><input class="input" type="number" min="58" max="120" id="setReceiptWidth" value="${Core.num(r.width) || 80}"></div><div class="field"><label>Logo on receipt</label><label class="checkbox-row" style="margin-top:10px"><span class="switch"><input type="checkbox" id="setReceiptLogo" ${r.showLogo !== false ? "checked" : ""}><span class="track"></span></span> Show business logo</label></div></div>
          <div class="muted small">Receipts use the store profile above and the actual invoice values. Use Sales → invoice → Print to print a receipt.</div>
          <div class="mt-3">${manageButton("saveReceipt", "save", "Save Receipt Settings")}</div>
        </div></div>`;
      }
      function operationsHtml(s) {
        const inv = s.inventory || {}, bar = s.barcode || {};
        return `<div class="grid cols-2"><div class="panel"><div class="panel-head"><h3>Inventory Rules</h3></div><div class="panel-body">
          <label class="checkbox-row mb-2"><span class="switch"><input type="checkbox" id="setAllowNegative" ${inv.allowNegative ? "checked" : ""}><span class="track"></span></span> Allow negative stock</label>
          <label class="checkbox-row"><span class="switch"><input type="checkbox" id="setTrackExpiry" ${inv.trackExpiry !== false ? "checked" : ""}><span class="track"></span></span> Track product expiry dates</label>
          <div class="mt-3">${manageButton("saveInventory", "save", "Save Inventory Rules")}</div>
        </div></div><div class="panel"><div class="panel-head"><h3>Barcode</h3></div><div class="panel-body"><div class="field"><label>Internal barcode prefix</label><input class="input" id="setBarcodePrefix" value="${Core.escapeHtml(bar.prefix || "200")}"></div><div class="muted small">Prefix is used when generating an internal CODE128 barcode for a new product.</div><div class="mt-3">${manageButton("saveBarcode", "save", "Save Barcode Settings")}</div></div></div></div>`;
      }
      function notificationsHtml(s) {
        const n = s.notifications || {};
        const rows = [["lowStock", "Low-stock alerts"], ["expiring", "Expiring-product alerts"], ["expired", "Expired-product alerts"], ["purchase", "Purchase & receiving alerts"], ["supplierDue", "Supplier balance alerts"], ["customerDue", "Customer credit alerts"], ["salesEvents", "Sales events"]];
        return `<div class="panel"><div class="panel-head"><h3>Notification Preferences</h3></div><div class="panel-body"><div class="perm-grid">${rows.map(([key, label]) => `<label class="checkbox-row"><span class="switch"><input type="checkbox" data-notify="${key}" ${n[key] !== false ? "checked" : ""}><span class="track"></span></span> ${label}</label>`).join("")}</div><div class="mt-3 flex gap-1 wrap">${manageButton("saveNotifications", "save", "Save Preferences")}<button class="btn btn-ghost" id="runChecks">${UI.icon("refresh",15)} Run Stock & Balance Checks</button></div><div class="help mt-2">Checks create notifications only from records currently in this workspace.</div></div></div>`;
      }
      function dataHtml(s) {
        const ws = DB.currentContext().ws;
        const bytes = new Blob([JSON.stringify(ws)]).size;
        const demo = global.DemoData ? global.DemoData.status() : { loaded: false, records: 0 };
        const legacy = global.LegacyMigration ? global.LegacyMigration.inspect() : { available: false, clients: [], workspaces: [] };
        const demoActions = demoAdministrator ? `<div class="flex gap-1 wrap mt-2">
          <button class="btn btn-primary" id="loadDemo" ${demo.loaded ? "disabled" : ""}>${UI.icon("plus",15)} Load Demo Data</button>
          <button class="btn btn-danger" id="removeDemo" ${demo.loaded ? "" : "disabled"}>${UI.icon("trash",15)} Remove Demo Data</button>
        </div>` : '<div class="muted small mt-2">Only the store owner or an administrator can load or remove demo data.</div>';
        return `<div class="panel mb-3" id="demoDataPanel"><div class="panel-head"><h3>Demo Data Management</h3><span class="pill ${demo.loaded ? "green" : "slate"}">${demo.loaded ? "Loaded" : "Not loaded"}</span></div><div class="panel-body">
          <p class="muted">Start with zero sample records. Loading adds a clearly marked, removable Pakistani grocery dataset. It never changes genuine records.</p>
          <div class="kpi-row">
            <div class="kpi"><div class="k-label">Demo records</div><div class="k-val">${demo.records || 0}</div></div>
            <div class="kpi"><div class="k-label">Categories</div><div class="k-val">${demo.categories || 0}</div></div>
            <div class="kpi"><div class="k-label">Products</div><div class="k-val">${demo.products || 0}</div></div>
            <div class="kpi"><div class="k-label">Transactions</div><div class="k-val">${demo.transactions || 0}</div></div>
            <div class="kpi"><div class="k-label">Last loaded</div><div class="k-val" style="font-size:14px">${demo.lastLoaded ? Core.dateTime(demo.lastLoaded) : "Never"}</div></div>
          </div>
          ${demoActions}
          <div class="help mt-2">Breakdown: ${demo.suppliers || 0} suppliers · ${demo.customers || 0} customers · ${demo.sales || 0} sales · ${demo.purchases || 0} purchases · ${demo.payments || 0} payments · ${demo.expenses || 0} expenses · ${demo.movements || 0} movements · ${demo.returns || 0} returns.</div>
          <div class="help mt-2">Remove Demo Data is separate from Clear All Data. Removal is blocked if a genuine record depends on a demo record.</div>
        </div></div>
        <div class="panel mb-3" id="legacyDataPanel"><div class="panel-head"><h3>Existing Browser Data</h3><span class="pill ${legacy.available ? "amber" : "slate"}">${legacy.available ? "Detected" : "None detected"}</span></div><div class="panel-body">
          <p class="muted">If you used the previous browser-local version, its accounts and workspaces can be inspected here. Migration requires your current server password and never deletes the original browser data.</p>
          ${legacy.available ? `<div class="muted small">${legacy.clients.length} legacy account(s) · ${legacy.workspaces.reduce((sum, item) => sum + item.records, 0)} business record(s). Credential hashes are excluded from migration backups.</div>` : `<div class="muted small">No readable gpstore_v1_* data was found in this browser profile.</div>`}
          <div class="flex gap-1 wrap mt-2"><button class="btn btn-ghost" id="downloadLegacy" ${legacy.available && canExport ? "" : "disabled"}>${UI.icon("download",15)} Download Legacy Backup</button><button class="btn btn-primary" id="migrateLegacy" ${legacy.available && canImport ? "" : "disabled"}>${UI.icon("upload",15)} Migrate to Server</button></div>
          <div class="help mt-2">${canExport || canImport ? "Merge is the safe default. Replace is destructive and requires separate confirmation. Existing server staff keep their server credentials; newly imported staff start disabled until an administrator sets a password." : "Your role is read-only for legacy backup and migration actions."}</div>
        </div></div>
        <div class="grid cols-2">
          <div class="panel"><div class="panel-head"><h3>Backup & Restore</h3></div><div class="panel-body">
            <p class="muted">Export the complete workspace as JSON, including a integrity checksum. Password hashes and salts are never included.</p>
            <div class="kpi-row"><div class="kpi"><div class="k-label">Workspace size</div><div class="k-val" style="font-size:16px">${formatBytes(bytes)}</div></div><div class="kpi"><div class="k-label">Schema</div><div class="k-val" style="font-size:16px">v${ws.schemaVersion || 1}</div></div></div>
            ${canExport ? `<button class="btn btn-primary" id="exportData">${UI.icon("download",15)} Export JSON Backup</button>` : '<div class="muted small">Read-only: you do not have data export permission.</div>'}
            <div class="divider"></div>
            <div class="field"><label>Restore from JSON</label><input type="file" id="importFile" accept="application/json,.json" style="font-size:12px" ${canImport ? "" : "disabled"}></div>
            <div class="help">Imports are rejected if the format or checksum is invalid. Choose merge or replace before anything is written.</div>
          </div></div>
          <div class="panel"><div class="panel-head"><h3>Danger Zone</h3></div><div class="panel-body">
            <p class="muted">Clear All Data permanently removes products, categories, suppliers, customers, sales, purchases, returns, expenses, cash entries, stock movements, shifts and notifications. Business settings and staff login profiles are retained.</p>
            <div class="pill red mb-2"> irreversible · password confirmation required</div>
            ${canManage ? `<button class="btn btn-danger" id="clearData">${UI.icon("trash",15)} Clear All Data</button>` : '<div class="muted small">You need Settings management permission for this action.</div>'}
            <div class="divider"></div><div class="muted small">Server-only mode: business data is stored on the authorized server. Export a backup before clearing or moving devices.</div>
          </div></div>
        </div>`;
      }
      function manageButton(id, icon, label) { return canManage ? `<button class="btn btn-primary" id="${id}">${UI.icon(icon,15)} ${label}</button>` : '<div class="muted small">Read-only: you do not have settings management permission.</div>'; }
      function formatBytes(n) { return n < 1024 ? n + " B" : n < 1048576 ? (n / 1024).toFixed(1) + " KB" : (n / 1048576).toFixed(1) + " MB"; }
    }

    function bindBody() {
      if (q("#setLogo")) q("#setLogo").onchange = async (e) => {
        const file = e.target.files[0]; if (!file) return;
        try {
          logoDraft = await UI.optimizeImage(file, { maxSize: 512, maxBytes: 180 * 1024 });
          q("#setLogoPrev").innerHTML = `<img src="${logoDraft}" alt="Business logo preview">`;
          UI.toast("Logo optimized and ready to save.", "success");
        } catch (err) { UI.toast(err.message, "error"); }
      };
      if (q("#saveBusiness")) q("#saveBusiness").onclick = saveBusiness;
      if (q("#saveCurrency")) q("#saveCurrency").onclick = saveCurrency;
      if (q("#saveTax")) q("#saveTax").onclick = saveTax;
      if (q("#saveReceipt")) q("#saveReceipt").onclick = saveReceipt;
      if (q("#saveInventory")) q("#saveInventory").onclick = saveInventory;
      if (q("#saveBarcode")) q("#saveBarcode").onclick = saveBarcode;
      if (q("#saveNotifications")) q("#saveNotifications").onclick = saveNotifications;
      if (q("#runChecks")) q("#runChecks").onclick = runChecks;
      if (q("#exportData")) q("#exportData").onclick = exportData;
      if (q("#importFile")) q("#importFile").onchange = (e) => readImport(e.target.files[0]);
      if (q("#loadDemo")) q("#loadDemo").onclick = loadDemo;
      if (q("#removeDemo")) q("#removeDemo").onclick = removeDemo;
      if (q("#clearData")) q("#clearData").onclick = clearData;
      if (q("#downloadLegacy")) q("#downloadLegacy").onclick = downloadLegacy;
      if (q("#migrateLegacy")) q("#migrateLegacy").onclick = openLegacyMigration;
    }

    async function saveBusiness() {
      if (!canManage) return;
      const current = DB.currentContext().ws.settings.business || {};
      const name = q("#setName").value.trim();
      const email = q("#setEmail").value.trim();
      if (!name) { UI.toast("Store name is required.", "warning"); return; }
      if (email && !Core.validEmail(email)) { UI.toast("Enter a valid business email.", "warning"); return; }
      const business = {
        name, phone: q("#setPhone").value.trim(), address: q("#setAddress").value.trim(), email,
        taxId: q("#setTaxId").value.trim(),
        description: q("#setDescription") ? q("#setDescription").value.trim() : (current.description || ""),
        website: q("#setWebsite") ? q("#setWebsite").value.trim() : (current.website || ""),
        notes: q("#setNotes") ? q("#setNotes").value.trim() : (current.notes || ""),
        logo: logoDraft || current.logo || null,
      };
      await DB.updateProfile(currentUser.isOwner ? { businessName: name, logo: business.logo, business } : { business });
      logoDraft = null;
      if (global.App.refreshBusinessLogos) global.App.refreshBusinessLogos();
      UI.toast("Business profile saved.", "success"); draw();
    }
    async function saveCurrency() {
      if (!canManage) return;
      const value = { code: q("#setCurrencyCode").value.trim().toUpperCase() || "PKR", symbol: q("#setCurrencySymbol").value.trim() || "₨", position: q("#setCurrencyPos").value, decimal: Number(q("#setCurrencyDec").value) };
      await DB.transaction(() => { DB.currentContext().ws.settings.currency = value; }, { intent: "settings" });
      UI.toast("Currency saved.", "success"); draw();
    }
    async function saveTax() {
      if (!canManage) return;
      const value = { enabled: q("#setTaxEnabled").checked, name: q("#setTaxName").value.trim() || "Tax", defaultRate: Math.max(0, Core.num(q("#setTaxRate").value)), inclusive: q("#setTaxInclusive").checked };
      await DB.transaction(() => { DB.currentContext().ws.settings.tax = value; }, { intent: "settings" });
      UI.toast("Tax settings saved.", "success"); draw();
    }
    async function saveReceipt() {
      if (!canManage) return;
      const current = DB.currentContext().ws.settings.receipt;
      const value = Object.assign({}, current, { header: q("#setReceiptHeader").value.trim(), footer: q("#setReceiptFooter").value.trim(), width: Core.num(q("#setReceiptWidth").value) || 80, showLogo: q("#setReceiptLogo").checked });
      await DB.transaction(() => { DB.currentContext().ws.settings.receipt = value; }, { intent: "settings" });
      UI.toast("Receipt settings saved.", "success"); draw();
    }
    async function saveInventory() {
      if (!canManage) return;
      const current = DB.currentContext().ws.settings.inventory;
      const value = Object.assign({}, current, { allowNegative: q("#setAllowNegative").checked, trackExpiry: q("#setTrackExpiry").checked });
      await DB.transaction(() => { DB.currentContext().ws.settings.inventory = value; }, { intent: "settings" });
      UI.toast("Inventory rules saved.", "success"); draw();
    }
    async function saveBarcode() {
      if (!canManage) return;
      const current = DB.currentContext().ws.settings.barcode;
      const value = Object.assign({}, current, { prefix: q("#setBarcodePrefix").value.trim() || "200" });
      await DB.transaction(() => { DB.currentContext().ws.settings.barcode = value; }, { intent: "settings" });
      UI.toast("Barcode settings saved.", "success"); draw();
    }
    async function saveNotifications() {
      if (!canManage) return;
      const current = DB.currentContext().ws.settings.notifications || {};
      const value = { ...current };
      root.querySelectorAll("[data-notify]").forEach((input) => { value[input.dataset.notify] = input.checked; });
      await DB.transaction(() => { DB.currentContext().ws.settings.notifications = value; }, { intent: "settings" });
      UI.toast("Notification preferences saved.", "success"); draw();
    }

    async function runChecks() {
      const n = DB.currentContext().ws.settings.notifications || {};
      let count = 0;
      await DB.transaction(() => {
        DB.listColl("products").filter((p) => p.status !== "archived").forEach((p) => {
          if (n.lowStock !== false && Core.num(p.minStock) > 0 && Core.num(p.stock) <= Core.num(p.minStock)) { DB.notify("lowStock", "Low stock", p.name + " has " + Core.num(p.stock) + " " + (p.unit || "") + " remaining.", "inventory"); count++; }
          if (p.expiryDate && Core.num(p.stock) > 0) {
            const days = Math.round((new Date(p.expiryDate) - Date.now()) / 86400000);
            if (days < 0 && n.expired !== false) { DB.notify("expired", "Expired stock", p.name + " expired on " + Core.date(p.expiryDate) + ".", "inventory"); count++; }
            else if (days <= 30 && n.expiring !== false) { DB.notify("expiring", "Expiry approaching", p.name + " expires in " + days + " day(s).", "inventory"); count++; }
          }
        });
        DB.listColl("purchases").filter((p) => Core.num(p.balance) > 0).forEach((p) => { if (n.supplierDue !== false) { DB.notify("supplierDue", "Supplier balance due", p.ref + " has " + Core.money(p.balance) + " outstanding.", "purchases"); count++; } });
        DB.listColl("sales").filter((s) => Core.num(s.balance) > 0 && (s.type === "credit" || s.status === "credit")).forEach((s) => { if (n.customerDue !== false) { DB.notify("customerDue", "Customer balance due", s.ref + " has " + Core.money(s.balance) + " outstanding.", "sales"); count++; } });
      }, { intent: "notification" });
      UI.toast(count ? count + " notification(s) created from current records." : "No alerts found in current records.", "success"); draw();
    }

    async function exportData() {
      if (!canExport) return;
      try {
        const payload = await DB.exportWorkspace();
        const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = "grocerypos-backup-" + Core.todayISO() + ".json";
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 1500);
        UI.toast("JSON backup exported with integrity checksum.", "success");
      } catch (e) { UI.toast("Export failed: " + e.message, "error"); }
    }

    function readImport(file) {
      if (!file || !canImport) return;
      const reader = new FileReader();
      reader.onload = () => {
        let payload;
        try { payload = JSON.parse(reader.result); } catch (e) { UI.toast("The selected file is not valid JSON.", "error"); return; }
        const check = DB.verifyExport(payload);
        if (!check.ok) { UI.toast(check.error, "error"); return; }
        const m = UI.modal({ title: "Restore JSON Backup", wide: false,
          body: `<p class="muted">The backup passed format and integrity checks. Choose how to apply it.</p><div class="field"><label>Import mode</label><select class="select" id="importMode"><option value="merge">Merge — add missing records, keep existing records</option><option value="replace">Replace — replace all business data in this workspace</option></select></div><div class="pill amber">Replace is destructive. Export a backup first.</div>`,
          foot: `<button class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="importConfirm">${UI.icon("upload",15)} Import</button>` });
        m.body.querySelector("#importConfirm").onclick = async () => {
          const mode = m.body.querySelector("#importMode").value;
          if (mode === "replace") {
            const ok = await UI.confirm({ title: "Replace Workspace Data", message: "This replaces the current workspace business data with the backup. This cannot be undone.", danger: true, confirmText: "Replace Data" });
            if (!ok) return;
          }
          try { await DB.importWorkspace(payload, mode); m.close(); UI.toast("Backup imported successfully.", "success"); draw(); }
          catch (e) { UI.toast("Import failed: " + e.message, "error"); }
        };
      };
      reader.onerror = () => UI.toast("Could not read the selected file.", "error");
      reader.readAsText(file);
    }

    function legacyChoices(info) {
      return info.clients.map((client) => `<option value="${Core.escapeHtml(client.id)}">${Core.escapeHtml(client.businessName || client.email || client.id)} (${Core.escapeHtml(client.id)})</option>`).join("");
    }
    function downloadLegacy() {
      if (!canExport) { UI.toast("Your role does not allow legacy backup export.", "error"); return; }
      const info = global.LegacyMigration.inspect();
      if (!info.available) { UI.toast("No readable legacy browser data was found.", "warning"); return; }
      const download = (clientId) => {
        try { global.LegacyMigration.download(clientId); UI.toast("Sanitized legacy backup downloaded. Original browser data was not changed.", "success"); }
        catch (error) { UI.toast(error.message, "error"); }
      };
      if (info.clients.length === 1) { download(info.clients[0].id); return; }
      const m = UI.modal({ title: "Download Legacy Backup", wide: false,
        body: `<div class="field"><label>Legacy account</label><select class="select" id="legacyDownloadClient">${legacyChoices(info)}</select></div>`,
        foot: `<button class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="legacyDownloadConfirm">Download</button>` });
      m.body.querySelector("#legacyDownloadConfirm").onclick = () => { download(m.body.querySelector("#legacyDownloadClient").value); m.close(); };
    }
    function openLegacyMigration() {
      if (!canImport) { UI.toast("Your role does not allow legacy data migration.", "error"); return; }
      const info = global.LegacyMigration.inspect();
      if (!info.available) { UI.toast("No readable legacy browser data was found.", "warning"); return; }
      const m = UI.modal({ title: "Migrate Legacy Browser Data", wide: false,
        body: `<p class="muted">Choose the legacy account and import mode. The current server account and password are required. Original browser keys are left untouched.</p>
          <div class="field"><label>Legacy account</label><select class="select" id="legacyMigrateClient">${legacyChoices(info)}</select></div>
          <div class="field"><label>Import mode</label><select class="select" id="legacyMigrateMode"><option value="merge">Merge — keep existing server records</option><option value="replace">Replace — replace server business data</option></select></div>
          <div class="field"><label>Current server password</label><input class="input" type="password" id="legacyMigratePassword" autocomplete="current-password"></div>
          <div class="pill amber">New imported staff start disabled. Download a backup before replacing data.</div>`,
        foot: `<button class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="legacyMigrateConfirm">${UI.icon("upload",15)} Migrate</button>` });
      m.body.querySelector("#legacyMigrateConfirm").onclick = async () => {
        const clientId = m.body.querySelector("#legacyMigrateClient").value;
        const mode = m.body.querySelector("#legacyMigrateMode").value;
        const password = m.body.querySelector("#legacyMigratePassword").value;
        if (!password) { UI.toast("Enter your current server password.", "warning"); return; }
        if (mode === "replace") {
          const confirmed = await UI.confirm({ title: "Replace Server Data?", message: "This replaces current server business data with the selected legacy workspace. A fresh server backup is strongly recommended.", danger: true, confirmText: "Replace Data" });
          if (!confirmed) return;
        }
        try {
          await global.LegacyMigration.migrate(clientId, mode, password);
          m.close(); UI.toast("Legacy data migrated to the server. Original browser data was left unchanged.", "success"); draw();
        } catch (error) { UI.toast("Migration failed: " + error.message, "error"); }
      };
    }

    async function loadDemo() {
      if (!demoAdministrator) { UI.toast("Only an administrator can load demo data.", "error"); return; }
      const current = global.DemoData.status();
      if (current.loaded) { UI.toast("Demo data is already loaded. Remove it before loading it again.", "warning"); draw(); return; }
      const confirmed = await UI.confirm({
        title: "Load Demo Data?",
        message: "This adds clearly marked Pakistani grocery categories, products, suppliers, customers, sales, purchases, payments, expenses and stock movements. Your genuine records are preserved. This action cannot be undone until demo records are removed.",
        confirmText: "Load Demo Data",
      });
      if (!confirmed) return;
      try {
        const result = await DB.transaction(() => global.DemoData.load(), { intent: "demo" });
        if (global.App.refreshNav) global.App.refreshNav();
        UI.toast("Demo data loaded successfully: " + result.records + " records.", "success");
        draw();
      } catch (error) {
        UI.toast(error.message, "error");
        draw();
      }
    }

    async function removeDemo() {
      if (!demoAdministrator) { UI.toast("Only an administrator can remove demo data.", "error"); return; }
      const current = global.DemoData.status();
      if (!current.loaded) { UI.toast("No demo data is loaded.", "warning"); draw(); return; }
      const confirmed = await UI.confirm({
        title: "Remove Demo Data?",
        message: "Remove only the marked demo records (" + current.records + " total). Genuine products, customers, suppliers and transactions will be preserved. Clear All Data remains a separate operation.",
        confirmText: "Remove Demo Data", danger: true,
      });
      if (!confirmed) return;
      let result;
      try { result = await DB.transaction(() => global.DemoData.remove(), { intent: "demo" }); }
      catch (error) { UI.toast("Demo removal failed: " + error.message, "error"); draw(); return; }
      if (!result.ok) {
        const conflicts = result.conflicts || [];
        UI.modal({ title: "Demo Removal Blocked", wide: true,
          body: `<div class="pill red mb-2">Genuine dependencies must be resolved first</div><p class="muted">No records were removed. The following genuine records reference demo data: ${Core.escapeHtml(conflicts.slice(0, 12).map((c) => c.collection + " " + c.id + " → " + c.reference).join(", "))}${conflicts.length > 12 ? ", …" : ""}</p>`,
          foot: `<button class="btn btn-primary" data-close>Close</button>` });
        return;
      }
      if (global.App.refreshNav) global.App.refreshNav();
      UI.toast("Demo data removed successfully. Genuine records were preserved.", "success");
      draw();
    }

    async function clearData() {
      if (!canManage) return;
      const m = UI.modal({ title: "Clear All Data — Confirmation Required", wide: false,
        body: `<div class="pill red mb-2">This action is irreversible</div><p class="muted">All business records will be permanently deleted. Settings and staff login profiles are retained. Export a JSON backup first if you may need this data later.</p><div class="field"><label>Your password</label><input class="input" type="password" id="clearPassword" autocomplete="current-password"></div><div class="field"><label>Type CLEAR to confirm</label><input class="input" id="clearPhrase" placeholder="CLEAR"></div>`,
        foot: `<button class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-danger" id="clearConfirm">${UI.icon("trash",15)} Clear All Data</button>` });
      m.body.querySelector("#clearConfirm").onclick = async () => {
        const password = m.body.querySelector("#clearPassword").value;
        const phrase = m.body.querySelector("#clearPhrase").value.trim();
        if (phrase !== "CLEAR") { UI.toast("Type CLEAR exactly to confirm.", "warning"); return; }
        await DB.clearAllData(password);
        m.close(); UI.toast("All business data cleared.", "success"); global.App.go("dashboard");
      };
    }

    draw();
  }

  global.App.register({ id: "settings", title: "Settings", icon: "settings", roles: ["settings.view"], render });
  global.App.register({ id: "business-profile", title: "Business Profile", icon: "store", roles: ["settings.view"], render: (root) => render(root, { businessOnly: true }) });
})(window);
