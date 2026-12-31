/* ============================================================
   sales.js — Sales history, invoice view, reprint, cancellation
   ============================================================ */
(function (global) {
  "use strict";
  const DB = global.DB, Core = global.Core, UI = global.UI, Kit = global.Kit;

  function render(root) {
    if (!global.Auth.can("sales.view")) { root.innerHTML = UI.emptyState("Access restricted", "You cannot view sales.", "shield"); return; }
    let search = "", page = 1, per = 12, range = "all";

    function rows() {
      let r = DB.listColl("sales").filter((s) => s.status !== "held");
      const now = new Date();
      if (range === "today") { const t = new Date(); t.setHours(0,0,0,0); r = r.filter((s)=> new Date(s.date) >= t); }
      if (range === "week") { const t = new Date(now.getTime()-7*86400000); r = r.filter((s)=> new Date(s.date) >= t); }
      if (range === "month") { const t = new Date(now.getFullYear(), now.getMonth(), 1); r = r.filter((s)=> new Date(s.date) >= t); }
      if (search) { const q = search.toLowerCase(); r = r.filter((s)=> (s.ref||"").toLowerCase().includes(q) || (s.customerName||"").toLowerCase().includes(q)); }
      return r.sort((a,b)=> new Date(b.date)-new Date(a.date));
    }
    function draw() {
      const r = rows();
      const pg = UI.paginate(r, page, per);
      const total = r.reduce((s,x)=>s+Core.num(x.total),0);
      root.innerHTML = `
        <div class="page-head"><h1>Sales</h1><div class="spacer"></div>
          <span class="pill blue">${Core.money(total)} total</span>
        </div>
        <div class="toolbar">
          <select class="filter-input" id="rangeFilter" style="max-width:150px">
            <option value="all" ${range==="all"?"selected":""}>All time</option><option value="today" ${range==="today"?"selected":""}>Today</option><option value="week" ${range==="week"?"selected":""}>Last 7 days</option><option value="month" ${range==="month"?"selected":""}>This month</option>
          </select>
          <input class="filter-input" id="searchInput" placeholder="Search ref or customer…">
          <div class="spacer"></div>
          <span class="muted small">${r.length} sale(s)</span>
        </div>
        ${r.length ? UI.table(
          [{t:"Ref"},{t:"Date"},{t:"Customer"},{t:"Items",cls:"t-right"},{t:"Total",cls:"t-right"},{t:"Paid",cls:"t-right"},{t:"Type"},{t:"",cls:"t-right"}],
          pg.items.map((s)=>`<tr>
            <td class="mono">${s.ref}</td><td>${Core.dateTime(s.date)}</td>
            <td>${Core.escapeHtml(s.customerName||"Walk-in")}</td>
            <td class="t-right">${s.items.reduce((a,it)=>a+Core.num(it.qty),0)}</td>
            <td class="t-right bold">${Core.money(s.total)}</td>
            <td class="t-right">${Core.money(s.paid)}</td>
            <td>${typePill(s)}</td>
            <td class="t-right"><div class="actions">
              <button class="act" data-view="${s.id}" title="Invoice">${UI.icon("eye",15)}</button>
              <button class="act" data-print="${s.id}" title="Reprint">${UI.icon("printer",15)}</button>
              ${(s.status==="completed"||s.status==="credit")?`<button class="act" data-cancel="${s.id}" title="Cancel">${UI.icon("x",15)}</button>`:""}
            </div></td></tr>`).join("")
        ) : UI.emptyState("No sales yet", "Completed sales will appear here.", "sales")}
        ${pg.total>1?`<div class="flex center gap-1 mt-2"><button class="btn btn-sm btn-ghost" data-page="${pg.page-1}" ${pg.page===1?"disabled":""}>Prev</button><span class="muted small">${pg.page}/${pg.total}</span><button class="btn btn-sm btn-ghost" data-page="${pg.page+1}" ${pg.page===pg.total?"disabled":""}>Next</button></div>`:""}`;

      root.querySelector("#rangeFilter").onchange = (e)=>{ range=e.target.value; page=1; draw(); };
      root.querySelector("#searchInput").oninput = (e)=>{ search=e.target.value; page=1; draw(); };
      root.querySelectorAll("[data-view]").forEach((b)=>b.onclick=()=>viewInvoice(b.dataset.view));
      root.querySelectorAll("[data-print]").forEach((b)=>b.onclick=()=>reprint(b.dataset.print));
      root.querySelectorAll("[data-cancel]").forEach((b)=>b.onclick=()=>cancelSale(b.dataset.cancel));
      root.querySelectorAll("[data-page]").forEach((b)=>b.onclick=()=>{page=+b.dataset.page;draw();});
    }
    function typePill(s) {
      if (s.type==="credit"||s.status==="credit") return '<span class="pill amber">Credit</span>';
      const map = { cash:"green", card:"blue", bank:"slate", wallet:"gray", split:"blue", credit:"amber" };
      const labels = { cash: "Cash", card: "Card", bank: "Bank", wallet: "Wallet", split: "Split", credit: "Credit" };
      return `<span class="pill ${map[s.paymentMethod]||"gray"}">${Core.escapeHtml(labels[s.paymentMethod]||s.paymentMethod||"Cash")}</span>`;
    }

    function receiptHtml(s) {
      const ctx = DB.currentContext();
      const biz = ctx.ws.settings.business, r = ctx.ws.settings.receipt;
      return `<div id="print-area"><div class="receipt">
        ${r.showLogo && biz.logo?`<div class="r-center"><img src="${biz.logo}" style="height:40px"></div>`:""}
        <div class="r-center r-title">${Core.escapeHtml(biz.name||"GroceryPOS")}</div>
        <div class="r-center">${Core.escapeHtml(biz.address||"")}</div>
        <div class="r-center">${Core.escapeHtml(biz.phone||"")}</div>
        ${r.header?`<div class="r-center">${Core.escapeHtml(r.header)}</div>`:""}
        <div class="r-sep"></div>
        <div class="r-line"><span>Invoice</span><span>${s.ref}</span></div>
        <div class="r-line"><span>Date</span><span>${Core.dateTime(s.date)}</span></div>
        <div class="r-line"><span>Cashier</span><span>${Core.escapeHtml(s.cashier||"")}</span></div>
        <div class="r-line"><span>Customer</span><span>${Core.escapeHtml(s.customerName||"Walk-in")}</span></div>
        <div class="r-sep"></div>
        ${s.items.map((it)=>`<div class="r-line"><span>${Core.escapeHtml(it.name)} x${it.qty} ${Core.escapeHtml(it.unit||"")}</span><span>${Core.money(it.total)}</span></div>`).join("")}
        <div class="r-sep"></div>
        <div class="r-line"><span>Subtotal</span><span>${Core.money(s.subtotal)}</span></div>
        ${s.tax?`<div class="r-line"><span>Tax</span><span>${Core.money(s.tax)}</span></div>`:""}
        <div class="r-line"><span><b>TOTAL</b></span><span><b>${Core.money(s.total)}</b></span></div>
        ${(s.payments&&s.payments.length)?s.payments.map((p)=>`<div class="r-line"><span>${Core.escapeHtml(p.method)}</span><span>${Core.money(p.amount)}</span></div>`).join(""):`<div class="r-line"><span>${Core.escapeHtml(s.paymentMethod||"cash")}</span><span>${Core.money(s.paid)}</span></div>`}
        ${s.balance>0?`<div class="r-line"><span><b>Balance Due</b></span><span><b>${Core.money(s.balance)}</b></span></div>`:""}
        <div class="r-sep"></div>
        <div class="r-center">${Core.escapeHtml(r.footer)}</div>
      </div></div>`;
    }
    function viewInvoice(id) {
      const s = DB.getRecord("sales", id); if (!s) return;
      const m = UI.modal({ title: "Invoice " + s.ref, wide: true,
        body: `<div class="kpi-row">
            <div class="kpi"><div class="k-label">Customer</div><div class="k-val" style="font-size:14px">${Core.escapeHtml(s.customerName||"Walk-in")}</div></div>
            <div class="kpi"><div class="k-label">Items</div><div class="k-val">${s.items.reduce((a,it)=>a+Core.num(it.qty),0)}</div></div>
            <div class="kpi"><div class="k-label">Subtotal</div><div class="k-val">${Core.money(s.subtotal)}</div></div>
            <div class="kpi"><div class="k-label">Tax</div><div class="k-val">${Core.money(s.tax)}</div></div>
            <div class="kpi"><div class="k-label">Total</div><div class="k-val">${Core.money(s.total)}</div></div>
            <div class="kpi"><div class="k-label">Balance</div><div class="k-val" style="color:${Core.saleBalance(s)>0?'var(--warning)':'var(--success)'}">${Core.money(Core.saleBalance(s))}</div></div>
          </div>
          ${UI.table([{t:"Product"},{t:"Price",cls:"t-right"},{t:"Qty",cls:"t-right"},{t:"Disc",cls:"t-right"},{t:"Total",cls:"t-right"}],
            s.items.map((it)=>`<tr><td>${Core.escapeHtml(it.name)}</td><td class="t-right">${Core.money(it.price)}</td><td class="t-right">${it.qty}</td><td class="t-right">${Core.num(it.discountPct)?it.discountPct+"%":(Core.num(it.discountFixed)?Core.money(it.discountFixed):"—")}</td><td class="t-right">${Core.money(it.total)}</td></tr>`).join(""))}
          <div class="mt-2 flex gap-1 wrap">
            <button class="btn btn-ghost btn-sm" id="mPrint">${UI.icon("printer",14)} Print / Reprint</button>
            ${Core.saleBalance(s)>0?`<button class="btn btn-success btn-sm" id="mPay">${UI.icon("cash",14)} Record Payment</button>`:""}
            <button class="btn btn-ghost btn-sm" id="mReturn">${UI.icon("returns",14)} Process Return</button>
          </div>`,
        foot: `<button class="btn btn-ghost" data-close>Close</button>` });
      m.body.querySelector("#mPrint").onclick = () => printReceipt(s);
      const mp = m.body.querySelector("#mPay"); if (mp) mp.onclick = () => { m.close(); payBalance(s.id); };
      const mr = m.body.querySelector("#mReturn"); if (mr) mr.onclick = () => { m.close(); location.hash="#/returns?ref="+s.ref; };
    }
    function reprint(id) { const s = DB.getRecord("sales", id); if (s) printReceipt(s); }
    function printReceipt(s) {
      const m = UI.modal({ title: "Receipt", body: receiptHtml(s), foot: `<button class="btn btn-ghost" data-close>Close</button><button class="btn btn-primary" id="pBtn">${UI.icon("printer",15)} Print</button>` });
      m.body.querySelector("#pBtn").onclick = () => window.print();
    }
    async function payBalance(id) {
      const s = DB.getRecord("sales", id); if (!s) return;
      const outstanding = Core.saleBalance(s);
      const amt = await UI.prompt({ title: "Collect Balance", message: "Outstanding for " + s.ref + ": " + Core.money(outstanding) + ". Amount to collect?", type: "number", placeholder: "0.00", confirmText: "Collect" });
      if (amt == null) return;
      const a = Core.num(amt);
      if (a <= 0) { UI.toast("Enter an amount greater than zero.", "warning"); return; }
      if (a > outstanding + 0.001) { UI.toast("Payment cannot exceed the outstanding balance.", "warning"); return; }
      const entered = ((await UI.prompt({ title: "Payment Method", message: "Method for this payment? (cash, card, bank or wallet)", placeholder: "cash", confirmText: "OK" })) || "").trim().toLowerCase();
      const pmethod = ["cash", "card", "bank", "wallet"].includes(entered) ? entered : null;
      if (!pmethod) { UI.toast("Choose cash, card, bank or wallet.", "warning"); return; }
      await DB.transaction(() => {
        const ref = DB.nextRef("CPAY", "cash", "ref"), now = new Date().toISOString();
        DB.insert("cash", { id: DB.uid("cash"), type: "customer_pay", amount: a, method: pmethod, saleId: s.id, saleRef: s.ref, note: "Payment " + s.ref, ref, ref2: s.customerId, date: now, by: global.Auth.currentUser().name, createdAt: now });
        DB.update("sales", s.id, { paid: Core.num(s.paid) + a });
        Core.refreshSale(s.id);
        if (s.customerId) Core.recalcCustomer(s.customerId);
        DB.logActivity("sale", "Collected " + Core.money(a) + " toward " + s.ref + " via " + pmethod);
      }, { intent: "customer_payment" });
      UI.toast("Payment collected.", "success"); page=1; draw();
    }
    async function cancelSale(id) {
      const s = DB.getRecord("sales", id); if (!s) return;
      if (s.status === "cancelled") return;
      if (DB.listColl("returns").some((r) => r.saleId === s.id)) { UI.toast("This sale has returns. Cancellation is blocked to prevent duplicate stock or refund reversals.", "warning"); return; }
      const ok = await UI.confirm({ title: "Cancel Sale", message: "Cancel invoice " + s.ref + "? Unreturned stock will be restored and cash receipts will be reversed. Requires authorization.", danger: true, confirmText: "Cancel Sale" });
      if (!ok) return;
      const reason = await UI.prompt({ title: "Authorization", message: "Enter a reason for cancellation (logged for audit):", confirmText: "Confirm" });
      if (reason == null) return;
      if (!reason.trim()) { UI.toast("A cancellation reason is required.", "warning"); return; }
      await DB.transaction(() => {
        const now = new Date().toISOString();
        // Returns are blocked above, so every original quantity can be restored once.
        s.items.forEach((it) => { const p = DB.getRecord("products", it.productId); if (p) { DB.update("products", p.id, { stock: Core.num(p.stock) + Core.num(it.qty) }); DB.insert("stockMovements", { id: DB.uid("sm"), date: now, productId: p.id, productName: p.name, type: "return", qty: Core.num(it.qty), reason: "Cancelled " + s.ref, ref: s.ref, by: global.Auth.currentUser().name, createdAt: now }); } });
        // Reverse actual receipt entries, not refund entries. Non-cash methods stay
        // in the audit ledger but do not change the physical drawer.
        const related = DB.listColl("cash").filter((c) => (c.saleId === s.id || c.saleRef === s.ref || c.ref === s.ref) && (c.type === "sale" || c.type === "customer_pay"));
        related.forEach((c) => DB.insert("cash", { id: DB.uid("cash"), type: "expense", amount: c.amount, method: c.method || "cash", saleId: s.id, saleRef: s.ref, reversalOf: c.id, ref: "REV-" + c.ref, note: "Cancellation reversal " + s.ref, date: now, by: global.Auth.currentUser().name, createdAt: now }));
        DB.update("sales", s.id, { status: "cancelled", cancelledAt: now, cancelledBy: global.Auth.currentUser().name, cancelReason: reason.trim(), balance: 0 });
        if (s.customerId) Core.recalcCustomer(s.customerId);
        DB.logActivity("sale", "Cancelled sale " + s.ref + " — " + reason);
      }, { intent: "sale_cancel" });
      UI.toast("Sale cancelled and reversed.", "success"); draw();
    }

    draw();
  }

  global.App.register({ id: "sales", title: "Sales", icon: "sales", roles: ["sales.view"], render });
})(window);
