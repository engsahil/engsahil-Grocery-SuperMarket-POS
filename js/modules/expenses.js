/* ============================================================
   expenses.js — Expense categories & recorded expenses
   ============================================================ */
(function (global) {
  "use strict";
  const DB = global.DB, Core = global.Core, UI = global.UI, Kit = global.Kit;

  function categories() {
    const ws = DB.currentContext().ws;
    return ws.settings.expenseCategories || ["Rent", "Utilities", "Salaries", "Transport", "Marketing", "Supplies", "Other"];
  }

  function render(root) {
    if (!global.Auth.can("expenses.manage")) { root.innerHTML = UI.emptyState("Access restricted", "You cannot manage expenses.", "shield"); return; }
    let search = "", page = 1, cat = "all", per = 12;

    function rows() {
      let r = DB.listColl("expenses");
      if (cat !== "all") r = r.filter((e) => e.category === cat);
      if (search) { const q = search.toLowerCase(); r = r.filter((e) => (e.note || "").toLowerCase().includes(q) || (e.category || "").toLowerCase().includes(q) || (e.ref || "").toLowerCase().includes(q)); }
      return r.sort((a, b) => new Date(b.date) - new Date(a.date));
    }
    function draw() {
      const r = rows();
      const pg = UI.paginate(r, page, per);
      const total = r.reduce((s, e) => s + Core.num(e.amount), 0);
      root.innerHTML = `
        <div class="page-head"><h1>Expenses</h1><div class="spacer"></div>
          <button class="btn btn-primary" id="addBtn">${UI.icon("plus",15)} Add Expense</button>
        </div>
        <div class="kpi-row">
          <div class="kpi"><div class="k-label">This view total</div><div class="k-val">${Core.money(total)}</div></div>
          <div class="kpi"><div class="k-label">Records</div><div class="k-val">${r.length}</div></div>
          <div class="kpi"><div class="k-label">Today</div><div class="k-val">${Core.money(todayTotal())}</div></div>
        </div>
        <div class="toolbar">
          <select class="filter-input" id="catFilter" style="max-width:180px">
            <option value="all">All categories</option>${categories().map((c) => `<option value="${c}" ${cat===c?"selected":""}>${c}</option>`).join("")}
          </select>
          <input class="filter-input" id="searchInput" placeholder="Search notes, ref…">
          <div class="spacer"></div>
          <button class="btn btn-ghost btn-sm" id="catBtn">${UI.icon("settings",14)} Categories</button>
        </div>
        ${r.length ? UI.table(
          [{t:"Ref"},{t:"Date",cls:"t-right"},{t:"Category"},{t:"Method"},{t:"Note"},{t:"Amount",cls:"t-right"},{t:"",cls:"t-right"}],
          pg.items.map((e) => `<tr>
            <td class="mono">${e.ref}</td><td class="t-right">${Core.date(e.date)}</td>
            <td><span class="pill slate">${Core.escapeHtml(e.category || "Other")}</span></td>
            <td class="muted">${Core.escapeHtml(e.method || "cash")}</td>
            <td>${Core.escapeHtml(e.note || "—")}</td>
            <td class="t-right bold">${Core.money(e.amount)}</td>
            <td class="t-right"><div class="actions">
              <button class="act" data-edit="${e.id}" title="Edit">${UI.icon("edit",15)}</button>
              <button class="act danger" data-del="${e.id}" title="Delete">${UI.icon("trash",15)}</button>
            </div></td></tr>`).join("")
        ) : UI.emptyState("No expenses", "Record your store's operating expenses here.", "expenses")}
        ${pg.total > 1 ? `<div class="flex center gap-1 mt-2"><button class="btn btn-sm btn-ghost" data-page="${pg.page-1}" ${pg.page===1?"disabled":""}>Prev</button><span class="muted small">${pg.page}/${pg.total}</span><button class="btn btn-sm btn-ghost" data-page="${pg.page+1}" ${pg.page===pg.total?"disabled":""}>Next</button></div>` : ""}`;

      root.querySelector("#addBtn").onclick = onAdd;
      root.querySelector("#catBtn").onclick = manageCats;
      root.querySelector("#catFilter").onchange = (e) => { cat = e.target.value; page = 1; draw(); };
      root.querySelector("#searchInput").oninput = (e) => { search = e.target.value; page = 1; draw(); };
      root.querySelectorAll("[data-edit]").forEach((b) => b.onclick = () => onEdit(b.dataset.edit));
      root.querySelectorAll("[data-del]").forEach((b) => b.onclick = onDelete);
      root.querySelectorAll("[data-page]").forEach((b) => b.onclick = () => { page = +b.dataset.page; draw(); });
    }

    async function onAdd() {
      const v = await Kit.formModal("Add Expense", [
        { name: "category", label: "Category", type: "select", options: categories().map((c) => ({ value: c, label: c })), required: true },
        { name: "amount", label: "Amount", type: "price", required: true, min: 0 },
        { name: "method", label: "Payment Method", type: "select", options: [{value:"cash",label:"Cash"},{value:"card",label:"Card"},{value:"bank",label:"Bank"}], required: true },
        { name: "date", label: "Date", type: "date", required: true, default: Core.todayISO() },
        { name: "note", label: "Note", type: "textarea" },
      ], {});
      if (!v) return;
      if (Core.num(v.amount) <= 0) { UI.toast("Expense amount must be greater than zero.", "warning"); return; }
      const ref = DB.nextRef("EXP", "expenses", "ref"), expenseId = DB.uid("exp"), date = new Date(v.date + "T00:00:00").toISOString();
      await DB.transaction(() => {
        DB.insert("expenses", { id: expenseId, ref, category: v.category, amount: Core.num(v.amount), method: v.method, date, note: v.note, by: global.Auth.currentUser().name, createdAt: new Date().toISOString() });
        DB.insert("cash", { id: DB.uid("cash"), type: "expense", amount: Core.num(v.amount), method: v.method, expenseId, note: v.note, ref, date, by: global.Auth.currentUser().name, createdAt: new Date().toISOString() });
      }, { intent: "expense" });
      UI.toast("Expense recorded.", "success"); draw();
    }
    async function onEdit(id) {
      const e = DB.getRecord("expenses", id); if (!e) return;
      const v = await Kit.formModal("Edit Expense", [
        { name: "category", label: "Category", type: "select", options: categories().map((c) => ({ value: c, label: c })), required: true },
        { name: "amount", label: "Amount", type: "price", required: true, min: 0 },
        { name: "method", label: "Payment Method", type: "select", options: [{value:"cash",label:"Cash"},{value:"card",label:"Card"},{value:"bank",label:"Bank"}], required: true },
        { name: "date", label: "Date", type: "date", required: true },
        { name: "note", label: "Note", type: "textarea" },
      ], { category: e.category, amount: e.amount, method: e.method, date: (e.date||"").slice(0,10), note: e.note });
      if (!v) return;
      if (Core.num(v.amount) <= 0) { UI.toast("Expense amount must be greater than zero.", "warning"); return; }
      const date = new Date(v.date + "T00:00:00").toISOString();
      await DB.transaction(() => {
        DB.update("expenses", id, { category: v.category, amount: Core.num(v.amount), method: v.method, date, note: v.note });
        const cash = DB.listColl("cash").find((c) => c.expenseId === id && c.type === "expense") || DB.listColl("cash").find((c) => c.ref === e.ref && c.type === "expense");
        if (cash) DB.update("cash", cash.id, { amount: Core.num(v.amount), method: v.method, date, note: v.note });
      }, { intent: "expense" });
      UI.toast("Updated.", "success"); draw();
    }
    async function onDelete(e) {
      const btn = e.target.closest("[data-del]"); const id = btn.dataset.del;
      const ex = DB.getRecord("expenses", id);
      const ok = await UI.confirm({ title: "Delete Expense", message: "Delete " + ex.ref + " (" + Core.money(ex.amount) + ")?", danger: true, confirmText: "Delete" });
      if (!ok) return;
      await DB.transaction(() => {
        DB.remove("expenses", id);
        const cash = DB.listColl("cash").find((c) => c.expenseId === id && c.type === "expense") || DB.listColl("cash").find((c) => c.ref === ex.ref && c.type === "expense");
        if (cash) DB.remove("cash", cash.id);
      }, { intent: "expense" });
      UI.toast("Deleted.", "success"); draw();
    }
    function manageCats() {
      const cur = categories().slice();
      const m = UI.modal({ title: "Expense Categories", body: `
        <div id="catList">${cur.map((c, i) => `<div class="flex between center mb-1"><span class="pill slate">${Core.escapeHtml(c)}</span><button class="link-btn" data-rm="${i}">remove</button></div>`).join("")}</div>
        <div class="flex gap-1 mt-2"><input class="input" id="newCat" placeholder="New category name"><button class="btn btn-primary btn-sm" id="addCat">Add</button></div>` });
      m.body.querySelector("#addCat").onclick = async () => {
        const v = m.body.querySelector("#newCat").value.trim(); if (!v) return;
        await DB.transaction(() => {
          cur.push(v); DB.currentContext().ws.settings.expenseCategories = cur;
        }, { intent: "expense_categories" });
        m.close(); manageCats();
      };
      m.body.querySelectorAll("[data-rm]").forEach((b) => b.onclick = async () => {
        await DB.transaction(() => {
          cur.splice(+b.dataset.rm, 1); DB.currentContext().ws.settings.expenseCategories = cur;
        }, { intent: "expense_categories" });
        m.close(); manageCats();
      });
    }
    function todayTotal() {
      const t = new Date(); t.setHours(0,0,0,0);
      return DB.listColl("expenses").filter((e) => new Date(e.date) >= t).reduce((s, e) => s + Core.num(e.amount), 0);
    }
    draw();
  }

  global.App.register({ id: "expenses", title: "Expenses", icon: "expenses", roles: ["expenses.manage"], render });
})(window);
