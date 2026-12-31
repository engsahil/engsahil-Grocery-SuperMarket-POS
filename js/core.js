/* ============================================================
   core.js — Shared utilities, formatting & business calculations
   ============================================================ */
(function (global) {
  "use strict";

  const DB = global.DB;

  /* ---------- formatting ---------- */
  function money(n, opts) {
    opts = opts || {};
    const ctx = DB.currentContext();
    const cur = (ctx && ctx.ws.settings.currency) || { code: "PKR", symbol: "₨", position: "before", decimal: 2 };
    const num = Number(n || 0);
    const dec = cur.decimal != null ? cur.decimal : 2;
    const formatted = Math.abs(num).toLocaleString("en-US", {
      minimumFractionDigits: dec, maximumFractionDigits: dec,
    });
    let out = cur.position === "after" ? formatted + " " + cur.symbol : cur.symbol + " " + formatted;
    if (num < 0) out = "-" + out;
    return out;
  }

  function num(n) { return Number(n || 0); }
  function qty(n) { return Number(n || 0); }

  function pct(n) { return Number(n || 0).toFixed(2).replace(/\.00$/, ""); }

  function date(d) {
    const dt = d ? new Date(d) : new Date();
    return dt.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
  }
  function dateTime(d) {
    const dt = d ? new Date(d) : new Date();
    return dt.toLocaleString("en-GB", {
      day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
    });
  }
  function timeAgo(d) {
    const diff = (Date.now() - new Date(d).getTime()) / 1000;
    if (diff < 60) return "just now";
    if (diff < 3600) return Math.floor(diff / 60) + "m ago";
    if (diff < 86400) return Math.floor(diff / 3600) + "h ago";
    if (diff < 604800) return Math.floor(diff / 86400) + "d ago";
    return date(d);
  }
  function todayISO() { return new Date().toISOString().slice(0, 10); }
  function startOfDay(d) { const x = d ? new Date(d) : new Date(); x.setHours(0, 0, 0, 0); return x; }
  function isSameDay(a, b) {
    const x = new Date(a), y = new Date(b);
    return x.getFullYear() === y.getFullYear() && x.getMonth() === y.getMonth() && x.getDate() === y.getDate();
  }

  /* ---------- validation ---------- */
  function validEmail(s) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s || ""); }
  function escapeHtml(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  function slug(s) {
    return String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  }

  /* ---------- barcode (CODE128, compact SVG) ---------- */
  // Standard CODE128 symbol patterns (11 modules; stop is 13 modules).
  const CODE128_BARS = [
    "11011001100", "11001101100", "11001100110", "10010011000", "10010001100", "10001001100",
    "10011001000", "10011000100", "10001100100", "11001001000", "11001000100", "11000100100",
    "10110011100", "10011011100", "10011001110", "10111001100", "10011101100", "10011100110",
    "11001110010", "11001011100", "11001001110", "11011100100", "11001110100", "11101101110",
    "11101001100", "11100101100", "11100100110", "11101100100", "11100110100", "11100110010",
    "11011011000", "11011000110", "11000110110", "10100011000", "10001011000", "10001000110",
    "10110001000", "10001101000", "10001100010", "11010001000", "11000101000", "11000100010",
    "10110111000", "10110001110", "10001101110", "10111011000", "10111000110", "10001110110",
    "11101110110", "11010001110", "11000101110", "11011101000", "11011100010", "11011101110",
    "11101011000", "11101000110", "11100010110", "11101101000", "11101100010", "11100011010",
    "11101111010", "11001000010", "11110001010", "10100110000", "10100001100", "10010110000",
    "10010000110", "10000101100", "10000100110", "10110010000", "10110000100", "10011010000",
    "10011000010", "10000110100", "10000110010", "11000010010", "11001010000", "11110111010",
    "11000010100", "10001111010", "10100111100", "10010111100", "10010011110", "10111100100",
    "10011110100", "10011110010", "11110100100", "11110010100", "11110010010", "11011011110",
    "11011110110", "11110110110", "10101111000", "10100011110", "10001011110", "10111101000",
    "10111100010", "11110101000", "11110100010", "10111011110", "10111101110", "11101011110",
    "11110101110", "11010000100", "11010010000", "11010011100", "1100011101011",
  ];

  function barcodeSVG(value) {
    let text = String(value || "000000000000").replace(/[^\x20-\x7E]/g, "?");
    if (!text) text = "000000000000";
    let start, data;
    if (/^\d+$/.test(text) && text.length % 2 === 0) {
      start = 105; // CODE C: two digits per symbol
      data = [];
      for (let i = 0; i < text.length; i += 2) data.push(parseInt(text.slice(i, i + 2), 10));
    } else {
      start = 104; // CODE B: printable ASCII 32–126
      data = Array.from(text).map((ch) => ch.charCodeAt(0) - 32);
    }
    let weighted = start;
    data.forEach((symbol, i) => { weighted += symbol * (i + 1); });
    const symbols = [start].concat(data, [weighted % 103, 106]);
    const bits = symbols.map((symbol) => CODE128_BARS[symbol]).join("");
    const rects = [];
    let i = 0;
    while (i < bits.length) {
      let j = i + 1;
      while (j < bits.length && bits[j] === bits[i]) j++;
      if (bits[i] === "1") rects.push(`<rect x="${10 + i}" y="0" width="${j - i}" height="44"/>`);
      i = j;
    }
    const width = bits.length + 20; // ten-module quiet zones on both sides
    return `<svg class="barcode-img" viewBox="0 0 ${width} 44" preserveAspectRatio="xMidYMid meet" xmlns="http://www.w3.org/2000/svg" shape-rendering="crispEdges"><rect x="0" y="0" width="${width}" height="44" fill="#fff"/><g fill="#0f172a">${rects.join("")}</g></svg>`;
  }
  function genBarcode(prefix) {
    const p = prefix || "200";
    let n = "";
    for (let i = 0; i < 9; i++) n += Math.floor(Math.random() * 10);
    return p + n;
  }

  /* ---------- invoice / ledger synchronization ---------- */
  function saleReturnTotals(saleId) {
    const totals = { returnedAmount: 0, refundedAmount: 0, creditApplied: 0, returnCost: 0, returnTax: 0 };
    DB.listColl("returns").filter((r) => r.type === "sales" && r.saleId === saleId).forEach((r) => {
      const isExchange = r.returnType === "exchange";
      // An equal-value exchange does not change the original receivable.
      if (!isExchange) totals.returnedAmount += num(r.amount);
      const refunded = r.refundedAmount != null ? num(r.refundedAmount) : (!isExchange ? num(r.cashRefund) : 0);
      totals.refundedAmount += refunded;
      if (!isExchange) totals.creditApplied += num(r.creditApplied != null ? r.creditApplied : Math.max(0, num(r.amount) - refunded));
      (r.items || []).forEach((it) => {
        totals.returnCost += num(it.cost) * num(it.qty);
        totals.returnTax += num(it.tax);
      });
    });
    return totals;
  }

  function saleBalance(sale) {
    if (!sale || (sale.status && sale.status !== "completed" && sale.status !== "credit")) return 0;
    const totals = saleReturnTotals(sale.id);
    // Original invoice totals and gross payments remain immutable for audit.
    // A refund paid back increases the receivable relative to a credit-only
    // return; this keeps total - net paid - net returned internally consistent.
    return Math.max(0, num(sale.total) - num(sale.paid) - totals.returnedAmount + totals.refundedAmount);
  }

  // These helpers may update the private draft used by DB.transaction. They
  // never write an authorized snapshot directly: outside a transaction they
  // are read-only calculations, and the server recomputes persisted values.
  function refreshSale(saleId) {
    const sale = DB.getRecord("sales", saleId);
    if (!sale) return null;
    const totals = saleReturnTotals(saleId);
    const balance = saleBalance(sale);
    const patch = {
      returnedAmount: round2(totals.returnedAmount),
      refundedAmount: round2(totals.refundedAmount),
      creditApplied: round2(totals.creditApplied),
      balance: round2(balance),
      type: balance > 0.001 ? "credit" : "sale",
    };
    return DB.inTransaction() ? DB.update("sales", saleId, patch) : patch;
  }

  function recalcCustomer(customerId) {
    if (!customerId) return 0;
    const balance = DB.listColl("sales")
      .filter((s) => s.customerId === customerId && (s.status === "completed" || s.status === "credit"))
      .reduce((sum, s) => sum + saleBalance(s), 0);
    if (DB.inTransaction()) {
      const customer = DB.getRecord("customers", customerId);
      if (customer) DB.update("customers", customerId, { balance: round2(balance) });
    }
    return round2(balance);
  }

  function recalcSupplier(supplierId) {
    if (!supplierId) return 0;
    const due = DB.listColl("purchases")
      .filter((p) => p.supplierId === supplierId)
      .reduce((sum, p) => sum + num(p.balance), 0);
    if (DB.inTransaction()) {
      const supplier = DB.getRecord("suppliers", supplierId);
      if (supplier) DB.update("suppliers", supplierId, { balance: round2(due) });
    }
    return round2(due);
  }

  function round2(n) { return Math.round((num(n) + Number.EPSILON) * 100) / 100; }

  /* ============================================================
     BUSINESS CALCULATION ENGINE
     All screens derive numbers from these functions so that the
     dashboard, reports and documents always agree.
     ============================================================ */
  const Calc = {
    // Line totals for a cart item
    lineTotal(item) {
      const price = num(item.price);
      const qty = num(item.qty);
      const discPct = num(item.discountPct || 0);
      const discFixed = num(item.discountFixed || 0);
      const gross = price * qty;
      const discounted = gross - (gross * discPct) / 100 - discFixed;
      return Math.max(0, discounted);
    },
    // Cart subtotal (pre tax)
    subtotal(items) {
      return items.reduce((s, it) => s + Calc.lineTotal(it), 0);
    },
    // Tax on a taxable base using the provided rate (or per-item rate)
    taxAmount(items, rate) {
      const base = Calc.subtotal(items);
      const r = rate != null ? num(rate) : 0;
      return base * (r / 100);
    },
    // Full cart computation
    compute(items, opts) {
      opts = opts || {};
      const sub = Calc.subtotal(items);
      const taxRate = opts.taxRate != null ? num(opts.taxRate) : 0;
      const taxInclusive = !!opts.taxInclusive;
      const tax = taxInclusive ? sub - sub / (1 + taxRate / 100) : sub * (taxRate / 100);
      const net = taxInclusive ? sub : sub + tax;
      const round = opts.round != null ? num(opts.round) : 0;
      const payable = Math.max(0, net - round);
      return { subtotal: sub, tax, net, payable, discount: 0 };
    },
    // Inventory valuation at cost
    inventoryValuation(products) {
      return products.reduce((s, p) => s + num(p.cost) * num(p.stock), 0);
    },
    // Customer / supplier outstanding = sum of unpaid on invoices
    customerBalance(customerId) {
      return DB.listColl("sales")
        .filter((s) => s.customerId === customerId && (s.status === "completed" || s.status === "credit"))
        .reduce((sum, s) => sum + saleBalance(s), 0);
    },
  };

  global.Core = {
    money, num, qty, pct, date, dateTime, timeAgo, todayISO, startOfDay, isSameDay,
    validEmail, escapeHtml, slug, barcodeSVG, genBarcode, Calc,
    saleReturnTotals, saleBalance, refreshSale, recalcCustomer, recalcSupplier, round2,
    customerBalance: Calc.customerBalance,
  };
})(window);
