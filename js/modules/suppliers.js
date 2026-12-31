/* ============================================================
   suppliers.js — Supplier profiles, ledger & outstanding balances
   ============================================================ */
(function (global) {
  "use strict";
  const DB = global.DB, Core = global.Core, UI = global.UI, Kit = global.Kit;

  function render(root) {
    Kit.entityPage({
      title: "Suppliers", collection: "suppliers",
      canView: "purchases.manage", canManage: "suppliers.manage",
      searchFields: ["name", "phone", "email"],
      addLabel: "Add Supplier", addTitle: "Add Supplier", emptyTitle: "No suppliers",
      emptyText: "Add suppliers to record purchases and track payables.",
      searchPlaceholder: "Search suppliers…",
      formFields: [
        { name: "name", label: "Supplier Name", required: true },
        { name: "contact", label: "Contact Person" },
        { name: "phone", label: "Phone", type: "tel" },
        { name: "email", label: "Email", type: "email" },
        { name: "address", label: "Address", type: "textarea" },
        { name: "taxId", label: "Tax / NTN ID" },
      ],
      columns: [
        { label: "Supplier", render: (r) => `<div class="bold">${Core.escapeHtml(r.name)}</div><div class="muted small">${Core.escapeHtml(r.contact || "")}</div>` },
        { label: "Contact", render: (r) => `<div>${Core.escapeHtml(r.phone || "—")}</div><div class="muted small">${Core.escapeHtml(r.email || "")}</div>` },
        { label: "Purchases", render: (r) => purchaseCount(r.id) },
        { label: "Outstanding", render: (r) => `<span class="bold" style="color:${Core.num(r.balance) > 0 ? "var(--warning)" : "var(--text)"}">${Core.money(r.balance || 0)}</span>` },
      ],
      rowActions: (r) => `<button class="act" data-ledger="${r.id}" title="View ledger">${UI.icon("file",15)}</button>`,
      bindRowActions: (root, draw) => {
        root.querySelectorAll("[data-ledger]").forEach((b) => b.onclick = (e) => { e.stopPropagation(); openLedger(b.dataset.ledger); });
      },
      makeRecord: (v, existing) => ({ name: v.name, contact: v.contact, phone: v.phone, email: v.email, address: v.address, taxId: v.taxId, balance: existing ? existing.balance : 0, createdAt: existing ? existing.createdAt : new Date().toISOString() }),
      onChange: recalcBalances,
      onDelete: (r) => {
        if (DB.listColl("purchases").some((p) => p.supplierId === r.id)) { UI.toast("This supplier has purchase history and cannot be deleted.", "warning"); return false; }
      },
    })(root);
  }

  function purchaseCount(supId) {
    const n = DB.listColl("purchases").filter((p) => p.supplierId === supId).length;
    return `<span class="pill gray">${n}</span>`;
  }

  function recalcBalances() {
    DB.listColl("suppliers").forEach((s) => {
      const due = DB.listColl("purchases").filter((p) => p.supplierId === s.id)
        .reduce((a, p) => a + Core.num(p.balance), 0);
      DB.update("suppliers", s.id, { balance: due });
    });
  }

  function openLedger(supId) {
    const s = DB.getRecord("suppliers", supId); if (!s) return;
    const purchases = DB.listColl("purchases").filter((p) => p.supplierId === supId).sort((a, b) => new Date(b.date) - new Date(a.date));
    const payments = DB.listColl("cash").filter((c) => c.type === "supplier_pay" && c.ref2 === supId);
    const m = UI.modal({ title: "Supplier Ledger — " + s.name, wide: true,
      body: `
      <div class="kpi-row">
        <div class="kpi"><div class="k-label">Total Purchased</div><div class="k-val">${Core.money(purchases.reduce((a, p) => a + Core.num(p.total), 0))}</div></div>
        <div class="kpi"><div class="k-label">Total Paid</div><div class="k-val" style="color:var(--success)">${Core.money(purchases.reduce((a, p) => a + Core.num(p.paid), 0))}</div></div>
        <div class="kpi"><div class="k-label">Outstanding</div><div class="k-val" style="color:var(--warning)">${Core.money(s.balance || 0)}</div></div>
      </div>
      <div class="section-title">Purchase History</div>
      ${UI.table([{t:"Ref"},{t:"Date",cls:"t-right"},{t:"Total",cls:"t-right"},{t:"Paid",cls:"t-right"},{t:"Balance",cls:"t-right"}],
        purchases.map((p) => `<tr><td class="mono">${p.ref}</td><td class="t-right">${Core.date(p.date)}</td><td class="t-right">${Core.money(p.total)}</td><td class="t-right">${Core.money(p.paid)}</td><td class="t-right">${Core.money(p.balance)}</td></tr>`).join("")
      )}
      <div class="mt-2"><button class="btn btn-primary btn-sm" id="paySup">${UI.icon("cash",14)} Record Payment</button></div>` });
    m.body.querySelector("#paySup").onclick = () => recordPayment(s, m);
  }

  async function recordPayment(s, ledgerModal) {
    const current = DB.getRecord("suppliers", s.id) || s;
    const v = await Kit.formModal("Supplier Payment", [
      { name: "amount", label: "Amount paid", type: "price", required: true, min: 0.01, help: "Outstanding: " + Core.money(current.balance || 0) },
      { name: "method", label: "Payment method", type: "select", options: [{ value: "cash", label: "Cash" }, { value: "card", label: "Card" }, { value: "bank", label: "Bank" }, { value: "wallet", label: "Wallet" }], default: "cash", required: true },
    ], { amount: "", method: "cash" });
    if (!v) return;
    const amt = Core.num(v.amount);
    if (amt <= 0) { UI.toast("Enter a payment greater than zero.", "warning"); return; }
    if (amt > Core.num(current.balance) + 0.001) { UI.toast("Payment cannot exceed the supplier's outstanding balance.", "warning"); return; }
    await DB.transaction(() => {
      const ref = DB.nextRef("PAY", "cash", "ref"), now = new Date().toISOString();
      DB.insert("cash", { id: DB.uid("cash"), type: "supplier_pay", amount: amt, method: v.method, note: "Payment to " + s.name, ref, ref2: s.id, date: now, by: global.Auth.currentUser().name, createdAt: now });
      let remaining = amt;
      const purchases = DB.listColl("purchases").filter((p) => p.supplierId === s.id && Core.num(p.balance) > 0).sort((a, b) => new Date(a.date) - new Date(b.date));
      for (const p of purchases) {
        if (remaining <= 0) break;
        const pay = Math.min(remaining, Core.num(p.balance));
        DB.update("purchases", p.id, { paid: Core.num(p.paid) + pay, balance: Core.num(p.balance) - pay });
        remaining = Core.round2(remaining - pay);
      }
      recalcBalances();
    }, { intent: "supplier_payment" });
    UI.toast("Payment recorded.", "success");
    ledgerModal.close(); openLedger(s.id);
  }

  global.App.register({ id: "suppliers", title: "Suppliers", icon: "suppliers", roles: ["purchases.manage"], render });
})(window);
