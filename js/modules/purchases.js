/* ============================================================
   purchases.js — Purchase orders, receiving, payments, returns
   ============================================================ */
(function (global) {
  "use strict";
  const DB = global.DB, Core = global.Core, UI = global.UI, Kit = global.Kit;

  function render(root) {
    if (!global.Auth.can("purchases.manage")) { root.innerHTML = UI.emptyState("Access restricted", "You cannot manage purchases.", "shield"); return; }
    let tab = "orders";
    function draw() {
      root.innerHTML = `
        <div class="page-head"><h1>Purchases</h1><div class="spacer"></div>
          <button class="btn btn-primary" id="newPO">${UI.icon("plus",15)} New Purchase</button>
        </div>
        <div class="kpi-row" id="kpiRow"></div>
        <div class="tabs">
          <div class="tab ${tab==="orders"?"active":""}" data-tab="orders">Purchase Orders</div>
          <div class="tab ${tab==="history"?"active":""}" data-tab="history">Received / History</div>
          <div class="tab ${tab==="returns"?"active":""}" data-tab="returns">Purchase Returns</div>
        </div>
        <div id="poBody"></div>`;
      root.querySelectorAll("[data-tab]").forEach((t) => t.onclick = () => { tab = t.dataset.tab; draw(); });
      root.querySelector("#newPO").onclick = () => newPO();
      drawKpi();
      const body = root.querySelector("#poBody");
      if (tab === "orders") body.innerHTML = ordersTable();
      if (tab === "history") body.innerHTML = historyTable();
      if (tab === "returns") body.innerHTML = returnsTable();
      bindRows();
    }
    function drawKpi() {
      const all = DB.listColl("purchases");
      root.querySelector("#kpiRow").innerHTML = `
        <div class="kpi"><div class="k-label">Total Spent</div><div class="k-val">${Core.money(all.reduce((s,p)=>s+Core.num(p.total),0))}</div></div>
        <div class="kpi"><div class="k-label">Outstanding</div><div class="k-val" style="color:var(--warning)">${Core.money(all.reduce((s,p)=>s+Core.num(p.balance),0))}</div></div>
        <div class="kpi"><div class="k-label">Orders</div><div class="k-val">${all.length}</div></div>
        <div class="kpi"><div class="k-label">Pending Receipt</div><div class="k-val">${all.filter(p=>p.status==="ordered"||p.status==="partial").length}</div></div>`;
    }
    function ordersTable() {
      const list = DB.listColl("purchases").sort((a,b)=>new Date(b.date)-new Date(a.date));
      if (!list.length) return UI.emptyState("No purchases", "Create a purchase order to receive stock.", "truck");
      return UI.table(
        [{t:"Ref"},{t:"Date"},{t:"Supplier"},{t:"Items",cls:"t-right"},{t:"Total",cls:"t-right"},{t:"Paid",cls:"t-right"},{t:"Balance",cls:"t-right"},{t:"Status"},{t:"",cls:"t-right"}],
        list.map((p) => `<tr>
          <td class="mono">${p.ref}</td><td>${Core.date(p.date)}</td>
          <td>${Core.escapeHtml(supplierName(p.supplierId))}</td>
          <td class="t-right">${p.items.length}</td>
          <td class="t-right">${Core.money(p.total)}</td>
          <td class="t-right">${Core.money(p.paid)}</td>
          <td class="t-right" style="color:${Core.num(p.balance)>0?'var(--warning)':'var(--text)'}">${Core.money(p.balance)}</td>
          <td>${statusPill(p.status)}</td>
          <td class="t-right"><div class="actions">
            <button class="act" data-view="${p.id}" title="View">${UI.icon("eye",15)}</button>
            ${p.status==="ordered"||p.status==="partial"?`<button class="act" data-recv="${p.id}" title="Receive">${UI.icon("package",15)}</button>`:""}
            <button class="act" data-pay="${p.id}" title="Pay">${UI.icon("cash",15)}</button>
          </div></td></tr>`).join("")
      );
    }
    function historyTable() { return ordersTable(); }
    function returnsTable() {
      const list = DB.listColl("returns").filter((r)=>r.type==="purchase");
      if (!list.length) return UI.emptyState("No purchase returns", "Return goods to suppliers from a received order.", "returns");
      return UI.table(
        [{t:"Ref"},{t:"Date"},{t:"Supplier"},{t:"Amount",cls:"t-right"},{t:"Reason"}],
        list.map((r)=>`<tr><td class="mono">${r.ref}</td><td>${Core.date(r.date)}</td><td>${Core.escapeHtml(supplierName(r.supplierId))}</td><td class="t-right">${Core.money(r.amount)}</td><td class="muted">${Core.escapeHtml(r.reason||"")}</td></tr>`).join("")
      );
    }
    function statusPill(s) {
      const map = { ordered:["amber","Ordered"], partial:["blue","Partial"], received:["green","Received"], cancelled:["gray","Cancelled"], returned:["red","Returned"] };
      const m = map[s]||["gray",s]; return `<span class="pill ${m[0]}">${m[1]}</span>`;
    }
    function supplierName(id) { const s = DB.getRecord("suppliers", id); return s?Core.escapeHtml(s.name):"<span class='muted'>—</span>"; }

    async function newPO() {
      const suppliers = DB.listColl("suppliers");
      if (!suppliers.length) { UI.toast("Add a supplier first.", "warning"); return; }
      const products = DB.listColl("products").filter((p)=>p.status!=="archived");
      const m = UI.modal({ title: "New Purchase Order", wide: true,
        body: `<div class="row2">
            <div class="field"><label>Supplier <span class="req">*</span></label><select class="select" id="poSup">${suppliers.map(s=>`<option value="${s.id}">${s.name}</option>`).join("")}</select></div>
            <div class="field"><label>Reference Note</label><input class="input" id="poNote" placeholder="Invoice # / memo"></div>
          </div>
          <div class="field"><label>Add Products</label>
            <select class="select" id="poProd"><option value="">Select product…</option>${products.map(p=>`<option value="${p.id}">${p.name} (cost ${Core.money(p.cost)})</option>`).join("")}</select>
          </div>
          <div id="poItems"></div>`,
        foot: `<button class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="poSave">${UI.icon("save",15)} Save Order</button>` });
      const items = [];
      function renderItems() {
        m.body.querySelector("#poItems").innerHTML = items.length ? `<div class="table-wrap mt-2"><table class="tbl"><thead><tr><th>Product</th><th>Cost</th><th>Qty</th><th>Total</th><th></th></tr></thead><tbody>${items.map((it,i)=>`<tr><td>${Core.escapeHtml(it.name)}</td><td>${Core.money(it.cost)}</td><td><input class="input" type="number" step="0.01" min="0.01" value="${it.qty}" data-q="${i}" style="width:80px;display:inline-block"></td><td>${Core.money(it.cost*it.qty)}</td><td><button class="link-btn" data-rm="${i}">x</button></td></tr>`).join("")}</tbody></table><div class="text-right bold mt-1">Order Total: ${Core.money(items.reduce((s,it)=>s+it.cost*it.qty,0))}</div></div>` : `<p class="muted mt-2">No items added yet.</p>`;
        m.body.querySelectorAll("[data-q]").forEach((q)=>q.onchange=(e)=>{items[+q.dataset.q].qty=Math.max(0,Core.num(e.target.value)); renderItems();});
        m.body.querySelectorAll("[data-rm]").forEach((b)=>b.onclick=()=>{items.splice(+b.dataset.rm,1); renderItems();});
      }
      m.body.querySelector("#poProd").onchange = (e) => {
        const pid = e.target.value; if (!pid) return; e.target.value="";
        const p = DB.getRecord("products", pid);
        if (items.find((it)=>it.productId===pid)) { UI.toast("Already added.", "warning"); return; }
        items.push({ productId: p.id, name: p.name, cost: Core.num(p.cost)||0, qty: 1 });
        renderItems();
      };
      renderItems();
      m.body.querySelector("#poSave").onclick = async () => {
        if (!items.length) { UI.toast("Add at least one product.", "warning"); return; }
        const ref = DB.nextRef("PO", "purchases", "ref");
        const total = items.reduce((s,it)=>s+it.cost*it.qty,0);
        const po = {
          id: DB.uid("po"), ref, date: new Date().toISOString(), supplierId: m.body.querySelector("#poSup").value,
          note: m.body.querySelector("#poNote").value.trim(), type: "purchase",
          items: items.map((it)=>({ productId: it.productId, name: it.name, cost: it.cost, qty: Core.num(it.qty), received: 0 })),
          total, paid: 0, balance: total, status: "ordered", by: global.Auth.currentUser().name, createdAt: new Date().toISOString(),
        };
        await DB.transaction(() => {
          DB.insert("purchases", po);
          DB.logActivity("purchase", "Purchase order " + ref + " created for " + supplierName(po.supplierId));
          UI.notify("purchase", "Purchase Order Created", ref + " — " + supplierName(po.supplierId), "purchases");
        }, { intent: "purchase_order" });
        UI.toast("Purchase order saved.", "success"); m.close(); draw();
      };
    }

    async function receive(id) {
      const po = DB.getRecord("purchases", id); if (!po) return;
      const toReceive = po.items.map((it)=>({ ...it }));
      const m = UI.modal({ title: "Receive Goods — " + po.ref, wide: true,
        body: `<div class="muted mb-1">Enter quantities actually received. Stock is added to inventory on save.</div>
          <div class="table-wrap"><table class="tbl"><thead><tr><th>Product</th><th class="t-right">Ordered</th><th class="t-right">Already Received</th><th class="t-right">Receive Now</th></tr></thead>
          <tbody>${toReceive.map((it,i)=>`<tr><td>${Core.escapeHtml(it.name)}</td><td class="t-right">${it.qty}</td><td class="t-right">${Core.num(it.received)}</td><td class="t-right"><input class="input" type="number" step="0.01" min="0" value="${Math.max(0,Core.num(it.qty)-Core.num(it.received))}" data-r="${i}" style="width:90px;display:inline-block"></td></tr>`).join("")}</tbody></table></div>`,
        foot: `<button class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="recvSave">${UI.icon("package",15)} Receive & Add Stock</button>` });
      m.body.querySelector("#recvSave").onclick = async () => {
        const quantities = Array.from(m.body.querySelectorAll("[data-r]")).map((inp) => Core.num(inp.value));
        for (let i = 0; i < quantities.length; i++) {
          const remaining = Math.max(0, Core.num(po.items[i].qty) - Core.num(po.items[i].received));
          if (quantities[i] < 0 || quantities[i] > remaining + 0.001) { UI.toast("Received quantity cannot exceed the remaining ordered quantity for " + po.items[i].name + ".", "warning"); return; }
          if (quantities[i] > 0 && !DB.getRecord("products", po.items[i].productId)) { UI.toast("A product in this order no longer exists.", "error"); return; }
        }
        if (!quantities.some((q) => q > 0)) { UI.toast("Enter at least one quantity to receive.", "warning"); return; }
        await DB.transaction(() => {
          quantities.forEach((q, i) => {
            if (q <= 0) return;
            const p = DB.getRecord("products", po.items[i].productId);
            DB.update("products", p.id, { stock: Core.num(p.stock) + q });
            DB.insert("stockMovements", { id: DB.uid("sm"), date: new Date().toISOString(), productId: p.id, productName: p.name, type: "purchase", qty: q, reason: "Receive " + po.ref, ref: po.ref, by: global.Auth.currentUser().name, createdAt: new Date().toISOString() });
          });
          const items = po.items.map((it, i) => Object.assign({}, it, { received: Core.num(it.received) + quantities[i] }));
          const allRecv = items.every((it) => Core.num(it.received) >= Core.num(it.qty));
          DB.update("purchases", po.id, { items, status: allRecv ? "received" : "partial" });
          DB.logActivity("purchase", "Received goods for " + po.ref);
          UI.notify("purchase", "Goods Received", po.ref + " stock added to inventory", "purchases");
        }, { intent: "purchase_receive" });
        UI.toast("Stock updated.", "success"); m.close(); draw();
      };
    }

    async function pay(id) {
      const po = DB.getRecord("purchases", id); if (!po) return;
      const balance = Math.max(0, Core.num(po.total) - Core.num(po.paid) - Core.num(po.returnedAmount));
      const v = await Kit.formModal("Supplier Payment", [
        { name: "amount", label: "Amount paid", type: "price", required: true, min: 0.01, help: "Pay toward " + po.ref + " (balance " + Core.money(balance) + ")." },
        { name: "method", label: "Payment method", type: "select", options: [{ value: "cash", label: "Cash" }, { value: "card", label: "Card" }, { value: "bank", label: "Bank" }, { value: "wallet", label: "Wallet" }], default: "cash", required: true },
      ], { amount: "", method: "cash" });
      if (!v) return;
      const a = Core.num(v.amount);
      if (a <= 0) { UI.toast("Enter a payment greater than zero.", "warning"); return; }
      if (a > balance + 0.001) { UI.toast("Payment cannot exceed the purchase balance.", "warning"); return; }
      await DB.transaction(() => {
        const ref = DB.nextRef("PAY", "cash", "ref"), now = new Date().toISOString();
        DB.insert("cash", { id: DB.uid("cash"), type: "supplier_pay", amount: a, method: v.method, purchaseId: po.id, note: "Payment " + po.ref, ref, ref2: po.supplierId, date: now, by: global.Auth.currentUser().name, createdAt: now });
        const paid = Core.num(po.paid) + a;
        DB.update("purchases", po.id, { paid, balance: Math.max(0, Core.num(po.total) - paid - Core.num(po.returnedAmount)) });
        DB.listColl("suppliers").forEach((s) => Core.recalcSupplier(s.id));
        UI.notify("supplierDue", "Payment Recorded", po.ref + " paid " + Core.money(a), "suppliers");
        DB.logActivity("purchase", "Supplier payment " + Core.money(a) + " toward " + po.ref + " via " + v.method);
      }, { intent: "supplier_payment" });
      UI.toast("Payment recorded.", "success"); draw();
    }

    async function view(id) {
      const po = DB.getRecord("purchases", id); if (!po) return;
      UI.modal({ title: "Purchase — " + po.ref,
        body: `<div class="kpi-row"><div class="kpi"><div class="k-label">Supplier</div><div class="k-val" style="font-size:15px">${supplierName(po.supplierId)}</div></div>
          <div class="kpi"><div class="k-label">Total</div><div class="k-val">${Core.money(po.total)}</div></div>
          <div class="kpi"><div class="k-label">Paid</div><div class="k-val" style="color:var(--success)">${Core.money(po.paid)}</div></div>
          <div class="kpi"><div class="k-label">Balance</div><div class="k-val" style="color:var(--warning)">${Core.money(po.balance)}</div></div></div>
          ${UI.table([{t:"Product"},{t:"Cost",cls:"t-right"},{t:"Qty",cls:"t-right"},{t:"Received",cls:"t-right"},{t:"Total",cls:"t-right"}],
            po.items.map((it)=>`<tr><td>${Core.escapeHtml(it.name)}</td><td class="t-right">${Core.money(it.cost)}</td><td class="t-right">${it.qty}</td><td class="t-right">${Core.num(it.received)}</td><td class="t-right">${Core.money(it.cost*Core.num(it.qty))}</td></tr>`).join(""))}
          ${po.note?`<div class="muted mt-1">Note: ${Core.escapeHtml(po.note)}</div>`:""}` });
    }

    function bindRows() {
      root.querySelectorAll("[data-view]").forEach((b)=>b.onclick=()=>view(b.dataset.view));
      root.querySelectorAll("[data-recv]").forEach((b)=>b.onclick=()=>receive(b.dataset.recv));
      root.querySelectorAll("[data-pay]").forEach((b)=>b.onclick=()=>pay(b.dataset.pay));
    }

    draw();
  }

  global.App.register({ id: "purchases", title: "Purchases", icon: "purchases", roles: ["purchases.manage"], render });
})(window);
