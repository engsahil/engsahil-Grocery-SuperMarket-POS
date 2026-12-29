/* ============================================================
   reports.js — Sales, profit, tax, payment, inventory & finance reports
   Every figure is derived from persisted business records.
   ============================================================ */
(function (global) {
  "use strict";
  const DB = global.DB, Core = global.Core, UI = global.UI, Charts = global.Charts;

  function inputDate(d) {
    const x = new Date(d);
    const local = new Date(x.getTime() - x.getTimezoneOffset() * 60000);
    return local.toISOString().slice(0, 10);
  }
  function atStart(dateStr) { const d = new Date(dateStr + "T00:00:00"); d.setHours(0,0,0,0); return d; }
  function atEnd(dateStr) { const d = new Date(dateStr + "T23:59:59.999"); return d; }
  function inRange(d, start, end) { const x = new Date(d); return x >= start && x <= end; }
  function sum(list, fn) { return list.reduce((s, x) => s + Core.num(fn(x)), 0); }
  function pct(part, whole) { return whole ? (part / whole) * 100 : 0; }

  function render(root) {
    if (!global.Auth.can("reports.view")) { root.innerHTML = UI.emptyState("Access restricted", "Your role cannot view reports.", "shield"); return; }
    const today = new Date();
    let from = inputDate(new Date(today.getFullYear(), today.getMonth(), today.getDate() - 29));
    let to = inputDate(today);
    let tab = "overview";
    let range = "custom";

    function draw() {
      const start = atStart(from), end = atEnd(to);
      const sales = DB.listColl("sales").filter((s) => (s.status === "completed" || s.status === "credit") && inRange(s.date, start, end));
      const returns = DB.listColl("returns").filter((r) => r.type === "sales" && inRange(r.date, start, end));
      const expenses = DB.listColl("expenses").filter((e) => inRange(e.date, start, end));
      const purchases = DB.listColl("purchases").filter((p) => inRange(p.date, start, end));
      const products = DB.listColl("products").filter((p) => p.status !== "archived");
      const gross = sum(sales, (s) => s.total);
      const refunded = sum(returns, (r) => r.amount);
      const returnCost = sum(returns, (r) => sum(r.items || [], (it) => Core.num(it.cost) * Core.num(it.qty)));
      const returnTax = sum(returns, (r) => sum(r.items || [], (it) => it.tax));
      const netSales = Math.max(0, gross - refunded);
      const tax = Math.max(0, sum(sales, (s) => s.tax) - returnTax);
      const cost = Math.max(0, sum(sales, (s) => sum(s.items || [], (it) => Core.num(it.cost) * Core.num(it.qty))) - returnCost);
      const grossProfit = netSales - cost;
      const expenseTotal = sum(expenses, (e) => e.amount);
      const netProfit = grossProfit - expenseTotal;
      const outstanding = DB.listColl("sales").filter((s) => s.status === "completed" || s.status === "credit").reduce((total, s) => total + Core.saleBalance(s), 0);
      const avg = sales.length ? gross / sales.length : 0;
      const paymentMap = {};
      const addPayment = (method, amount) => { const key = method || "cash"; paymentMap[key] = (paymentMap[key] || 0) + Core.num(amount); };
      DB.listColl("sales").forEach((s) => {
        if (!inRange(s.date, start, end)) return;
        const payments = (s.payments && s.payments.length) ? s.payments : (s.paid ? [{ method: s.paymentMethod || "cash", amount: s.paid }] : []);
        payments.forEach((p) => addPayment(p.method, p.amount));
      });
      DB.listColl("cash").filter((c) => c.type === "customer_pay" && inRange(c.date, start, end)).forEach((c) => addPayment(c.method, c.amount));
      const paymentRows = Object.keys(paymentMap).map((k) => ({ label: k.charAt(0).toUpperCase() + k.slice(1), value: paymentMap[k] }));
      const daily = [];
      const cursor = new Date(start);
      while (cursor <= end) {
        const next = new Date(cursor); next.setDate(next.getDate() + 1);
        const value = sum(sales.filter((s) => { const d = new Date(s.date); return d >= cursor && d < next; }), (s) => s.total);
        daily.push({ label: (cursor.getMonth() + 1) + "/" + cursor.getDate(), value });
        cursor.setDate(cursor.getDate() + 1);
      }
      const productMap = {};
      sales.forEach((s) => (s.items || []).forEach((it) => {
        const key = it.productId || it.name;
        productMap[key] = productMap[key] || { name: it.name, qty: 0, revenue: 0, cost: 0 };
        productMap[key].qty += Core.num(it.qty);
        productMap[key].revenue += Core.num(it.total);
        productMap[key].cost += Core.num(it.cost) * Core.num(it.qty);
      }));
      returns.forEach((r) => (r.items || []).forEach((it) => {
        const key = it.productId || it.name;
        productMap[key] = productMap[key] || { name: it.name, qty: 0, revenue: 0, cost: 0 };
        productMap[key].qty -= Core.num(it.qty);
        productMap[key].revenue -= Core.num(it.total);
        productMap[key].cost -= Core.num(it.cost) * Core.num(it.qty);
      }));
      const top = Object.values(productMap).filter((x) => Math.abs(x.qty) > 0.0001 || Math.abs(x.revenue) > 0.0001).sort((a, b) => b.revenue - a.revenue).slice(0, 10);
      const categoryMap = {};
      top.forEach((x) => {
        const p = DB.listColl("products").find((prod) => prod.name === x.name);
        const cat = p && p.categoryId ? DB.getRecord("categories", p.categoryId) : null;
        const name = cat ? cat.name : "Uncategorized";
        categoryMap[name] = (categoryMap[name] || 0) + x.revenue;
      });
      const categories = Object.keys(categoryMap).map((k) => ({ label: k, value: categoryMap[k] }));
      const low = products.filter((p) => Core.num(p.minStock) > 0 && Core.num(p.stock) <= Core.num(p.minStock));
      const expired = products.filter((p) => p.expiryDate && new Date(p.expiryDate) < new Date() && Core.num(p.stock) > 0);
      const expiring = products.filter((p) => p.expiryDate && new Date(p.expiryDate) >= new Date() && (new Date(p.expiryDate) - Date.now()) / 86400000 <= 30 && Core.num(p.stock) > 0);
      const valuation = Core.Calc.inventoryValuation(products);
      const cash = DB.listColl("cash").filter((c) => (!c.method || c.method === "cash") && inRange(c.date, start, end));
      const cashIn = sum(cash.filter((c) => ["opening", "in", "sale", "customer_pay"].includes(c.type)), (c) => c.amount);
      const cashOut = sum(cash.filter((c) => ["out", "expense", "supplier_pay"].includes(c.type)), (c) => c.amount);

      root.innerHTML = `<div id="print-area">
        <div class="page-head"><h1>Reports</h1><div class="spacer"></div>
          <button class="btn btn-ghost" id="printReport">${UI.icon("printer",15)} Print</button>
          <button class="btn btn-primary" id="exportReport">${UI.icon("download",15)} Export CSV</button>
        </div>
        <div class="toolbar report-filters">
          <div class="field" style="margin:0"><label>From</label><input class="filter-input" type="date" id="reportFrom" value="${from}"></div>
          <div class="field" style="margin:0"><label>To</label><input class="filter-input" type="date" id="reportTo" value="${to}"></div>
          <select class="filter-input" id="reportRange" style="max-width:170px">
            <option value="custom" ${range==="custom"?"selected":""}>Custom range</option><option value="today" ${range==="today"?"selected":""}>Today</option><option value="week" ${range==="week"?"selected":""}>Last 7 days</option><option value="month" ${range==="month"?"selected":""}>Last 30 days</option><option value="year" ${range==="year"?"selected":""}>This year</option>
          </select>
          <button class="btn btn-primary btn-sm" id="applyRange">Apply</button>
          <div class="spacer"></div><span class="muted small">${Core.date(start)} – ${Core.date(end)}</span>
        </div>
        <div class="tabs">
          ${tabButton("overview", "Overview")}${tabButton("sales", "Sales & Tax")}${tabButton("inventory", "Inventory")}${tabButton("finance", "Finance")}
        </div>
        ${tab === "overview" ? overviewHtml() : tab === "sales" ? salesHtml() : tab === "inventory" ? inventoryHtml() : financeHtml()}
      </div>`;
      root.querySelectorAll("[data-report-tab]").forEach((b) => b.onclick = () => { tab = b.dataset.reportTab; draw(); });
      root.querySelector("#applyRange").onclick = () => {
        const f = root.querySelector("#reportFrom").value, t = root.querySelector("#reportTo").value;
        if (!f || !t || atStart(f) > atEnd(t)) { UI.toast("Choose a valid date range.", "warning"); return; }
        from = f; to = t; range = "custom"; draw();
      };
      root.querySelector("#reportRange").onchange = (e) => setRange(e.target.value);
      root.querySelector("#printReport").onclick = () => window.print();
      root.querySelector("#exportReport").onclick = () => exportCsv({ sales, returns, expenses, purchases, products, from, to, gross, netSales, refunded, returnTax, returnCost, expenseTotal, grossProfit, netProfit, paymentMap, top, low, expired, expiring, valuation });

      function tabButton(id, label) { return `<div class="tab ${tab === id ? "active" : ""}" data-report-tab="${id}">${label}</div>`; }
      function overviewHtml() {
        return `<div class="stat-grid mb-3">
          ${reportStat("sales", "Gross Sales", Core.money(gross), sales.length + " transactions")}
          ${reportStat("trendup", "Net Sales", Core.money(netSales), "After " + Core.money(refunded) + " returns")}
          ${reportStat("dollar", "Gross Profit", Core.money(grossProfit), "Before operating expenses")}
          ${reportStat("expenses", "Net Profit", Core.money(netProfit), "After " + Core.money(expenseTotal) + " expenses")}
          ${reportStat("receipt", "Avg. Transaction", Core.money(avg), "Gross sales ÷ transactions")}
        </div>
        <div class="grid cols-2">
          <div class="panel"><div class="panel-head"><h3>Sales Trend</h3><span class="sub">Daily gross sales</span></div><div class="panel-body">${daily.some((d) => d.value > 0) ? Charts.lineChart(daily, { height: 220 }) : UI.emptyState("No sales in range", "Choose another period or make a sale at the POS.", "trendup")}</div></div>
          <div class="panel"><div class="panel-head"><h3>Payment Methods</h3></div><div class="panel-body">${paymentRows.length ? `<div class="flex center gap-3 wrap"><div>${Charts.donut(paymentRows, { size: 150, center: Core.money(sum(paymentRows, (x) => x.value)), sub: "collected" })}</div><div>${paymentRows.map((p) => `<div class="flex between center mb-1"><span>${Core.escapeHtml(p.label)}</span><b>${Core.money(p.value)}</b></div>`).join("")}</div></div>` : '<div class="muted">No payments recorded in this period.</div>'}</div></div>
        </div>
        <div class="panel mt-3"><div class="panel-head"><h3>Top Products by Revenue</h3></div><div class="panel-body">${top.length ? UI.table([{t:"Product"},{t:"Qty sold",cls:"t-right"},{t:"Revenue",cls:"t-right"},{t:"Gross profit",cls:"t-right"}], top.map((p) => `<tr><td class="bold">${Core.escapeHtml(p.name)}</td><td class="t-right">${Core.num(p.qty)}</td><td class="t-right">${Core.money(p.revenue)}</td><td class="t-right">${Core.money(p.revenue - p.cost)}</td></tr>`).join("")) : UI.emptyState("No product sales", "Product performance appears after a sale.", "products")}</div></div>`;
      }
      function salesHtml() {
        return `<div class="grid cols-2">
          <div class="panel"><div class="panel-head"><h3>Sales & Tax Summary</h3></div><div class="panel-body">
            ${kv("Gross sales", Core.money(gross))}${kv("Returns / refunds", Core.money(refunded))}${kv("Net sales", Core.money(netSales), true)}${kv("Tax collected", Core.money(tax))}${kv("Outstanding customer balance", Core.money(outstanding))}${kv("Transactions", sales.length)}
          </div></div>
          <div class="panel"><div class="panel-head"><h3>Revenue by Category</h3></div><div class="panel-body">${categories.length ? `<div class="flex center gap-3 wrap"><div>${Charts.donut(categories, { size: 160, center: categories.length + "", sub: "categories" })}</div><div>${categories.map((c) => `<div class="flex between center mb-1"><span>${Core.escapeHtml(c.label)}</span><b>${Core.money(c.value)}</b></div>`).join("")}</div></div>` : '<div class="muted">No categorized sales in this period.</div>'}</div></div>
        </div>
        <div class="panel mt-3"><div class="panel-head"><h3>Sales in Period</h3></div><div class="panel-body" style="padding:0">${sales.length ? UI.table([{t:"Ref"},{t:"Date"},{t:"Customer"},{t:"Total",cls:"t-right"},{t:"Paid",cls:"t-right"},{t:"Balance",cls:"t-right"}], sales.slice().sort((a,b)=>new Date(b.date)-new Date(a.date)).map((s) => `<tr><td class="mono">${s.ref}</td><td>${Core.dateTime(s.date)}</td><td>${Core.escapeHtml(s.customerName||"Walk-in")}</td><td class="t-right">${Core.money(s.total)}</td><td class="t-right">${Core.money(s.paid)}</td><td class="t-right">${Core.money(Core.saleBalance(s))}</td></tr>`).join("")) : UI.emptyState("No sales", "No completed sales in this period.", "sales")}</div></div>`;
      }
      function inventoryHtml() {
        return `<div class="stat-grid mb-3">${reportStat("inventory", "Inventory Value", Core.money(valuation), products.length + " active products")}${reportStat("alert", "Low Stock", low.length, "At or below minimum")}${reportStat("clock", "Expiring ≤30d", expiring.length, "Stock with approaching expiry")}${reportStat("archive", "Expired", expired.length, "Requires review")}</div>
          <div class="grid cols-2"><div class="panel"><div class="panel-head"><h3>Low Stock</h3></div><div class="panel-body">${low.length ? UI.table([{t:"Product"},{t:"Stock",cls:"t-right"},{t:"Min",cls:"t-right"}], low.map((p) => `<tr><td>${Core.escapeHtml(p.name)}</td><td class="t-right">${Core.num(p.stock)} ${Core.escapeHtml(p.unit||"")}</td><td class="t-right">${Core.num(p.minStock)}</td></tr>`).join("")) : '<div class="muted">No low-stock products.</div>'}</div></div>
          <div class="panel"><div class="panel-head"><h3>Expiry Watch</h3></div><div class="panel-body">${expired.concat(expiring).length ? UI.table([{t:"Product"},{t:"Expiry"},{t:"Status"}], expired.concat(expiring).map((p) => `<tr><td>${Core.escapeHtml(p.name)}</td><td>${Core.date(p.expiryDate)}</td><td>${new Date(p.expiryDate) < new Date() ? '<span class="pill red">Expired</span>' : '<span class="pill amber">Expiring</span>'}</td></tr>`).join("")) : '<div class="muted">No expiry alerts.</div>'}</div></div></div>`;
      }
      function financeHtml() {
        return `<div class="stat-grid mb-3">${reportStat("cash", "Cash In", Core.money(cashIn), "Drawer and ledger inflows")}${reportStat("expenses", "Cash Out", Core.money(cashOut), "Expenses and cash out")}${reportStat("wallet", "Net Cash Flow", Core.money(cashIn - cashOut), "Inflows minus outflows")}${reportStat("purchases", "Purchases", Core.money(sum(purchases, (p) => p.total)), purchases.length + " purchase orders")}</div>
          <div class="grid cols-2"><div class="panel"><div class="panel-head"><h3>Profit & Loss</h3></div><div class="panel-body">${kv("Net sales", Core.money(netSales))}${kv("Cost of goods sold", "− " + Core.money(cost))}${kv("Gross profit", Core.money(grossProfit), true)}${kv("Operating expenses", "− " + Core.money(expenseTotal))}${kv("Net profit", Core.money(netProfit), true)}</div></div>
          <div class="panel"><div class="panel-head"><h3>Expenses</h3></div><div class="panel-body">${expenses.length ? UI.table([{t:"Date"},{t:"Category"},{t:"Amount",cls:"t-right"}], expenses.map((e) => `<tr><td>${Core.date(e.date)}</td><td>${Core.escapeHtml(e.category||"Other")}</td><td class="t-right">${Core.money(e.amount)}</td></tr>`).join("")) : '<div class="muted">No expenses in this period.</div>'}</div></div></div>`;
      }
      function kv(label, value, strong) { return `<div class="kv" style="display:flex;justify-content:space-between;padding:8px 0;border-bottom:1px solid var(--border)"><span class="${strong ? "bold" : "muted"}">${label}</span><b>${value}</b></div>`; }
      function reportStat(ic, label, value, meta) { return `<div class="stat"><div class="label">${UI.icon(ic,16)} ${label}</div><div class="value">${value}</div><div class="meta">${Core.escapeHtml(meta||"")}</div></div>`; }
    }

    function setRange(selected) {
      const now = new Date();
      range = selected;
      if (selected === "today") { from = inputDate(now); to = inputDate(now); }
      else if (selected === "week") { from = inputDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6)); to = inputDate(now); }
      else if (selected === "month") { from = inputDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 29)); to = inputDate(now); }
      else if (selected === "year") { from = inputDate(new Date(now.getFullYear(), 0, 1)); to = inputDate(now); }
      else return;
      draw();
    }

    function exportCsv(data) {
      const rows = [["GroceryPOS Report", data.from, data.to], [], ["Metric", "Value"]];
      rows.push(["Gross sales", data.gross], ["Returns / refunds", data.refunded], ["Net sales", data.netSales], ["Returned tax", data.returnTax], ["Returned cost", data.returnCost], ["Gross profit", data.grossProfit], ["Expenses", data.expenseTotal], ["Net profit", data.netProfit], ["Inventory value", data.valuation]);
      rows.push([], ["Product", "Qty sold", "Revenue"]);
      data.top.forEach((p) => rows.push([p.name, p.qty, p.revenue]));
      rows.push([], ["Payment method", "Collected"]);
      Object.keys(data.paymentMap).forEach((k) => rows.push([k, data.paymentMap[k]]));
      const csv = rows.map((r) => r.map((v) => '"' + String(v == null ? "" : v).replace(/"/g, '""') + '"').join(",")).join("\n");
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
      const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "grocerypos-report-" + data.from + "_to_" + data.to + ".csv"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      UI.toast("Report CSV exported.", "success");
    }

    draw();
  }

  global.App.register({ id: "reports", title: "Reports", icon: "reports", roles: ["reports.view"], render });
})(window);
