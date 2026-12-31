/* ============================================================
   inventory.js — Stock control, adjustments, transfers, valuation
   ============================================================ */
(function (global) {
  "use strict";
  const DB = global.DB, Core = global.Core, UI = global.UI, Kit = global.Kit;

  function render(root) {
    if (!global.Auth.can("inventory.manage")) { root.innerHTML = UI.emptyState("Access restricted", "You cannot access inventory.", "shield"); return; }
    let tab = "stock";
    function draw() {
      const products = DB.listColl("products").filter((p) => p.status !== "archived");
      const valuation = Core.Calc.inventoryValuation(products);
      const movements = DB.listColl("stockMovements").sort((a, b) => new Date(b.date) - new Date(a.date));
      const low = products.filter((p) => Core.num(p.stock) <= Core.num(p.minStock) && Core.num(p.minStock) > 0);
      const expired = products.filter((p) => p.expiryDate && new Date(p.expiryDate) < new Date() && Core.num(p.stock) > 0);
      const expiring = products.filter((p) => p.expiryDate && new Date(p.expiryDate) >= new Date() && (new Date(p.expiryDate) - Date.now()) / 86400000 <= 30 && Core.num(p.stock) > 0);

      root.innerHTML = `
        <div class="page-head"><h1>Inventory</h1><div class="spacer"></div>
          <button class="btn btn-ghost" id="adjBtn">${UI.icon("edit",15)} Stock Adjustment</button>
          <button class="btn btn-ghost" id="trfBtn">${UI.icon("truck",15)} Stock Out / Transfer</button>
          <button class="btn btn-primary" id="countBtn">${UI.icon("scan",15)} Physical Count</button>
        </div>
        <div class="kpi-row">
          <div class="kpi"><div class="k-label">Total Items</div><div class="k-val">${products.length}</div></div>
          <div class="kpi"><div class="k-label">Inventory Value</div><div class="k-val">${Core.money(valuation)}</div></div>
          <div class="kpi"><div class="k-label">Low Stock</div><div class="k-val" style="color:var(--warning)">${low.length}</div></div>
          <div class="kpi"><div class="k-label">Expiring ≤30d</div><div class="k-val" style="color:var(--warning)">${expiring.length}</div></div>
          <div class="kpi"><div class="k-label">Expired</div><div class="k-val" style="color:var(--danger)">${expired.length}</div></div>
        </div>
        <div class="tabs">
          <div class="tab ${tab==="stock"?"active":""}" data-tab="stock">Stock Levels</div>
          <div class="tab ${tab==="movements"?"active":""}" data-tab="movements">Movement History</div>
          <div class="tab ${tab==="expiry"?"active":""}" data-tab="expiry">Expiry Tracking</div>
          <div class="tab ${tab==="reconcile"?"active":""}" data-tab="reconcile">Reconciliation</div>
        </div>
        <div id="invBody"></div>`;

      root.querySelectorAll("[data-tab]").forEach((t) => t.onclick = () => { tab = t.dataset.tab; draw(); });
      root.querySelector("#adjBtn").onclick = () => adjacency();
      root.querySelector("#trfBtn").onclick = () => transfer();
      root.querySelector("#countBtn").onclick = () => physicalCount();

      const body = root.querySelector("#invBody");
      if (tab === "stock") body.innerHTML = stockTable(products);
      if (tab === "movements") body.innerHTML = movementsTable(movements.slice(0, 200));
      if (tab === "expiry") body.innerHTML = expiryTable(products.filter((p)=>p.expiryDate || Core.num(p.stock)>0));
      if (tab === "reconcile") body.innerHTML = reconcileTable(products);
    }

    function stockTable(products) {
      return UI.table(
        [{t:"Product"},{t:"SKU"},{t:"Unit",cls:"t-right"},{t:"Current",cls:"t-right"},{t:"Min",cls:"t-right"},{t:"Value",cls:"t-right"},{t:"Status"}],
        products.map((p) => {
          const low = Core.num(p.stock) <= Core.num(p.minStock) && Core.num(p.minStock) > 0;
          const out = Core.num(p.stock) <= 0;
          return `<tr><td class="bold">${Core.escapeHtml(p.name)}</td><td class="mono">${Core.escapeHtml(p.sku||"")}</td><td class="t-right">${Core.escapeHtml(p.unit||"")}</td><td class="t-right">${Core.num(p.stock)}</td><td class="t-right muted">${Core.num(p.minStock)}</td><td class="t-right">${Core.money(Core.num(p.cost)*Core.num(p.stock))}</td><td>${out?'<span class="pill red">Out</span>':low?'<span class="pill amber">Low</span>':'<span class="pill green">OK</span>'}</td></tr>`;
        }).join("")
      );
    }
    function movementsTable(list) {
      if (!list.length) return UI.emptyState("No movements", "Stock changes will appear here.", "inventory");
      return UI.table(
        [{t:"Date"},{t:"Product"},{t:"Type"},{t:"Qty",cls:"t-right"},{t:"Reason"},{t:"By"}],
        list.map((m) => `<tr><td>${Core.dateTime(m.date)}</td><td>${Core.escapeHtml(m.productName||"")}</td><td>${typePill(m.type)}</td><td class="t-right bold" style="color:${Core.num(m.qty)<0?'var(--danger)':'var(--success)'}">${Core.num(m.qty)>0?'+':''}${Core.num(m.qty)}</td><td class="muted">${Core.escapeHtml(m.reason||"")}</td><td class="muted small">${Core.escapeHtml(m.by||"")}</td></tr>`).join("")
      );
    }
    function expiryTable(list) {
      const rows = list.filter((p) => p.expiryDate || Core.num(p.stock) > 0).sort((a,b)=> new Date(a.expiryDate||9e12)-new Date(b.expiryDate||9e12));
      if (!rows.length) return UI.emptyState("No products", "Add products to track expiry.", "box");
      return UI.table(
        [{t:"Product"},{t:"Stock",cls:"t-right"},{t:"Expiry"},{t:"Status"}],
        rows.map((p) => {
          const exp = p.expiryDate ? new Date(p.expiryDate) : null;
          const days = exp ? Math.round((exp - Date.now())/86400000) : null;
          let pill = '<span class="pill green">—</span>';
          if (exp) { if (days < 0) pill = '<span class="pill red">Expired</span>'; else if (days <= 30) pill = `<span class="pill amber">${days}d left</span>`; }
          return `<tr><td class="bold">${Core.escapeHtml(p.name)}</td><td class="t-right">${Core.num(p.stock)} ${Core.escapeHtml(p.unit||"")}</td><td>${exp?Core.date(exp):'—'}</td><td>${pill}</td></tr>`;
        }).join("")
      );
    }
    function reconcileTable(products) {
      const diff = products.filter((p) => Core.num(p.stock) < 0 && !DB.currentContext().ws.settings.inventory.allowNegative);
      return `<div class="panel"><div class="panel-head"><h3>Stock Reconciliation</h3></div><div class="panel-body">
        <p class="muted">Reconciliation compares system stock against physical counts. Use <b>Physical Count</b> to record a real count; the difference is logged as an adjustment.</p>
        ${diff.length?`<div class="pill red mb-1">${diff.length} items are below zero (negative not allowed).</div>`:`<div class="pill green">All stock levels are valid.</div>`}
        </div></div>`;
    }
    function typePill(t) {
      const map = { sale:"blue", purchase:"green", adjustment:"slate", damage:"red", expiry:"red", transfer:"amber", opening:"gray", return:"blue" };
      return `<span class="pill ${map[t]||"gray"}">${t}</span>`;
    }

    async function adjacency() {
      const products = DB.listColl("products").filter((p) => p.status !== "archived");
      const m = UI.modal({ title: "Stock Adjustment", wide: true,
        body: `<div class="field"><label>Product</label><select class="select" id="adjProd">${products.map((p)=>`<option value="${p.id}">${Core.escapeHtml(p.name)} (${Core.num(p.stock)} ${Core.escapeHtml(p.unit||"")})</option>`).join("")}</select></div>
        <div class="row2">
          <div class="field"><label>Adjustment Type</label><select class="select" id="adjType"><option value="damage">Damaged</option><option value="expiry">Expired</option><option value="adjustment">General Adjustment</option><option value="addition">Found / Addition</option></select></div>
          <div class="field"><label>Quantity (+/-)</label><input class="input" type="number" step="0.01" id="adjQty" placeholder="e.g. -5 or 10"></div>
        </div>
        <div class="field"><label>Reason</label><input class="input" id="adjReason" placeholder="Optional note"></div>`,
        foot: `<button class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="adjSave">${UI.icon("save",15)} Apply</button>` });
      m.body.querySelector("#adjSave").onclick = async () => {
        const pid = m.body.querySelector("#adjProd").value;
        const type = m.body.querySelector("#adjType").value;
        const q = Core.num(m.body.querySelector("#adjQty").value);
        const reason = m.body.querySelector("#adjReason").value.trim();
        if (q === 0) { UI.toast("Enter a non-zero quantity.", "warning"); return; }
        const p = DB.getRecord("products", pid);
        const allowNeg = DB.currentContext().ws.settings.inventory.allowNegative;
        if (!allowNeg && Core.num(p.stock) + q < 0) { UI.toast("Would create negative stock. Disallowed.", "error"); return; }
        await DB.transaction(() => {
          DB.update("products", pid, { stock: Core.num(p.stock) + q });
          DB.insert("stockMovements", { id: DB.uid("sm"), date: new Date().toISOString(), productId: pid, productName: p.name, type, qty: q, reason: reason || type, ref: p.sku, by: global.Auth.currentUser().name, createdAt: new Date().toISOString() });
          DB.logActivity("inventory", `Adjusted ${p.name} by ${q}`);
          if (type === "expiry" || type === "damage") UI.notify("expired", "Stock written off", p.name + " (" + q + " " + (p.unit||"") + ")", "inventory");
        }, { intent: "inventory" });
        UI.toast("Stock adjusted.", "success"); m.close(); draw();
      };
    }
    async function transfer() {
      const products = DB.listColl("products").filter((p) => p.status !== "archived");
      const m = UI.modal({ title: "Outbound Stock Transfer", wide: true,
        body: `<p class="muted mb-2">Records stock leaving this inventory. The destination is an audit note; receive incoming stock through Purchases.</p><div class="field"><label>Product</label><select class="select" id="trfProd">${products.map((p)=>`<option value="${p.id}">${Core.escapeHtml(p.name)}</option>`).join("")}</select></div>
        <div class="row2"><div class="field"><label>From</label><input class="input" id="trfFrom" placeholder="e.g. Main Shelf"></div><div class="field"><label>To</label><input class="input" id="trfTo" placeholder="e.g. Cold Storage"></div></div>
        <div class="field"><label>Quantity</label><input class="input" type="number" step="0.01" min="0.01" id="trfQty"></div>`,
        foot: `<button class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="trfSave">${UI.icon("save",15)} Transfer</button>` });
      m.body.querySelector("#trfSave").onclick = async () => {
        const pid = m.body.querySelector("#trfProd").value;
        const q = Core.num(m.body.querySelector("#trfQty").value);
        const from = m.body.querySelector("#trfFrom").value.trim() || "Source";
        const to = m.body.querySelector("#trfTo").value.trim() || "Destination";
        const p = DB.getRecord("products", pid);
        const allowNeg = DB.currentContext().ws.settings.inventory.allowNegative;
        if (q <= 0) { UI.toast("Enter a positive quantity.", "warning"); return; }
        if (!allowNeg && Core.num(p.stock) < q) { UI.toast("Insufficient stock.", "error"); return; }
        await DB.transaction(() => {
          DB.update("products", pid, { stock: Core.num(p.stock) - q });
          DB.insert("stockMovements", { id: DB.uid("sm"), date: new Date().toISOString(), productId: pid, productName: p.name, type: "transfer", qty: -q, reason: `Transfer ${from} → ${to}`, ref: p.sku, by: global.Auth.currentUser().name, createdAt: new Date().toISOString() });
        }, { intent: "inventory" });
        UI.toast("Transfer recorded.", "success"); m.close(); draw();
      };
    }
    async function physicalCount() {
      const products = DB.listColl("products").filter((p) => p.status !== "archived");
      const rows = products.map((p) => `<tr><td>${Core.escapeHtml(p.name)}</td><td class="t-right muted">${Core.num(p.stock)}</td><td><input class="input" type="number" step="0.01" data-count="${p.id}" value="${Core.num(p.stock)}" style="max-width:110px;margin-left:auto"></td></tr>`).join("");
      const m = UI.modal({ title: "Physical Stock Count", wide: true,
        body: `<p class="muted mb-1">Enter the actual counted quantity for each item. Differences are logged as adjustments.</p>
          <div class="table-wrap"><table class="tbl"><thead><tr><th>Product</th><th class="t-right">System</th><th class="t-right">Counted</th></tr></thead><tbody>${rows}</tbody></table></div>`,
        foot: `<button class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="cntSave">${UI.icon("save",15)} Save Count</button>` });
      m.body.querySelector("#cntSave").onclick = async () => {
        let changed = 0;
        await DB.transaction(() => {
          m.body.querySelectorAll("[data-count]").forEach((inp) => {
            const pid = inp.dataset.count; const counted = Core.num(inp.value);
            const p = DB.getRecord("products", pid);
            if (Core.num(p.stock) !== counted) {
              const diff = counted - Core.num(p.stock);
              const allowNeg = DB.currentContext().ws.settings.inventory.allowNegative;
              if (!allowNeg && diff < 0 && Core.num(p.stock) + diff < 0) return;
              DB.update("products", pid, { stock: counted });
              DB.insert("stockMovements", { id: DB.uid("sm"), date: new Date().toISOString(), productId: pid, productName: p.name, type: "adjustment", qty: diff, reason: "Physical count", ref: p.sku, by: global.Auth.currentUser().name, createdAt: new Date().toISOString() });
              changed++;
            }
          });
          DB.logActivity("inventory", `Physical count updated ${changed} item(s)`);
        }, { intent: "inventory" });
        UI.toast(changed + " product(s) reconciled.", "success"); m.close(); draw();
      };
    }

    draw();
  }

  global.App.register({ id: "inventory", title: "Inventory", icon: "inventory", roles: ["inventory.manage"], render });
})(window);
