/* ============================================================
   cash.js — Cash drawer, opening/in/out, shifts & reconciliation
   ============================================================ */
(function (global) {
  "use strict";
  const DB = global.DB, Core = global.Core, UI = global.UI, Kit = global.Kit;

  const INFLOW = ["opening", "in", "sale", "customer_pay"];
  const OUTFLOW = ["out", "expense", "supplier_pay"];
  const isOutflow = (type) => OUTFLOW.includes(type);

  function totals(list) {
    // Non-cash methods remain in the ledger for audit, but do not affect the
    // physical drawer position.
    const cashList = list.filter((c) => !c.method || c.method === "cash");
    const income = cashList.filter((c) => INFLOW.includes(c.type)).reduce((s, c) => s + Core.num(c.amount), 0);
    const outgoing = cashList.filter((c) => isOutflow(c.type)).reduce((s, c) => s + Core.num(c.amount), 0);
    return { income, outgoing, position: income - outgoing };
  }

  function render(root) {
    if (!global.Auth.can("cash.manage")) { root.innerHTML = UI.emptyState("Access restricted", "You cannot manage cash.", "shield"); return; }
    let tab = "drawer";

    function ensureShift(openingAmount) {
      const user = global.Auth.currentUser();
      let shift = DB.listColl("shifts").find((s) => !s.closedAt && s.cashier === user.name);
      if (!shift) {
        shift = { id: DB.uid("shift"), cashier: user.name, openedAt: new Date().toISOString(), opening: Core.num(openingAmount || 0) };
        DB.insert("shifts", shift);
      } else if (Core.num(openingAmount) > 0 && !Core.num(shift.opening)) {
        DB.update("shifts", shift.id, { opening: Core.num(openingAmount) });
      }
      return shift;
    }

    function draw() {
      const cash = DB.listColl("cash");
      const t = totals(cash);
      root.innerHTML = `
        <div class="page-head"><h1>Cash Management</h1><div class="spacer"></div>
          <button class="btn btn-ghost" id="openBtn">${UI.icon("cash",15)} Opening</button>
          <button class="btn btn-ghost" id="inBtn">${UI.icon("plus",15)} Cash In</button>
          <button class="btn btn-ghost" id="outBtn">${UI.icon("x",15)} Cash Out</button>
          <button class="btn btn-primary" id="closeBtn">${UI.icon("check",15)} Reconcile</button>
        </div>
        <div class="kpi-row">
          <div class="kpi"><div class="k-label">Expected Position</div><div class="k-val">${Core.money(t.position)}</div></div>
          <div class="kpi"><div class="k-label">Total In</div><div class="k-val" style="color:var(--success)">${Core.money(t.income)}</div></div>
          <div class="kpi"><div class="k-label">Total Out</div><div class="k-val" style="color:var(--danger)">${Core.money(t.outgoing)}</div></div>
          <div class="kpi"><div class="k-label">Movements</div><div class="k-val">${cash.length}</div></div>
        </div>
        <div class="tabs">
          <div class="tab ${tab === "drawer" ? "active" : ""}" data-tab="drawer">Cash Drawer</div>
          <div class="tab ${tab === "shifts" ? "active" : ""}" data-tab="shifts">Shift History</div>
        </div>
        <div id="cashBody"></div>`;
      root.querySelectorAll("[data-tab]").forEach((el) => el.onclick = () => { tab = el.dataset.tab; draw(); });
      root.querySelector("#openBtn").onclick = () => entry("opening");
      root.querySelector("#inBtn").onclick = () => entry("in");
      root.querySelector("#outBtn").onclick = () => entry("out");
      root.querySelector("#closeBtn").onclick = () => reconcile();
      const body = root.querySelector("#cashBody");
      if (tab === "drawer") body.innerHTML = drawerTable(cash);
      if (tab === "shifts") body.innerHTML = shiftsTable();
    }

    function typeLabel(type) {
      return ({ opening: "Opening", in: "Cash In", out: "Cash Out", sale: "Sale", expense: "Expense", supplier_pay: "Supplier Pay", customer_pay: "Customer Pay" })[type] || type;
    }
    function typePill(type) {
      const colors = { opening: "slate", in: "green", out: "red", sale: "blue", expense: "red", supplier_pay: "amber", customer_pay: "blue" };
      return `<span class="pill ${colors[type] || "gray"}">${typeLabel(type)}</span>`;
    }
    function drawerTable(cash) {
      const list = cash.slice().sort((a, b) => new Date(b.date) - new Date(a.date)).slice(0, 200);
      if (!list.length) return UI.emptyState("No cash movements", "Record opening cash to begin tracking the drawer.", "cash");
      return UI.table(
        [{ t: "Date" }, { t: "Type" }, { t: "Reference" }, { t: "Note" }, { t: "Amount", cls: "t-right" }],
        list.map((c) => `<tr><td>${Core.dateTime(c.date)}</td><td>${typePill(c.type)}</td><td class="mono">${Core.escapeHtml(c.ref || "—")}</td><td class="muted">${Core.escapeHtml(c.note || "")}</td><td class="t-right bold" style="color:${isOutflow(c.type) ? "var(--danger)" : "var(--success)"}">${isOutflow(c.type) ? "-" : "+"}${Core.money(c.amount)}</td></tr>`).join("")
      );
    }
    function shiftsTable() {
      const shifts = DB.listColl("shifts").sort((a, b) => new Date(b.openedAt) - new Date(a.openedAt));
      if (!shifts.length) return UI.emptyState("No shifts", "Opening the drawer starts a shift.", "coffee");
      return UI.table(
        [{ t: "Cashier" }, { t: "Opened" }, { t: "Closed" }, { t: "Opening", cls: "t-right" }, { t: "Expected", cls: "t-right" }, { t: "Actual", cls: "t-right" }, { t: "Difference", cls: "t-right" }, { t: "Status" }],
        shifts.map((s) => `<tr><td>${Core.escapeHtml(s.cashier || "")}</td><td>${Core.dateTime(s.openedAt)}</td><td>${s.closedAt ? Core.dateTime(s.closedAt) : '<span class="muted">open</span>'}</td><td class="t-right">${Core.money(s.opening)}</td><td class="t-right">${Core.money(s.expected || 0)}</td><td class="t-right">${s.actual != null ? Core.money(s.actual) : "—"}</td><td class="t-right" style="color:${Core.num(s.difference) > 0 ? "var(--success)" : Core.num(s.difference) < 0 ? "var(--danger)" : "var(--text)"}">${s.difference != null ? Core.money(s.difference) : "—"}</td><td>${s.closedAt ? '<span class="pill gray">Closed</span>' : '<span class="pill green">Open</span>'}</td></tr>`).join("")
      );
    }

    async function entry(type) {
      const title = type === "opening" ? "Opening Cash" : type === "in" ? "Cash In" : "Cash Out";
      if (type === "opening" && DB.listColl("shifts").some((s) => !s.closedAt && s.cashier === global.Auth.currentUser().name)) {
        UI.toast("A shift is already open. Use Cash In or Cash Out instead.", "warning"); return;
      }
      const v = await Kit.formModal(title, [
        { name: "amount", label: "Amount", type: "price", required: true, min: 0.01 },
        { name: "note", label: "Note", type: "textarea", placeholder: "Reason for this movement" },
      ], {});
      if (!v) return;
      const amount = Core.num(v.amount);
      if (amount <= 0) { UI.toast("Enter an amount greater than zero.", "warning"); return; }
      await DB.transaction(() => {
        const shift = ensureShift(type === "opening" ? amount : 0);
        const ref = DB.nextRef("CSH", "cash", "ref");
        DB.insert("cash", { id: DB.uid("cash"), type, amount, note: v.note, ref, shiftId: shift.id, date: new Date().toISOString(), by: global.Auth.currentUser().name, createdAt: new Date().toISOString() });
        DB.logActivity("cash", title + " " + Core.money(amount));
      }, { intent: "cash" });
      UI.toast(title + " recorded.", "success"); draw();
    }

    async function reconcile() {
      const t = totals(DB.listColl("cash"));
      const expected = t.position;
      const user = global.Auth.currentUser();
      let shift = DB.listColl("shifts").find((s) => !s.closedAt && s.cashier === user.name);
      if (!shift) shift = { id: DB.uid("shift"), cashier: user.name, openedAt: new Date().toISOString(), opening: 0 };
      const m = UI.modal({ title: "Shift Reconciliation", wide: false,
        body: `<div class="kpi-row"><div class="kpi"><div class="k-label">Expected</div><div class="k-val">${Core.money(expected)}</div></div></div>
          <div class="field"><label>Actual Cash Counted</label><input class="input" type="number" step="0.01" min="0" id="actualCash" placeholder="${expected.toFixed(2)}"></div>
          <div class="field"><label>Notes</label><input class="input" id="closeNote" placeholder="Optional"></div>`,
        foot: `<button class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="closeShift">${UI.icon("check",15)} Close Shift</button>` });
      m.body.querySelector("#closeShift").onclick = async () => {
        const raw = m.body.querySelector("#actualCash").value;
        if (raw === "") { UI.toast("Enter the actual counted cash.", "warning"); return; }
        const actual = Core.num(raw);
        if (actual < 0) { UI.toast("Actual cash cannot be negative.", "warning"); return; }
        const diff = actual - expected;
        await DB.transaction(() => {
          if (DB.getRecord("shifts", shift.id)) DB.update("shifts", shift.id, { closedAt: new Date().toISOString(), expected, actual, difference: diff, note: m.body.querySelector("#closeNote").value });
          else DB.insert("shifts", { ...shift, closedAt: new Date().toISOString(), expected, actual, difference: diff, note: m.body.querySelector("#closeNote").value });
          DB.logActivity("cash", "Shift closed — expected " + Core.money(expected) + ", actual " + Core.money(actual) + ", difference " + Core.money(diff));
          if (Math.abs(diff) > 0.01) UI.notify("system", "Cash Variance", "Shift closed with variance " + Core.money(diff), "cash");
        }, { intent: "cash" });
        UI.toast("Shift closed. Difference: " + Core.money(diff), "success"); m.close(); draw();
      };
    }

    draw();
  }

  global.App.register({ id: "cash", title: "Cash Management", icon: "cash", roles: ["cash.manage"], render });
})(window);
