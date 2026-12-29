/* ============================================================
   pos.js — Point of Sale (core billing engine)
   Barcode scanning · cart · discounts · tax · split/credit payments
   hold/resume · stock deduction · receipts
   ============================================================ */
(function (global) {
  "use strict";
  const DB = global.DB, Core = global.Core, UI = global.UI;

  let state = { cart: [], customer: null, search: "", category: "all", held: [], processing: false };

  function prodImg(p, cls) {
    if (p && p.image) return `<div class="${cls}"><img src="${p.image}" alt=""></div>`;
    return `<div class="${cls}">${UI.icon("package", 22)}</div>`;
  }

  function products() {
    let list = DB.listColl("products").filter((p) => p.status !== "archived");
    if (state.category !== "all") list = list.filter((p) => p.categoryId === state.category);
    const q = state.search.trim().toLowerCase();
    if (q) list = list.filter((p) =>
      (p.name || "").toLowerCase().includes(q) ||
      (p.sku || "").toLowerCase().includes(q) ||
      (p.barcode || "").toLowerCase() === q);
    return list;
  }

  function addToCart(productId, variant) {
    const p = DB.getRecord("products", productId);
    if (!p) return;
    const allowNeg = DB.currentContext().ws.settings.inventory.allowNegative;
    if (!allowNeg && Core.num(p.stock) <= 0) { UI.toast(p.name + " is out of stock.", "warning"); return; }
    const v = variant || null;
    const key = productId + (v ? ":" + v.name : "");
    const existing = state.cart.find((c) => c.key === key);
    if (existing) {
      if (!allowNeg && existing.qty + 1 > Core.num(p.stock) + (v ? 0 : 0)) { UI.toast("Not enough stock.", "warning"); return; }
      existing.qty += 1;
    } else {
      state.cart.push({
        key, productId, name: v ? p.name + " (" + v.name + ")" : p.name,
        sku: v ? v.sku : p.sku, barcode: v ? v.barcode : p.barcode,
        unit: v ? (v.unit || p.unit) : p.unit,
        basePrice: v ? Core.num(v.price) : Core.num(p.price),
        cost: v ? Core.num(v.cost || p.cost) : Core.num(p.cost),
        taxRate: p.taxRate != null ? Core.num(p.taxRate) : (DB.currentContext().ws.settings.tax.defaultRate),
        qty: 1, discountPct: 0, discountFixed: 0,
      });
    }
    renderCart();
    UI.toast("Added " + p.name, "success");
  }

  function lineTotal(it) {
    const price = it.basePrice * (it.unitFactor || 1);
    const gross = price * Core.num(it.qty);
    return Math.max(0, gross - (gross * Core.num(it.discountPct)) / 100 - Core.num(it.discountFixed));
  }

  function recompute() {
    const taxEnabled = DB.currentContext().ws.settings.tax.enabled;
    const taxInclusive = DB.currentContext().ws.settings.tax.inclusive;
    // group items by tax rate for correct tax
    const sub = state.cart.reduce((s, it) => s + lineTotal(it), 0);
    let tax = 0;
    if (taxEnabled) {
      const groups = {};
      state.cart.forEach((it) => {
        const r = it.taxRate || 0; groups[r] = (groups[r] || 0) + lineTotal(it);
      });
      Object.keys(groups).forEach((r) => {
        tax += taxInclusive ? groups[r] - groups[r] / (1 + Core.num(r) / 100) : groups[r] * (Core.num(r) / 100);
      });
    }
    const net = taxInclusive ? sub : sub + tax;
    return { sub, tax, net, count: state.cart.reduce((s, it) => s + Core.num(it.qty), 0) };
  }

  function renderCart() {
    const cartEl = document.getElementById("cartItems");
    const footEl = document.getElementById("cartFoot");
    if (!cartEl) return;
    if (!state.cart.length) {
      cartEl.innerHTML = `<div class="cart-empty">${UI.icon("pos", 32)}<p>Your cart is empty.<br>Scan or tap a product to begin.</p></div>`;
    } else {
      cartEl.innerHTML = state.cart.map((it, i) => `
        <div class="cart-line">
          ${prodImg(DB.getRecord("products", it.productId), "ci-img")}
          <div class="ci-main">
            <div class="ci-name">${Core.escapeHtml(it.name)}</div>
            <div class="ci-meta">${Core.escapeHtml(it.sku || "")} · ${Core.escapeHtml(it.unit || "")}</div>
            <div class="flex gap-1 center mt-1">
              <div class="qty-ctrl">
                <button data-dec="${i}">−</button>
                <input type="text" value="${it.qty}" data-qty="${i}" inputmode="decimal">
                <button data-inc="${i}">+</button>
              </div>
              <input class="input" style="width:62px;padding:4px 6px" type="number" min="0" step="0.01" value="${it.discountPct}" data-dp="${i}" title="Discount %">
              <input class="input" style="width:64px;padding:4px 6px" type="number" min="0" step="0.01" value="${it.discountFixed}" data-df="${i}" title="Fixed discount">
            </div>
          </div>
          <div class="ci-right">
            <div class="ci-price">${Core.money(lineTotal(it))}</div>
            <button class="ci-remove" data-rm="${i}" title="Remove">${UI.icon("x", 14)}</button>
          </div>
        </div>`).join("");
      cartEl.querySelectorAll("[data-inc]").forEach((b) => b.onclick = () => changeQty(+b.dataset.inc, 1));
      cartEl.querySelectorAll("[data-dec]").forEach((b) => b.onclick = () => changeQty(+b.dataset.dec, -1));
      cartEl.querySelectorAll("[data-rm]").forEach((b) => b.onclick = () => { state.cart.splice(+b.dataset.rm, 1); renderCart(); });
      cartEl.querySelectorAll("[data-qty]").forEach((b) => b.onchange = (e) => { state.cart[+b.dataset.qty].qty = Math.max(0, Core.num(e.target.value)); if (state.cart[+b.dataset.qty].qty === 0) state.cart.splice(+b.dataset.qty, 1); renderCart(); });
      cartEl.querySelectorAll("[data-dp]").forEach((b) => b.onchange = (e) => { state.cart[+b.dataset.dp].discountPct = Core.num(e.target.value); renderCart(); });
      cartEl.querySelectorAll("[data-df]").forEach((b) => b.onchange = (e) => { state.cart[+b.dataset.df].discountFixed = Core.num(e.target.value); renderCart(); });
    }
    const c = recompute();
    const taxEnabled = DB.currentContext().ws.settings.tax.enabled;
    footEl.innerHTML = `
      <div class="ln"><span>Items</span><span>${c.count}</span></div>
      <div class="ln"><span>Subtotal</span><span>${Core.money(c.sub)}</span></div>
      ${taxEnabled ? `<div class="ln"><span>Tax</span><span>${Core.money(c.tax)}</span></div>` : ""}
      <div class="ln total"><span>Total</span><span>${Core.money(c.net)}</span></div>
      <div class="btn-row">
        <button class="btn btn-ghost" id="holdBtn">${UI.icon("hold", 15)} Hold</button>
        <button class="btn btn-ghost" id="clearBtn">${UI.icon("x", 15)} Clear</button>
      </div>
      <button class="btn btn-primary btn-block" id="payBtn" ${state.cart.length ? "" : "disabled"}>${UI.icon("credit", 15)} Charge ${Core.money(c.net)}</button>`;
    document.getElementById("holdBtn").onclick = holdSale;
    document.getElementById("clearBtn").onclick = () => { if (state.cart.length) { state.cart = []; renderCart(); } };
    document.getElementById("payBtn").onclick = openPayment;
  }

  function changeQty(i, d) {
    const it = state.cart[i]; if (!it) return;
    const p = DB.getRecord("products", it.productId);
    const allowNeg = DB.currentContext().ws.settings.inventory.allowNegative;
    const next = Core.num(it.qty) + d;
    if (next <= 0) { state.cart.splice(i, 1); renderCart(); return; }
    if (!allowNeg && next > Core.num(p.stock)) { UI.toast("Not enough stock for " + p.name + ".", "warning"); return; }
    it.qty = next; renderCart();
  }

  function customerPicker() {
    const customers = DB.listColl("customers");
    const m = UI.modal({ title: "Select Customer", wide: false,
      body: `<div class="field"><input class="input" id="custSearch" placeholder="Search name or phone…"></div>
        <div id="custList" style="max-height:320px;overflow:auto"></div>` });
    function list(q) {
      q = (q || "").toLowerCase();
      const rows = customers.filter((c) => (c.name || "").toLowerCase().includes(q) || (c.phone || "").includes(q));
      document.getElementById("custList").innerHTML =
        `<div class="notif-item" data-walk style="cursor:pointer"><div class="n-ic pill gray">${UI.icon("user",16)}</div><div><div class="n-title">Walk-in Customer</div><div class="n-desc">No account / immediate payment</div></div></div>` +
        (rows.length ? rows.map((c) => `<div class="notif-item" data-id="${c.id}" style="cursor:pointer">
          <div class="n-ic pill blue">${UI.icon("customers",16)}</div>
          <div style="flex:1"><div class="n-title">${Core.escapeHtml(c.name)}</div><div class="n-desc">${Core.escapeHtml(c.phone || "")} · Balance ${Core.money(c.balance || 0)}</div></div>
        </div>`).join("") : `<div class="muted" style="padding:12px">No customers found.</div>`);
      document.getElementById("custList").querySelectorAll("[data-id]").forEach((e) => e.onclick = () => {
        const c = DB.getRecord("customers", e.dataset.id);
        state.customer = c; m.close(); updateCustomerChip();
      });
      document.getElementById("custList").querySelector("[data-walk]").onclick = () => { state.customer = null; m.close(); updateCustomerChip(); };
    }
    m.body.querySelector("#custSearch").oninput = (e) => list(e.target.value);
    list("");
  }

  function updateCustomerChip() {
    const el = document.getElementById("cartCustChip");
    if (!el) return;
    el.innerHTML = state.customer
      ? `<div class="flex between center" style="width:100%"><div><div class="bold">${Core.escapeHtml(state.customer.name)}</div><div class="muted small">${Core.escapeHtml(state.customer.phone || "")} · Bal ${Core.money(state.customer.balance||0)}</div></div><button class="link-btn" id="chgCust">Change</button></div>`
      : `<div class="flex between center" style="width:100%"><div class="muted">Walk-in customer</div><button class="btn btn-sm btn-ghost" id="chgCust">${UI.icon("user",14)} Select</button></div>`;
    document.getElementById("chgCust").onclick = customerPicker;
  }

  function openPayment() {
    if (!state.cart.length) return;
    const c = recompute();
    if (c.net <= 0) { UI.toast("Cart total is zero.", "warning"); return; }
    const payments = [];
    function draw() {
      const paidSoFar = payments.reduce((s, p) => s + p.amount, 0);
      const remaining = Math.max(0, c.net - paidSoFar);
      const customer = state.customer ? DB.getRecord("customers", state.customer.id) : null;
      const m = UI.modal({ title: "Payment", wide: false,
        body: `<div class="kpi-row"><div class="kpi"><div class="k-label">Total</div><div class="k-val">${Core.money(c.net)}</div></div>
          <div class="kpi"><div class="k-label">Paid</div><div class="k-val" style="color:var(--success)">${Core.money(paidSoFar)}</div></div>
          <div class="kpi"><div class="k-label">Remaining</div><div class="k-val" style="color:var(--warning)">${Core.money(remaining)}</div></div></div>
          <div id="payRows">${payments.map((p, i) => `<div class="flex gap-1 center mb-1"><span class="pill slate" style="min-width:80px;text-align:center">${Core.escapeHtml(p.method)}</span><span class="bold">${Core.money(p.amount)}</span><button class="link-btn" data-del="${i}">remove</button></div>`).join("")}</div>
          <div class="row2">
            <div class="field"><label>Method</label><select class="select" id="pmMethod">
              <option value="cash">Cash</option><option value="card">Card</option>
              <option value="bank">Bank</option><option value="wallet">Wallet</option>
            </select></div>
            <div class="field"><label>Amount</label><input class="input" id="pmAmount" type="number" min="0" max="${remaining.toFixed(2)}" step="0.01" value="${remaining.toFixed(2)}"></div>
          </div>
          <div class="mb-1">${customer ? `<label class="checkbox-row"><span class="switch"><input type="checkbox" id="pmCredit" ${remaining <= 0.01 ? "disabled" : ""}><span class="track"></span></span> Charge remaining ${Core.money(remaining)} to ${Core.escapeHtml(customer.name)} (credit; limit ${Core.money(customer.creditLimit || 0)})</label>` : `<div class="muted small">${UI.icon("info",13)} Select a customer to allow credit / partial payments.</div>`}</div>
        `,
        foot: `<button class="btn btn-ghost" data-close>Cancel</button>
          <button class="btn btn-ghost" id="pmAdd" ${remaining <= 0.01 ? "disabled" : ""}>${UI.icon("plus",14)} Add</button>
          <button class="btn btn-primary" id="pmDone">${UI.icon("check",14)} Complete Sale</button>` });
      m.body.querySelectorAll("[data-del]").forEach((b) => b.onclick = () => { payments.splice(+b.dataset.del, 1); m.close(); draw(); });
      m.body.querySelector("#pmAdd").onclick = () => {
        const amt = Core.num(m.body.querySelector("#pmAmount").value);
        const method = m.body.querySelector("#pmMethod").value;
        if (amt <= 0) { UI.toast("Enter an amount greater than zero.", "warning"); return; }
        if (amt > remaining + 0.001) { UI.toast("Payment cannot exceed the remaining balance.", "warning"); return; }
        payments.push({ method, amount: amt });
        m.close(); draw();
      };
      m.body.querySelector("#pmDone").onclick = () => {
        const creditBox = m.body.querySelector("#pmCredit");
        const wantsCredit = !!(customer && creditBox && creditBox.checked && remaining > 0.01);
        const paid = payments.reduce((s, p) => s + p.amount, 0);
        const left = Math.max(0, c.net - paid);
        if (left > 0.01 && !wantsCredit) {
          if (customer) { UI.toast("Add the remaining amount or enable credit.", "warning"); return; }
          UI.toast("Walk-in sales must be paid in full.", "warning"); return;
        }
        if (wantsCredit) {
          const limit = Core.num(customer.creditLimit);
          const existing = Core.customerBalance(customer.id);
          if (limit <= 0 || existing + left > limit + 0.001) { UI.toast("This sale exceeds the customer's available credit limit.", "warning"); return; }
        }
        completeSale(payments, left, wantsCredit);
        m.close();
      };
    }
    draw();
  }

  function completeSale(payments, remaining, credit) {
    if (state.processing) return; state.processing = true;
    try {
      const c = recompute();
      const ctx = DB.currentContext();
      const allowNeg = ctx.ws.settings.inventory.allowNegative;
      const taxInclusive = ctx.ws.settings.tax.inclusive;
      const taxEnabled = ctx.ws.settings.tax.enabled;
      // stock availability re-check
      for (const it of state.cart) {
        const p = DB.getRecord("products", it.productId);
        if (!p) { UI.toast("A product in the cart no longer exists. Sale cancelled.", "error"); state.processing = false; return; }
        if (!allowNeg && Core.num(it.qty) > Core.num(p.stock)) {
          UI.toast("Insufficient stock for " + it.name + ". Sale cancelled.", "error"); state.processing = false; return;
        }
      }
      const paid = payments.reduce((s, p) => s + Core.num(p.amount), 0);
      const balance = Math.max(0, c.net - paid);
      const method = balance > 0.001 ? (paid > 0.001 ? "split" : "credit") : (payments.length > 1 ? "split" : (payments[0] ? payments[0].method : "cash"));
      const ref = DB.nextRef("INV", "sales", "ref");
      const sale = {
        id: DB.uid("sale"), ref, date: new Date().toISOString(),
        customerId: state.customer ? state.customer.id : null,
        customerName: state.customer ? state.customer.name : "Walk-in",
        items: state.cart.map((it) => ({
          productId: it.productId, name: it.name, sku: it.sku, barcode: it.barcode, unit: it.unit,
          qty: Core.num(it.qty), price: it.basePrice * (it.unitFactor || 1), cost: it.cost,
          discountPct: it.discountPct, discountFixed: it.discountFixed,
          taxRate: it.taxRate, total: lineTotal(it),
        })),
        subtotal: c.sub, tax: taxEnabled ? c.tax : 0, total: c.net, taxInclusive, taxEnabled,
        paid, balance, returnedAmount: 0, refundedAmount: 0, creditApplied: 0,
        paymentMethod: method, payments,
        type: balance > 0.001 ? "credit" : "sale", status: "completed",
        cashier: global.Auth.currentUser().name, note: "", createdAt: new Date().toISOString(),
      };
      // deduct stock + movements
      state.cart.forEach((it) => {
        const p = DB.getRecord("products", it.productId);
        const newStock = Core.num(p.stock) - Core.num(it.qty);
        DB.update("products", p.id, { stock: allowNeg ? newStock : Math.max(0, newStock) });
        DB.insert("stockMovements", {
          id: DB.uid("sm"), date: sale.date, productId: p.id, productName: p.name,
          type: "sale", qty: -Core.num(it.qty), reason: "Sale " + ref, ref, by: sale.cashier, createdAt: sale.date,
        });
      });
      DB.insert("sales", sale);
      // cash drawer record for cash portion
      payments.filter((p) => p.method === "cash").forEach((p) =>
        DB.insert("cash", { id: DB.uid("cash"), type: "sale", amount: p.amount, method: "cash", saleId: sale.id, ref, note: "Sale " + ref, date: sale.date, by: sale.cashier, createdAt: sale.date }));
      // customer ledger
      if (state.customer) Core.recalcCustomer(state.customer.id);
      DB.logActivity("sale", "Sale " + ref + " completed — " + Core.money(sale.total));
      if (sale.balance > 0) DB.notify("customerDue", "Credit Sale Recorded", ref + " has outstanding " + Core.money(sale.balance), "customers");
      state.cart = []; state.customer = null; state.processing = false;
      showReceipt(sale);
      renderCart(); updateCustomerChip();
      global.App.refreshNav && global.App.refreshNav();
      UI.toast("Sale " + ref + " completed.", "success");
    } catch (e) {
      console.error(e); state.processing = false; UI.toast("Sale failed: " + e.message, "error");
    }
  }

  function showReceipt(sale) {
    const ctx = DB.currentContext();
    const biz = ctx.ws.settings.business;
    const cur = ctx.ws.settings.currency;
    const r = ctx.ws.settings.receipt;
    const m = UI.modal({ title: "Receipt", wide: false,
      body: `<div id="print-area"><div class="receipt">
        ${r.showLogo && biz.logo ? `<div class="r-center"><img src="${biz.logo}" style="height:40px"></div>` : ""}
        <div class="r-center r-title">${Core.escapeHtml(biz.name || "GroceryPOS")}</div>
        <div class="r-center">${Core.escapeHtml(biz.address || "")}</div>
        <div class="r-center">${Core.escapeHtml(biz.phone || "")}</div>
        ${r.header ? `<div class="r-center">${Core.escapeHtml(r.header)}</div>` : ""}
        <div class="r-sep"></div>
        <div class="r-line"><span>Receipt</span><span>${sale.ref}</span></div>
        <div class="r-line"><span>Date</span><span>${Core.dateTime(sale.date)}</span></div>
        <div class="r-line"><span>Cashier</span><span>${Core.escapeHtml(sale.cashier)}</span></div>
        <div class="r-line"><span>Customer</span><span>${Core.escapeHtml(sale.customerName)}</span></div>
        <div class="r-sep"></div>
        ${sale.items.map((it) => `<div class="r-line"><span>${Core.escapeHtml(it.name)} x${it.qty} ${Core.escapeHtml(it.unit||"")}</span><span>${Core.money(it.total)}</span></div>`).join("")}
        <div class="r-sep"></div>
        <div class="r-line"><span>Subtotal</span><span>${Core.money(sale.subtotal)}</span></div>
        ${sale.tax ? `<div class="r-line"><span>Tax</span><span>${Core.money(sale.tax)}</span></div>` : ""}
        <div class="r-line"><span><b>TOTAL</b></span><span><b>${Core.money(sale.total)}</b></span></div>
        ${(sale.payments || []).map((p) => `<div class="r-line"><span>${Core.escapeHtml(p.method)}</span><span>${Core.money(p.amount)}</span></div>`).join("")}
        ${sale.balance > 0 ? `<div class="r-line"><span><b>Balance Due</b></span><span><b>${Core.money(sale.balance)}</b></span></div>` : ""}
        <div class="r-sep"></div>
        <div class="r-center">${Core.escapeHtml(r.footer)}</div>
        <div class="r-center" style="margin-top:6px">${Core.barcodeSVG(sale.ref.replace(/[^0-9]/g, "").slice(-12) || "000000000000")}</div>
      </div></div>`,
      foot: `<button class="btn btn-ghost" data-close>Close</button><button class="btn btn-primary" id="printBtn">${UI.icon("printer",15)} Print</button>` });
    m.body.querySelector("#printBtn").onclick = () => window.print();
  }

  function holdSale() {
    if (!state.cart.length) return;
    const c = recompute();
    const ref = DB.nextRef("HOLD", "sales", "ref");
    DB.insert("sales", {
      id: DB.uid("sale"), ref, date: new Date().toISOString(),
      customerId: state.customer ? state.customer.id : null, customerName: state.customer ? state.customer.name : "Walk-in",
      items: state.cart.map((it) => ({ productId: it.productId, name: it.name, sku: it.sku, barcode: it.barcode, unit: it.unit, qty: Core.num(it.qty), price: it.basePrice, cost: it.cost, taxRate: it.taxRate, discountPct: it.discountPct, discountFixed: it.discountFixed, total: lineTotal(it) })),
      subtotal: c.sub, tax: c.tax, total: c.net, taxInclusive: DB.currentContext().ws.settings.tax.inclusive, taxEnabled: DB.currentContext().ws.settings.tax.enabled,
      paid: 0, balance: c.net, returnedAmount: 0, refundedAmount: 0, creditApplied: 0,
      paymentMethod: "hold", payments: [], type: "hold", status: "held", cashier: global.Auth.currentUser().name,
    });
    state.cart = []; state.customer = null;
    UI.toast("Sale held as " + ref, "success"); renderCart(); updateCustomerChip();
  }

  function resumeHeld() {
    const held = DB.listColl("sales").filter((s) => s.status === "held").sort((a, b) => new Date(b.date) - new Date(a.date));
    if (!held.length) { UI.toast("No held sales.", "warning"); return; }
    const m = UI.modal({ title: "Resume Held Sale", body: `<div id="heldList">${held.map((s) => `
      <div class="notif-item" data-id="${s.id}" style="cursor:pointer">
        <div class="n-ic pill amber">${UI.icon("hold",16)}</div>
        <div style="flex:1"><div class="n-title">${s.ref}</div><div class="n-desc">${Core.dateTime(s.date)} · ${s.items.length} items · ${Core.money(s.total)}</div></div>
      </div>`).join("")}</div>` });
    m.body.querySelectorAll("[data-id]").forEach((e) => e.onclick = () => {
      const s = DB.getRecord("sales", e.dataset.id);
      state.cart = s.items.map((it) => ({
        key: it.productId + (it.variant ? ":" + it.variant : ""),
        productId: it.productId, name: it.name, sku: it.sku, barcode: it.barcode, unit: it.unit,
        basePrice: Core.num(it.price), cost: Core.num(it.cost), taxRate: it.taxRate,
        qty: Core.num(it.qty), discountPct: it.discountPct || 0, discountFixed: it.discountFixed || 0,
      }));
      state.customer = s.customerId ? DB.getRecord("customers", s.customerId) : null;
      DB.remove("sales", s.id);
      m.close(); renderCart(); updateCustomerChip(); UI.toast("Resumed " + s.ref, "success");
    });
  }

  function render(root) {
    if (!global.Auth.can("pos.use")) { root.innerHTML = UI.emptyState("Access restricted", "Your role cannot use the Point of Sale.", "shield"); return; }
    state.held = DB.listColl("sales").filter((s) => s.status === "held");
    const query = new URLSearchParams(location.hash.split("?")[1] || "");
    state.search = query.get("q") || "";
    const cats = DB.listColl("categories");
    root.innerHTML = `
      <div class="page-head">
        <h1>Point of Sale</h1>
        <div class="spacer"></div>
        <button class="btn btn-ghost" id="scanBtn">${UI.icon("scan",15)} Scan</button>
        <button class="btn btn-ghost" id="resumeBtn">${UI.icon("hold",15)} Held (${state.held.length})</button>
      </div>
      <div class="pos">
        <div class="pos-catalog panel">
          <div class="pos-cat-head">
            <div class="pos-search">
              <span class="ic">${UI.icon("search",15)}</span>
              <input id="posSearch" value="${Core.escapeHtml(state.search)}" placeholder="Search name, SKU or scan barcode…" autocomplete="off">
            </div>
          </div>
          <div class="pos-cat-head" style="border:none">
            <div class="chip-row" id="catChips">
              <span class="cat-chip ${state.category==="all"?"active":""}" data-cat="all">All</span>
              ${cats.map((c) => `<span class="cat-chip ${state.category===c.id?"active":""}" data-cat="${c.id}">${Core.escapeHtml(c.name)}</span>`).join("")}
            </div>
          </div>
          <div class="product-grid" id="prodGrid"></div>
        </div>
        <div class="pos-cart panel">
          <div class="cart-head"><h3>Current Sale</h3><span class="muted small" id="cartCount"></span></div>
          <div class="cart-cust"><div id="cartCustChip"></div></div>
          <div class="cart-items" id="cartItems"></div>
          <div class="cart-foot" id="cartFoot"></div>
        </div>
      </div>`;

    function drawGrid() {
      const grid = document.getElementById("prodGrid");
      const list = products();
      if (!list.length) { grid.innerHTML = `<div class="empty-state" style="grid-column:1/-1">${UI.icon("box",40)}<h3>No products</h3><p>Add products in the Products module.</p></div>`; return; }
      grid.innerHTML = list.map((p) => {
        const low = Core.num(p.stock) <= Core.num(p.minStock) && Core.num(p.minStock) > 0;
        const out = Core.num(p.stock) <= 0;
        return `<button class="prod-card ${low?"low":""} ${out?"out":""}" data-id="${p.id}">
          ${prodImg(p, "pimg")}
          <div class="pname">${Core.escapeHtml(p.name)}</div>
          <div class="pprice">${Core.money(p.price)}</div>
          <div class="pstock">${Core.num(p.stock)} ${Core.escapeHtml(p.unit||"")} in stock</div>
        </button>`;
      }).join("");
      grid.querySelectorAll("[data-id]").forEach((b) => b.onclick = () => addToCart(b.dataset.id));
    }
    drawGrid();
    document.getElementById("catChips").querySelectorAll("[data-cat]").forEach((c) => c.onclick = () => {
      state.category = c.dataset.cat;
      document.querySelectorAll("#catChips .cat-chip").forEach((x) => x.classList.toggle("active", x.dataset.cat === state.category));
      drawGrid();
    });
    const search = document.getElementById("posSearch");
    search.oninput = (e) => { state.search = e.target.value; drawGrid(); };
    search.onkeydown = (e) => {
      if (e.key === "Enter") {
        const v = e.target.value.trim();
        if (v) {
          const byBar = DB.listColl("products").find((p) => (p.barcode || "").toLowerCase() === v.toLowerCase());
          if (byBar) { addToCart(byBar.id); e.target.value = ""; state.search = ""; drawGrid(); return; }
        }
      }
    };
    document.getElementById("scanBtn").onclick = () => { search.focus(); UI.toast("Scanner ready — scan or type a barcode and press Enter.", "info"); };
    document.getElementById("resumeBtn").onclick = resumeHeld;
    updateCustomerChip();
    renderCart();
  }

  global.App.register({ id: "pos", title: "Point of Sale", icon: "pos", roles: ["pos.use"], render });
})(window);
