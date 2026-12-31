/* ============================================================
   customers.js — Customer profiles, ledger, credit & loyalty
   ============================================================ */
(function (global) {
  "use strict";
  const DB = global.DB, Core = global.Core, UI = global.UI, Kit = global.Kit;

  function render(root) {
    Kit.entityPage({
      title: "Customers", collection: "customers",
      canView: "customers.manage", canManage: "customers.manage",
      searchFields: ["name", "phone", "email"],
      addLabel: "Add Customer", addTitle: "Add Customer", emptyTitle: "No customers",
      emptyText: "Add customers to track credit, balances and loyalty.",
      searchPlaceholder: "Search customers…",
      formFields: [
        { name: "name", label: "Customer Name", required: true },
        { name: "phone", label: "Phone", type: "tel" },
        { name: "email", label: "Email", type: "email" },
        { name: "address", label: "Address", type: "textarea" },
        { name: "creditLimit", label: "Credit Limit", type: "price", default: 0 },
      ],
      columns: [
        { label: "Customer", render: (r) => `<div class="bold">${Core.escapeHtml(r.name)}</div><div class="muted small">${Core.escapeHtml(r.phone || "")}</div>` },
        { label: "Email", render: (r) => `<span class="muted">${Core.escapeHtml(r.email || "—")}</span>` },
        { label: "Loyalty", render: (r) => `<span class="pill blue">${Core.num(r.loyaltyPoints || 0)} pts</span>` },
        { label: "Balance", render: (r) => `<span class="bold" style="color:${Core.num(r.balance) > 0 ? "var(--warning)" : "var(--text)"}">${Core.money(r.balance || 0)}</span>` },
      ],
      rowActions: (r) => `<button class="act" data-ledger="${r.id}" title="Ledger">${UI.icon("file",15)}</button>`,
      bindRowActions: (root) => {
        root.querySelectorAll("[data-ledger]").forEach((b) => b.onclick = (e) => { e.stopPropagation(); openLedger(b.dataset.ledger); });
      },
      makeRecord: (v, existing) => ({ name: v.name, phone: v.phone, email: v.email, address: v.address, creditLimit: Core.num(v.creditLimit), balance: existing ? existing.balance : 0, loyaltyPoints: existing ? (existing.loyaltyPoints || 0) : 0, createdAt: existing ? existing.createdAt : new Date().toISOString() }),
      onDelete: (r) => {
        if (DB.listColl("sales").some((s) => s.customerId === r.id)) { UI.toast("This customer has sales history and cannot be deleted.", "warning"); return false; }
      },
    })(root);
  }

  function openLedger(custId) {
    const c = DB.getRecord("customers", custId); if (!c) return;
    const sales = DB.listColl("sales").filter((s) => s.customerId === custId).sort((a, b) => new Date(b.date) - new Date(a.date));
    const payins = DB.listColl("cash").filter((x) => x.type === "customer_pay" && x.ref2 === custId);
    const m = UI.modal({ title: "Customer Ledger — " + c.name, wide: true,
      body: `
      <div class="kpi-row">
        <div class="kpi"><div class="k-label">Total Sales</div><div class="k-val">${Core.money(sales.reduce((a, s) => a + Core.num(s.total), 0))}</div></div>
        <div class="kpi"><div class="k-label">Paid</div><div class="k-val" style="color:var(--success)">${Core.money(sales.reduce((a, s) => a + Core.num(s.paid), 0))}</div></div>
        <div class="kpi"><div class="k-label">Outstanding</div><div class="k-val" style="color:var(--warning)">${Core.money(c.balance || 0)}</div></div>
        <div class="kpi"><div class="k-label">Loyalty</div><div class="k-val">${Core.num(c.loyaltyPoints || 0)}</div></div>
      </div>
      <div class="section-title">Sales History</div>
      ${UI.table([{t:"Ref"},{t:"Date",cls:"t-right"},{t:"Total",cls:"t-right"},{t:"Paid",cls:"t-right"},{t:"Balance",cls:"t-right"}],
        sales.map((s) => `<tr><td class="mono">${s.ref}</td><td class="t-right">${Core.date(s.date)}</td><td class="t-right">${Core.money(s.total)}</td><td class="t-right">${Core.money(s.paid)}</td><td class="t-right">${Core.money(Core.saleBalance(s))}</td></tr>`).join("")
      )}
      <div class="mt-2"><button class="btn btn-primary btn-sm" id="payCust">${UI.icon("cash",14)} Record Payment</button></div>` });
    m.body.querySelector("#payCust").onclick = () => recordPayment(c, m);
  }

  async function recordPayment(c, ledgerModal) {
    const outstanding = Core.customerBalance(c.id);
    const v = await Kit.formModal("Customer Payment", [
      { name: "amount", label: "Amount received", type: "price", required: true, min: 0.01, help: "Outstanding: " + Core.money(outstanding) },
      { name: "method", label: "Payment method", type: "select", options: [{ value: "cash", label: "Cash" }, { value: "card", label: "Card" }, { value: "bank", label: "Bank" }, { value: "wallet", label: "Wallet" }], default: "cash", required: true },
    ], { amount: "", method: "cash" });
    if (!v) return;
    const amt = Core.num(v.amount);
    if (amt <= 0) { UI.toast("Enter an amount greater than zero.", "warning"); return; }
    if (amt > outstanding + 0.001) { UI.toast("Payment cannot exceed the customer's outstanding balance.", "warning"); return; }
    await DB.transaction(() => {
      const ref = DB.nextRef("CPAY", "cash", "ref"), now = new Date().toISOString();
      DB.insert("cash", { id: DB.uid("cash"), type: "customer_pay", amount: amt, method: v.method, note: "Payment from " + c.name, ref, ref2: c.id, date: now, by: global.Auth.currentUser().name, createdAt: now });
      let remaining = amt;
      const sales = DB.listColl("sales").filter((s) => s.customerId === c.id && (s.status === "completed" || s.status === "credit") && Core.saleBalance(s) > 0).sort((a, b) => new Date(a.date) - new Date(b.date));
      for (const s of sales) {
        if (remaining <= 0) break;
        const pay = Math.min(remaining, Core.saleBalance(s));
        DB.update("sales", s.id, { paid: Core.num(s.paid) + pay });
        Core.refreshSale(s.id);
        remaining = Core.round2(remaining - pay);
      }
      Core.recalcCustomer(c.id);
    }, { intent: "customer_payment" });
    UI.toast("Payment recorded.", "success");
    ledgerModal.close(); openLedger(c.id);
  }

  global.App.register({ id: "customers", title: "Customers", icon: "customers", roles: ["customers.manage"], render });
})(window);
