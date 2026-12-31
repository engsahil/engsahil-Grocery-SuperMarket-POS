/* ============================================================
   dashboard.js — Real-time business dashboard
   Every figure is computed from actual business records.
   ============================================================ */
(function (global) {
  "use strict";
  const DB = global.DB, Core = global.Core, UI = global.UI, Charts = global.Charts;

  function startOfToday() { const d = new Date(); d.setHours(0, 0, 0, 0); return d; }

  // A small, self-contained illustration keeps the dashboard fast and offline-ready.
  function groceryArtwork() {
    return `<svg class="grocery-artwork" viewBox="0 0 320 170" role="img" aria-label="Grocery basket and fresh market essentials" xmlns="http://www.w3.org/2000/svg">
      <defs><linearGradient id="gpArtBg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#27364b"/><stop offset="1" stop-color="#172554"/></linearGradient><linearGradient id="gpBag" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#60a5fa"/><stop offset="1" stop-color="#2563eb"/></linearGradient></defs>
      <rect width="320" height="170" rx="16" fill="url(#gpArtBg)"/>
      <circle cx="270" cy="24" r="55" fill="#2563eb" opacity=".18"/><circle cx="34" cy="154" r="70" fill="#60a5fa" opacity=".08"/>
      <path d="M24 137h272M42 145h236" stroke="#94a3b8" stroke-width="2" opacity=".35"/>
      <g transform="translate(35 38)"><path d="M14 30h86l-9 78H23z" fill="url(#gpBag)"/><path d="M31 31V20a25 25 0 0 1 50 0v11" fill="none" stroke="#dbeafe" stroke-width="6" stroke-linecap="round"/><path d="M35 58h45M32 72h51" stroke="#dbeafe" stroke-width="4" opacity=".7"/><circle cx="56" cy="94" r="15" fill="#f8fafc" opacity=".9"/><path d="M56 83v22M45 94h22" stroke="#2563eb" stroke-width="4" stroke-linecap="round"/></g>
      <g transform="translate(145 62)"><path d="M5 25h120l-13 55H18z" fill="#f8fafc"/><path d="M20 25 34 5h62l14 20" fill="none" stroke="#cbd5e1" stroke-width="6" stroke-linejoin="round"/><path d="M28 42h75M25 55h81" stroke="#cbd5e1" stroke-width="3"/><circle cx="43" cy="78" r="5" fill="#1e293b"/><circle cx="99" cy="78" r="5" fill="#1e293b"/></g>
      <g transform="translate(132 25)"><path d="M18 22c0-13 11-20 22-20s22 7 22 20v25H18z" fill="#f8fafc"/><path d="M25 22h30M40 2v20" stroke="#2563eb" stroke-width="4"/><path d="M40 2c8-8 17-5 20-2-5 8-12 10-20 2z" fill="#60a5fa"/></g>
      <g transform="translate(250 74) rotate(12)"><path d="M0 0h42v30H0z" fill="#fbbf24"/><circle cx="8" cy="8" r="3" fill="#1e293b"/><path d="M15 10h20M12 20h23" stroke="#1e293b" stroke-width="3" stroke-linecap="round"/></g>
    </svg>`;
  }

  function compute() {
    const products = DB.listColl("products").filter((p) => p.status !== "archived");
    const sales = DB.listColl("sales").filter((s) => s.status === "completed" || s.status === "credit");
    const today = startOfToday();
    const todaySales = sales.filter((s) => new Date(s.date) >= today);

    const grossRevenue = todaySales.reduce((s, x) => s + Core.num(x.total), 0);
    const todayReturns = DB.listColl("returns").filter((r) => r.type === "sales" && new Date(r.date) >= today);
    const refundedToday = todayReturns.reduce((s, r) => s + Core.num(r.amount), 0);
    const returnCostToday = todayReturns.reduce((s, r) => s + (r.items || []).reduce((a, it) => a + Core.num(it.cost) * Core.num(it.qty), 0), 0);
    const netRevenue = grossRevenue - refundedToday;
    const transactions = todaySales.length;
    const avgTx = transactions ? grossRevenue / transactions : 0;

    // gross profit today (selling - cost), accounting for discounts proportion
    let profit = 0;
    todaySales.forEach((s) => {
      (s.items || []).forEach((it) => {
        const cost = Core.num(it.cost) * Core.num(it.qty);
        const price = Core.num(it.price) * Core.num(it.qty) * (1 - Core.num(it.discountPct) / 100) - Core.num(it.discountFixed || 0);
        profit += price - cost;
      });
    });

    profit -= returnCostToday;

    const lowStock = products.filter((p) => Core.num(p.stock) <= Core.num(p.minStock) && Core.num(p.minStock) > 0);
    const expiring = products.filter((p) =>
      Core.num(p.stock) > 0 && p.expiryDate && global.DB && new Date(p.expiryDate) >= today &&
      (new Date(p.expiryDate) - today) / 86400000 <= 30);
    const expired = products.filter((p) =>
      p.expiryDate && new Date(p.expiryDate) < today && Core.num(p.stock) > 0);

    const inventoryVal = Core.Calc.inventoryValuation(products);

    // outstanding balances
    let custOut = 0;
    DB.listColl("sales").forEach((s) => { if (s.status === "completed" || s.status === "credit") custOut += Core.saleBalance(s); });
    let supOut = 0;
    DB.listColl("suppliers").forEach((s) => {
      const due = DB.listColl("purchases").filter((p) => p.supplierId === s.id).reduce((sum, p) => sum + Core.num(p.balance), 0);
      supOut += Math.max(0, due - Core.num(s.creditBalance));
    });

    const todayExpenses = DB.listColl("expenses").filter((e) => new Date(e.date) >= today)
      .reduce((s, e) => s + Core.num(e.amount), 0);

    // cash position
    const cash = DB.listColl("cash").filter((c) => !c.method || c.method === "cash");
    const cashIn = cash.filter((c) => ["opening", "in", "sale", "customer_pay"].includes(c.type)).reduce((s, c) => s + Core.num(c.amount), 0);
    const cashOut = cash.filter((c) => ["out", "expense", "supplier_pay"].includes(c.type)).reduce((s, c) => s + Core.num(c.amount), 0);
    const cashPos = cashIn - cashOut;

    return {
      grossRevenue, netRevenue, refundedToday, transactions, avgTx, profit, products: products.length,
      lowStock, expiring, expired, inventoryVal, custOut, supOut, todayExpenses, cashPos,
    };
  }

  function salesSeries(days) {
    const series = [];
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - i);
      const next = new Date(d); next.setDate(d.getDate() + 1);
      const sum = DB.listColl("sales")
        .filter((s) => (s.status === "completed" || s.status === "credit") && new Date(s.date) >= d && new Date(s.date) < next)
        .reduce((a, s) => a + Core.num(s.total), 0);
      series.push({ label: (d.getMonth() + 1) + "/" + d.getDate(), value: Math.round(sum) });
    }
    return series;
  }

  function topProducts(limit) {
    const map = {};
    const adjust = (it, sign) => {
      const key = it.productId || it.name;
      map[key] = map[key] || { name: it.name, qty: 0, revenue: 0 };
      map[key].qty += sign * Core.num(it.qty);
      map[key].revenue += sign * Core.num(it.total);
    };
    DB.listColl("sales").filter((s) => s.status === "completed" || s.status === "credit").forEach((s) => (s.items || []).forEach((it) => adjust(it, 1)));
    DB.listColl("returns").filter((r) => r.type === "sales").forEach((r) => (r.items || []).forEach((it) => adjust(it, -1)));
    return Object.values(map).filter((x) => x.qty !== 0 || x.revenue !== 0).sort((a, b) => b.qty - a.qty).slice(0, limit || 5);
  }

  function render(root) {
    if (!global.Auth.can("dashboard.view")) { root.innerHTML = noAccess(); return; }
    const m = compute();
    const business = DB.currentContext().ws.settings.business;
    const series = salesSeries(14);
    const top = topProducts(5);
    const recent = DB.listColl("sales").filter((s) => s.status === "completed" || s.status === "credit").slice().sort((a, b) => new Date(b.date) - new Date(a.date)).slice(0, 7);
    const activities = DB.listColl("activities").slice(0, 8);

    root.innerHTML = `
      <div class="dashboard-art panel mb-3">
        <div class="dashboard-art-copy">
          <div class="dashboard-art-eyebrow">YOUR STORE, ORGANIZED</div>
          <h3>Everyday essentials, beautifully managed.</h3>
          <p>Track inventory, serve customers and understand your store at a glance.</p>
          <div class="dashboard-business-link">
            <button type="button" class="dashboard-logo-button" data-business-logo title="Open Business Profile" aria-label="Open Business Profile">${business.logo ? `<img src="${Core.escapeHtml(business.logo)}" alt="Business logo">` : UI.icon("store", 18)}</button>
            <div><b>${Core.escapeHtml(business.name || "My Grocery Store")}</b><button type="button" class="link-btn dashboard-profile-link" data-business-logo>Open Business Profile</button></div>
          </div>
        </div>
        <div class="dashboard-art-visual">${groceryArtwork()}</div>
      </div>

      <div class="stat-grid mb-3">
        ${stat("today", "Today's Sales", Core.money(m.grossRevenue), "Completed & credit sales today")}
        ${stat("dollar", "Net Revenue", Core.money(m.netRevenue - m.todayExpenses), "After returns and today's expenses")}
        ${stat("trendup", "Gross Profit", Core.money(m.profit), "Selling price − cost")}
        ${stat("receipt", "Transactions", m.transactions, "Total bills today")}
        ${stat("credit", "Avg. Transaction", Core.money(m.avgTx), "Revenue ÷ transactions")}
      </div>
      <div class="stat-grid mb-3">
        ${stat("box", "Total Products", m.products, "Active items in catalogue")}
        ${statAlert("alert", "Low Stock", m.lowStock.length, "At or below minimum level")}
        ${statAlert("clock", "Expiring", m.expiring.length, "Within 30 days")}
        ${stat("inventory", "Inventory Value", Core.money(m.inventoryVal), "Cost × current stock")}
        ${statAlert("customers", "Customer Credit", Core.money(m.custOut), "Outstanding balances")}
        ${statAlert("suppliers", "Supplier Due", Core.money(m.supOut), "Unpaid purchases")}
        ${stat("expenses", "Today's Expenses", Core.money(m.todayExpenses), "Recorded today")}
        ${stat("cash", "Cash Position", Core.money(m.cashPos), "Drawer inflow − outflow")}
      </div>

      <div class="grid cols-3" style="grid-template-columns:2fr 1fr">
        <div class="panel">
          <div class="panel-head"><h3>Sales Overview</h3><span class="sub">Last 14 days</span></div>
          <div class="panel-body">${series.some((s) => s.value > 0) ? Charts.lineChart(series, { height: 200 }) : UI.emptyState("No sales yet", "Completed sales will appear here as a trend line.", "trendup")}</div>
        </div>
        <div class="panel">
          <div class="panel-head"><h3>Top Products</h3></div>
          <div class="panel-body">
            ${top.length ? top.map((t, i) => `
              <div class="flex between center" style="padding:8px 0;border-bottom:1px solid var(--border)">
                <div class="flex center gap-1"><span class="pill slate">${i + 1}</span><span class="bold">${Core.escapeHtml(t.name)}</span></div>
                <div class="text-right"><div class="bold">${Core.num(t.qty)}</div><div class="muted small">${Core.money(t.revenue)}</div></div>
              </div>`).join("") : `<div class="muted" style="padding:14px 0">No sales recorded.</div>`}
          </div>
        </div>
      </div>

      <div class="grid cols-2 mt-3">
        <div class="panel">
          <div class="panel-head"><h3>Recent Transactions</h3><span class="spacer"></span><button class="link-btn" data-go="sales">View all</button></div>
          <div class="panel-body" style="padding:0">
            ${recent.length ? `<div class="table-wrap" style="border:none"><table class="tbl"><tbody>` + recent.map((s) => `
              <tr><td><span class="mono">${s.ref}</span></td>
              <td>${Core.dateTime(s.date)}</td>
              <td>${Core.escapeHtml(s.customerName || "Walk-in")}</td>
              <td class="t-right bold">${Core.money(s.total)}</td>
              <td class="t-right">${payPill(s)}</td></tr>`).join("") + `</tbody></table></div>`
              : UI.emptyState("No transactions yet", "Sales made at the POS will be listed here.", "receipt")}
          </div>
        </div>
        <div class="panel">
          <div class="panel-head"><h3>Low Stock Alerts</h3><span class="spacer"></span><button class="link-btn" data-go="inventory">Inventory</button></div>
          <div class="panel-body" style="padding:0">
            ${(m.lowStock.length + m.expired.length) ? `<div class="table-wrap" style="border:none"><table class="tbl"><tbody>` +
              m.lowStock.concat(m.expired).slice(0, 8).map((p) => `
              <tr><td>${Core.escapeHtml(p.name)}</td>
              <td class="t-right">${Core.num(p.stock)} ${Core.escapeHtml(p.unit || "")}</td>
              <td class="t-right">${p.expiryDate && new Date(p.expiryDate) < startOfToday() ? '<span class="pill red">Expired</span>' : '<span class="pill amber">Low</span>'}</td></tr>`).join("") +
              `</tbody></table></div>`
              : `<div class="muted" style="padding:16px">${UI.icon("check",14)} Stock levels are healthy.</div>`}
          </div>
        </div>
      </div>

      <div class="panel mt-3">
        <div class="panel-head"><h3>Recent Activity</h3></div>
        <div class="panel-body">
          ${activities.length ? activities.map((a) => `
            <div class="flex gap-1 center" style="padding:7px 0;border-bottom:1px solid var(--border)">
              <span class="pill gray">${Core.escapeHtml(a.type)}</span>
              <span>${Core.escapeHtml(a.message)}</span>
              <span class="muted small" style="margin-left:auto">${Core.timeAgo(a.at)}</span>
            </div>`).join("") : `<div class="muted">No activity recorded yet.</div>`}
        </div>
      </div>`;
    root.querySelectorAll("[data-go]").forEach((button) => {
      button.onclick = () => global.App.go(button.dataset.go);
    });
  }

  function stat(ic, label, value, meta) {
    return `<div class="stat"><div class="label">${UI.icon(ic, 16)} ${label}</div><div class="value">${value}</div><div class="meta">${Core.escapeHtml(meta || "")}</div></div>`;
  }
  function statAlert(ic, label, value, meta) {
    return `<div class="stat ${value > 0 ? "alert" : ""}"><div class="label">${UI.icon(ic, 16)} ${label}</div><div class="value">${value}</div><div class="meta">${Core.escapeHtml(meta || "")}</div></div>`;
  }
  function payPill(s) {
    if (s.type === "credit") return '<span class="pill amber">Credit</span>';
    if (s.paymentMethod === "split") return '<span class="pill blue">Split</span>';
    const map = { cash: "green", card: "blue", bank: "slate", wallet: "gray" };
    return `<span class="pill ${map[s.paymentMethod] || "gray"}">${Core.escapeHtml(s.paymentMethod || "cash")}</span>`;
  }
  function noAccess() { return UI.emptyState("Access restricted", "Your role does not have permission to view the dashboard.", "shield"); }

  global.App.register({ id: "dashboard", title: "Dashboard", icon: "dashboard", roles: ["dashboard.view"], render });
})(window);
