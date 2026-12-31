/* ============================================================
   demo-data.js — Deterministic, removable Pakistani grocery dataset
   The application starts with no demo records. This utility only runs
   after an administrator explicitly loads the dataset from Settings.
   ============================================================ */
(function (global) {
  "use strict";
  const DB = global.DB, Core = global.Core;
  const DATASET_ID = "pakistani-grocery-demo-v1";
  const COLLECTIONS = ["categories", "products", "suppliers", "customers", "sales", "purchases", "expenses", "cash", "stockMovements", "returns", "notifications", "activities", "shifts"];
  const CATEGORY_NAMES = ["Grocery", "Rice & Pulses", "Flour & Atta", "Cooking Oil & Ghee", "Dairy Products", "Beverages", "Snacks & Biscuits", "Household Items", "Personal Care", "Frozen Foods", "Spices", "Bakery", "Baby Products", "Cleaning Supplies", "Fruits & Vegetables"];

  // key, name, category, cost, selling price, opening stock, unit, minimum, tax %, expiry days
  const PRODUCT_SEED = [
    ["tapal-tea", "Tapal Tea", "Beverages", 320, 380, 36, "Packet", 8, 0, 540],
    ["lipton-tea", "Lipton Tea", "Beverages", 360, 420, 24, "Packet", 6, 0, 540],
    ["shan-masala", "Shan Masala", "Spices", 45, 55, 60, "Packet", 12, 0, 365],
    ["national-masala", "National Masala", "Spices", 50, 60, 48, "Packet", 10, 0, 365],
    ["olpers-milk", "Olper's Milk", "Dairy Products", 105, 120, 48, "Litre", 12, 0, 21],
    ["nestle-milk", "Nestlé Milk", "Dairy Products", 110, 125, 36, "Litre", 10, 0, 30],
    ["dalda-oil", "Dalda Cooking Oil", "Cooking Oil & Ghee", 480, 540, 24, "Litre", 6, 0, 365],
    ["sufi-ghee", "Sufi Ghee", "Cooking Oil & Ghee", 650, 720, 18, "Kilogram", 5, 0, 365],
    ["nestle-milk-powder", "Nestlé Milk Powder", "Dairy Products", 1450, 1650, 12, "Packet", 4, 0, 240],
    ["nestle-water", "Nestlé Water", "Beverages", 35, 45, 60, "Piece", 15, 0, 730],
    ["rooh-afza", "Rooh Afza", "Beverages", 220, 250, 20, "Piece", 5, 0, 365],
    ["shan-juice", "Shan Juice", "Beverages", 90, 110, 30, "Piece", 8, 17, 180],
    ["surf-excel", "Surf Excel", "Cleaning Supplies", 180, 210, 24, "Kilogram", 6, 0, 365],
    ["ariel", "Ariel", "Cleaning Supplies", 190, 220, 20, "Kilogram", 5, 0, 365],
    ["lux-soap", "Lux Soap", "Personal Care", 55, 65, 48, "Piece", 12, 0, 365],
    ["lifebuoy", "Lifebuoy", "Personal Care", 50, 60, 42, "Piece", 10, 0, 365],
    ["dettol", "Dettol", "Cleaning Supplies", 240, 280, 18, "Litre", 4, 0, 365],
    ["ariel-detergent", "Ariel Detergent", "Cleaning Supplies", 160, 190, 22, "Kilogram", 5, 0, 365],
    ["basmati-rice", "Pakistani Basmati Rice", "Rice & Pulses", 220, 260, 40, "Kilogram", 10, 0, 365],
    ["irri6-rice", "Pakistani Irri-6 Rice", "Rice & Pulses", 120, 145, 36, "Kilogram", 8, 0, 365],
    ["wheat-flour", "Wheat Flour (Atta)", "Flour & Atta", 140, 165, 32, "Kilogram", 8, 0, 180],
    ["moong-dal", "Moong Dal", "Rice & Pulses", 280, 330, 24, "Kilogram", 6, 0, 365],
    ["masoor-dal", "Masoor Dal", "Rice & Pulses", 260, 300, 24, "Kilogram", 6, 0, 365],
    ["chana-dal", "Chana Dal", "Rice & Pulses", 250, 290, 20, "Kilogram", 5, 0, 365],
    ["sugar", "Sugar", "Grocery", 110, 125, 40, "Kilogram", 10, 0, 365],
    ["salt", "Salt", "Grocery", 45, 55, 50, "Kilogram", 12, 0, 365],
    ["britannia-biscuits", "Britannia Biscuits", "Snacks & Biscuits", 60, 75, 36, "Packet", 8, 0, 120],
    ["krack-jack", "Krack Jack Biscuits", "Snacks & Biscuits", 55, 70, 30, "Packet", 8, 0, 120],
    ["lays-chips", "Lay's Potato Chips", "Snacks & Biscuits", 80, 95, 28, "Packet", 6, 17, 90],
    ["kurkure", "Kurkure", "Snacks & Biscuits", 35, 45, 40, "Packet", 10, 17, 90],
    ["coca-cola", "Coca-Cola", "Beverages", 90, 110, 30, "Piece", 8, 17, 180],
    ["pepsi", "Pepsi", "Beverages", 90, 110, 24, "Piece", 6, 17, 180],
    ["dettol-hand-wash", "Dettol Hand Wash", "Personal Care", 180, 220, 16, "Litre", 4, 0, 365],
    ["nivea-soap", "Nivea Soap", "Personal Care", 75, 90, 24, "Piece", 6, 0, 365],
    ["johnsons-baby-lotion", "Johnson's Baby Lotion", "Baby Products", 450, 520, 12, "Piece", 3, 0, 365],
    ["pampers-diapers", "Pampers Diapers", "Baby Products", 1200, 1400, 10, "Packet", 12, 0, 365],
    ["frozen-peas", "Frozen Peas", "Frozen Foods", 180, 220, 16, "Packet", 4, 0, 180],
    ["frozen-chicken", "Frozen Chicken", "Frozen Foods", 450, 520, 10, "Kilogram", 12, 0, 120],
    ["dettol-bleach", "Dettol Bleach", "Cleaning Supplies", 220, 260, 14, "Litre", 3, 0, 365],
    ["vim-dishwash", "Vim Dishwash Liquid", "Household Items", 180, 220, 18, "Litre", 4, 0, 365],
    ["lux-dishwash", "Lux Dishwash Bar", "Household Items", 45, 55, 30, "Piece", 8, 0, 365],
    ["britannia-bread", "Britannia Bread", "Bakery", 80, 95, 24, "Piece", 6, 0, 5],
    ["bananas", "Bananas", "Fruits & Vegetables", 120, 160, 30, "Kilogram", 8, 0, 7],
    ["tomatoes", "Tomatoes", "Fruits & Vegetables", 80, 110, 24, "Kilogram", 6, 0, 5],
  ];

  function mark(record) {
    record.demo = true;
    record.demoDatasetId = DATASET_ID;
    return record;
  }
  function isDemo(record) { return !!(record && record.demoDatasetId === DATASET_ID); }
  function round2(n) { return Math.round((Core.num(n) + Number.EPSILON) * 100) / 100; }
  function assertAdministrator() {
    const user = global.Auth.currentUser();
    if (!user || (!user.isOwner && user.role !== "admin")) throw new Error("Only the store owner or an administrator can manage demo data.");
    if (!DB.inTransaction()) throw new Error("Demo data changes must use a server transaction.");
  }
  function count(collection) { return DB.listColl(collection).filter(isDemo).length; }

  function status() {
    const ctx = DB.currentContext();
    const meta = ctx && ctx.ws.settings.demoData;
    const marked = COLLECTIONS.reduce((sum, name) => sum + count(name), 0);
    // The marker on actual records is authoritative; stale settings metadata
    // must not make an empty workspace look loaded or block a fresh load.
    const loaded = marked > 0;
    let lastLoaded = loaded && meta && meta.datasetId === DATASET_ID ? meta.loadedAt : null;
    if (!lastLoaded) {
      COLLECTIONS.forEach((name) => DB.listColl(name).filter(isDemo).forEach((record) => {
        const at = record.loadedAt || record.createdAt || record.date || record.at;
        if (at && (!lastLoaded || new Date(at) > new Date(lastLoaded))) lastLoaded = at;
      }));
    }
    return {
      loaded,
      datasetId: DATASET_ID,
      categories: count("categories"), products: count("products"), suppliers: count("suppliers"), customers: count("customers"),
      transactions: count("sales") + count("purchases") + count("expenses"),
      sales: count("sales"), purchases: count("purchases"), expenses: count("expenses"), payments: count("cash"), movements: count("stockMovements"), returns: count("returns"),
      records: marked, lastLoaded: lastLoaded || null,
    };
  }

  function buildDataset(ws) {
    const now = new Date();
    const data = {};
    COLLECTIONS.forEach((name) => { data[name] = []; });
    const stamp = (daysAgo, hoursAgo) => new Date(now.getTime() - daysAgo * 86400000 - (hoursAgo || 0) * 3600000).toISOString();
    const categoryId = (name) => "demo_cat_" + String(CATEGORY_NAMES.indexOf(name) + 1).padStart(2, "0");
    const add = (collection, record) => { data[collection].push(mark(record)); return record; };
    const products = {};
    let cashSequence = 0;
    const cashRef = () => "DEMO-CASH-" + String(++cashSequence).padStart(3, "0");
    const addCash = (record) => add("cash", Object.assign({ id: "demo_cash_" + cashSequence, ref: cashRef(), by: "Demo Data", createdAt: stamp(0, 0) }, record));
    const addMovement = (product, type, qty, ref, reason, date) => add("stockMovements", {
      id: "demo_sm_" + (data.stockMovements.length + 1), date: date || stamp(0, 0), productId: product.id, productName: product.name,
      type, qty, reason, ref, by: "Demo Data", createdAt: date || stamp(0, 0),
    });

    CATEGORY_NAMES.forEach((name, i) => add("categories", {
      id: "demo_cat_" + String(i + 1).padStart(2, "0"), name, parentId: null, parentName: null,
      description: "Demo category — " + name, createdAt: stamp(30, 0),
    }));

    PRODUCT_SEED.forEach((seed, i) => {
      const [key, name, category, cost, price, opening, unit, minStock, taxRate, expiryDays] = seed;
      const product = {
        id: "demo_prod_" + key, name, sku: "DEMO-" + String(i + 1).padStart(3, "0"), barcode: String(200000000000 + i),
        categoryId: categoryId(category), cost, price, wholesalePrice: cost, retailPrice: price, unit,
        taxRate, stock: opening, minStock, maxStock: opening * 3, expiryDate: expiryDays == null ? null : new Date(now.getTime() + expiryDays * 86400000).toISOString(),
        batchNo: "DEMO-BATCH-" + String(i + 1).padStart(3, "0"), image: null, units: [], variants: [], status: "active", createdAt: stamp(30, 0),
      };
      products[key] = add("products", product);
      addMovement(product, "opening", opening, product.sku, "Demo opening stock", stamp(30, 0));
    });

    [
      { id: "demo_sup_01", name: "Karachi Wholesale (Demo Sample)", contact: "Demo Contact", phone: "0300-0000001", email: "demo-supplier-1@example.com" },
      { id: "demo_sup_02", name: "Lahore Distributors (Demo Sample)", contact: "Demo Contact", phone: "0300-0000002", email: "demo-supplier-2@example.com" },
      { id: "demo_sup_03", name: "Islamabad Retail Supply (Demo Sample)", contact: "Demo Contact", phone: "0300-0000003", email: "demo-supplier-3@example.com" },
      { id: "demo_sup_04", name: "Faisalabad Market Supply (Demo Sample)", contact: "Demo Contact", phone: "0300-0000004", email: "demo-supplier-4@example.com" },
    ].forEach((s, i) => add("suppliers", Object.assign({ address: "Demo address, Pakistan", taxId: "DEMO-NTN-" + (i + 1), balance: 0, creditBalance: 0, createdAt: stamp(25, 0) }, s)));

    [
      { id: "demo_cust_01", name: "Ahmed Khan (Demo Sample)", phone: "0300-0000101", email: "demo.ahmed@example.com" },
      { id: "demo_cust_02", name: "Fatima Raza (Demo Sample)", phone: "0300-0000102", email: "demo.fatima@example.com" },
      { id: "demo_cust_03", name: "Bilal Ahmed (Demo Sample)", phone: "0300-0000103", email: "demo.bilal@example.com" },
      { id: "demo_cust_04", name: "Ayesha Siddiqui (Demo Sample)", phone: "0300-0000104", email: "demo.ayesha@example.com" },
    ].forEach((c, i) => add("customers", Object.assign({ address: "Demo address, Pakistan", creditLimit: 10000, balance: 0, loyaltyPoints: i * 25, createdAt: stamp(25, 0) }, c)));

    addCash({ type: "opening", amount: 50000, method: "cash", note: "Demo opening cash", date: stamp(10, 0), createdAt: stamp(10, 0) });

    const purchaseDefs = [
      { id: "demo_po_01", ref: "DEMO-PO-001", supplierId: "demo_sup_01", days: 12, items: [["tapal-tea", 12, 12], ["olpers-milk", 24, 24], ["basmati-rice", 20, 20], ["sugar", 20, 20]] },
      { id: "demo_po_02", ref: "DEMO-PO-002", supplierId: "demo_sup_02", days: 5, items: [["dalda-oil", 12, 12], ["surf-excel", 10, 10], ["britannia-biscuits", 12, 6], ["lays-chips", 12, 6]] },
      { id: "demo_po_03", ref: "DEMO-PO-003", supplierId: "demo_sup_01", days: 1, items: [["nestle-water", 24, 0], ["rooh-afza", 12, 0], ["pampers-diapers", 6, 0]] },
    ];
    purchaseDefs.forEach((def) => {
      const items = def.items.map(([key, qty, received]) => mark({ productId: products[key].id, name: products[key].name, cost: products[key].cost, qty, received, returned: 0 }));
      const total = round2(items.reduce((sum, it) => sum + Core.num(it.cost) * Core.num(it.qty), 0));
      const po = add("purchases", {
        id: def.id, ref: def.ref, date: stamp(def.days, 2), supplierId: def.supplierId, note: "Demo purchase invoice — sample",
        type: "purchase", items, total, paid: 0, balance: total, returnedAmount: 0,
        status: items.every((it) => Core.num(it.received) >= Core.num(it.qty)) ? "received" : items.some((it) => Core.num(it.received) > 0) ? "partial" : "ordered",
        by: "Demo Data", createdAt: stamp(def.days, 2),
      });
      items.forEach((it) => {
        if (Core.num(it.received) <= 0) return;
        const source = Object.values(products).find((p) => p.id === it.productId);
        source.stock = Core.num(source.stock) + Core.num(it.received);
        addMovement(source, "purchase", Core.num(it.received), po.ref, "Demo purchase receipt " + po.ref, po.date);
      });
    });

    const saleDefs = [
      { id: "demo_sale_01", ref: "DEMO-INV-001", days: 0, hours: 1, customerId: null, method: "cash", payRatio: 1, items: [["tapal-tea", 2], ["olpers-milk", 2]] },
      { id: "demo_sale_02", ref: "DEMO-INV-002", days: 1, hours: 2, customerId: "demo_cust_01", method: "cash", payRatio: 0.4, items: [["basmati-rice", 2], ["sugar", 1]] },
      { id: "demo_sale_03", ref: "DEMO-INV-003", days: 2, hours: 3, customerId: "demo_cust_02", method: "card", payRatio: 1, items: [["lipton-tea", 1], ["britannia-biscuits", 2]] },
      { id: "demo_sale_04", ref: "DEMO-INV-004", days: 4, hours: 2, customerId: "demo_cust_01", method: "cash", payRatio: 0, items: [["dalda-oil", 1], ["sufi-ghee", 1]] },
      { id: "demo_sale_05", ref: "DEMO-INV-005", days: 6, hours: 4, customerId: null, method: "cash", payRatio: 1, items: [["surf-excel", 1], ["lux-soap", 1]] },
      { id: "demo_sale_06", ref: "DEMO-INV-006", days: 0, hours: 2, customerId: "demo_cust_03", method: "card", payRatio: 0.5, items: [["nestle-water", 6], ["rooh-afza", 1]] },
      { id: "demo_sale_07", ref: "DEMO-INV-007", days: 3, hours: 5, customerId: "demo_cust_02", method: "cash", payRatio: 1, items: [["shan-masala", 3], ["national-masala", 2], ["kurkure", 2]] },
    ];
    saleDefs.forEach((def) => {
      const customer = def.customerId ? data.customers.find((c) => c.id === def.customerId) : null;
      const items = def.items.map(([key, qty]) => {
        const p = products[key];
        return mark({ productId: p.id, name: p.name, sku: p.sku, barcode: p.barcode, unit: p.unit, qty, price: p.price, cost: p.cost, discountPct: 0, discountFixed: 0, taxRate: p.taxRate, total: round2(p.price * qty), tax: 0 });
      });
      const taxEnabled = !!ws.settings.tax.enabled, taxInclusive = !!ws.settings.tax.inclusive;
      let subtotal = 0, tax = 0;
      items.forEach((it) => {
        subtotal += Core.num(it.total);
        const rate = Core.num(it.taxRate);
        it.tax = 0;
        if (taxEnabled && rate > 0) it.tax = round2(taxInclusive ? Core.num(it.total) - Core.num(it.total) / (1 + rate / 100) : Core.num(it.total) * rate / 100);
        tax += Core.num(it.tax);
      });
      subtotal = round2(subtotal); tax = round2(tax);
      const total = round2(taxInclusive ? subtotal : subtotal + tax);
      const paid = round2(total * def.payRatio), balance = round2(Math.max(0, total - paid));
      const sale = add("sales", {
        id: def.id, ref: def.ref, date: stamp(def.days, def.hours), customerId: customer ? customer.id : null, customerName: customer ? customer.name : "Walk-in",
        items, subtotal, tax, total, taxInclusive, taxEnabled, paid, balance, returnedAmount: 0, refundedAmount: 0, creditApplied: 0,
        paymentMethod: balance > 0.001 ? (paid > 0.001 ? "split" : "credit") : def.method,
        payments: paid > 0.001 ? [mark({ method: def.method, amount: paid })] : [], type: balance > 0.001 ? "credit" : "sale", status: "completed",
        cashier: "Demo Cashier", note: "Demo sale — sample transaction", createdAt: stamp(def.days, def.hours),
      });
      items.forEach((it) => {
        const product = Object.values(products).find((p) => p.id === it.productId);
        product.stock = Core.num(product.stock) - Core.num(it.qty);
        if (product.stock < -0.001) throw new Error("Demo stock calculation produced a negative quantity.");
        addMovement(product, "sale", -Core.num(it.qty), sale.ref, "Demo sale " + sale.ref, sale.date);
      });
      if (paid > 0.001 && def.method === "cash") addCash({ type: "sale", amount: paid, method: "cash", saleId: sale.id, saleRef: sale.ref, note: "Demo sale receipt " + sale.ref, date: sale.date, createdAt: sale.date });
    });

    function collectSale(sale, requested, method) {
      const amount = round2(Math.min(requested, Core.num(sale.balance)));
      if (amount <= 0) return;
      sale.paid = round2(Core.num(sale.paid) + amount);
      sale.balance = round2(Math.max(0, Core.num(sale.total) - Core.num(sale.paid) - Core.num(sale.returnedAmount) + Core.num(sale.refundedAmount)));
      sale.type = sale.balance > 0.001 ? "credit" : "sale";
      addCash({ type: "customer_pay", amount, method, saleId: sale.id, saleRef: sale.ref, ref2: sale.customerId, note: "Demo customer payment " + sale.ref, date: stamp(0, 0), createdAt: stamp(0, 0) });
    }
    collectSale(data.sales[1], 500, "cash");
    collectSale(data.sales[3], 1000, "card");
    collectSale(data.sales[5], 500, "card");

    function payPurchase(po, requested, method) {
      const amount = round2(Math.min(requested, Core.num(po.balance)));
      if (amount <= 0) return;
      po.paid = round2(Core.num(po.paid) + amount);
      po.balance = round2(Math.max(0, Core.num(po.total) - Core.num(po.paid) - Core.num(po.returnedAmount)));
      addCash({ type: "supplier_pay", amount, method, purchaseId: po.id, ref2: po.supplierId, note: "Demo supplier payment " + po.ref, date: stamp(1, 1), createdAt: stamp(1, 1) });
    }
    payPurchase(data.purchases[0], 1000, "cash");
    payPurchase(data.purchases[1], 750, "card");

    [
      { id: "demo_exp_01", ref: "DEMO-EXP-001", category: "Rent", amount: 5000, method: "cash", days: 3, note: "Demo rent — sample" },
      { id: "demo_exp_02", ref: "DEMO-EXP-002", category: "Utilities", amount: 2500, method: "card", days: 2, note: "Demo electricity — sample" },
      { id: "demo_exp_03", ref: "DEMO-EXP-003", category: "Transport", amount: 1000, method: "bank", days: 1, note: "Demo transport — sample" },
    ].forEach((def) => {
      const date = stamp(def.days, 3);
      add("expenses", { id: def.id, ref: def.ref, category: def.category, amount: def.amount, method: def.method, date, note: def.note, by: "Demo Data", createdAt: date });
      addCash({ type: "expense", amount: def.amount, method: def.method, expenseId: def.id, note: def.note, date, createdAt: date });
    });

    const adjustmentProduct = products.kurkure;
    adjustmentProduct.stock = Core.num(adjustmentProduct.stock) - 2;
    addMovement(adjustmentProduct, "adjustment", -2, "DEMO-ADJ-001", "Demo stock adjustment", stamp(0, 1));

    data.customers.forEach((customer) => {
      customer.balance = round2(data.sales.filter((s) => s.customerId === customer.id && (s.status === "completed" || s.status === "credit")).reduce((sum, s) => sum + Math.max(0, Core.num(s.total) - Core.num(s.paid) - Core.num(s.returnedAmount) + Core.num(s.refundedAmount)), 0));
    });
    data.suppliers.forEach((supplier) => {
      supplier.balance = round2(data.purchases.filter((p) => p.supplierId === supplier.id).reduce((sum, p) => sum + Core.num(p.balance), 0));
    });
    add("activities", { id: "demo_activity_01", type: "demo", message: "Pakistani grocery demonstration dataset loaded", at: now.toISOString(), by: "Demo Data" });
    return data;
  }

  function load() {
    assertAdministrator();
    const ctx = DB.currentContext();
    if (status().loaded) throw new Error("Demo data is already loaded. Remove it before loading it again.");
    // Discard only stale metadata left by an older import/reset; real demo
    // records would already have made status().loaded true.
    if (ctx.ws.settings.demoData) delete ctx.ws.settings.demoData;
    const data = buildDataset(ctx.ws);
    const existingIds = new Set();
    Object.keys(ctx.ws).forEach((key) => { if (Array.isArray(ctx.ws[key])) ctx.ws[key].forEach((record) => existingIds.add(record.id)); });
    const collision = Object.keys(data).reduce((all, key) => all.concat(data[key]), []).find((record) => existingIds.has(record.id));
    if (collision) throw new Error("A genuine record already uses demo ID " + collision.id + ". Remove or rename that record before loading demo data.");
    const existingProducts = DB.listColl("products").filter((p) => !isDemo(p));
    const productCollision = data.products.find((p) => existingProducts.some((existing) => existing.sku === p.sku || existing.barcode === p.barcode));
    if (productCollision) throw new Error("A genuine product already uses demo SKU or barcode " + productCollision.sku + ". Rename it before loading demo data.");
    const snapshot = JSON.parse(JSON.stringify(ctx.ws));
    try {
      Object.keys(data).forEach((key) => { ctx.ws[key] = (ctx.ws[key] || []).concat(data[key]); });
      // Use the same ledger calculations as the POS, customer and supplier modules.
      DB.listColl("customers").filter(isDemo).forEach((customer) => Core.recalcCustomer(customer.id));
      DB.listColl("suppliers").filter(isDemo).forEach((supplier) => Core.recalcSupplier(supplier.id));
      const conflicts = findConflicts();
      if (conflicts.length) {
        const first = conflicts[0];
        throw new Error("Demo data conflicts with genuine record " + first.collection + " " + first.id + " (" + first.reference + "). Resolve that reference first.");
      }
      ctx.ws.settings.demoData = { datasetId: DATASET_ID, loadedAt: new Date().toISOString(), version: 1 };
      DB.persist();
      return status();
    } catch (error) {
      ctx.ws = snapshot;
      try { DB.persist(); } catch (storageError) { console.error("Could not restore workspace after demo load failure", storageError); }
      throw error;
    }
  }

  function findConflicts() {
    // A removal is safe only when no genuine record points to a demo ID,
    // reference, SKU or barcode. Scan nested values as well as top-level
    // relationship fields so imports cannot bypass the guard.
    const tokens = new Set();
    const tokenFields = new Set(["id", "ref", "saleRef", "poRef", "returnRef", "replacementRef", "sku", "barcode"]);
    function collectTokens(value, key) {
      if (Array.isArray(value)) { value.forEach((item) => collectTokens(item, key)); return; }
      if (value && typeof value === "object") { Object.keys(value).forEach((k) => collectTokens(value[k], k)); return; }
      if (typeof value === "string" && tokenFields.has(key) && value.trim()) tokens.add(value.trim());
    }
    COLLECTIONS.forEach((name) => DB.listColl(name).filter(isDemo).forEach((record) => collectTokens(record, "")));

    const conflicts = [], seen = new Set();
    function addConflict(collection, record, reference, path) {
      const key = collection + "|" + record.id + "|" + reference + "|" + path;
      if (seen.has(key)) return;
      seen.add(key);
      conflicts.push({ collection, id: record.id, reference, kind: path || "reference" });
    }
    function scanGenuine(collection, record) {
      function walk(value, path) {
        if (typeof value === "string") {
          const token = value.trim();
          if (tokens.has(token)) addConflict(collection, record, token, path);
          return;
        }
        if (Array.isArray(value)) { value.forEach((item, i) => walk(item, path + "[" + i + "]")); return; }
        if (value && typeof value === "object") {
          Object.keys(value).forEach((key) => walk(value[key], path ? path + "." + key : key));
        }
      }
      walk(record, "");
    }
    COLLECTIONS.forEach((name) => DB.listColl(name).filter((record) => !isDemo(record)).forEach((record) => scanGenuine(name, record)));
    return conflicts;
  }

  function remove() {
    assertAdministrator();
    const conflicts = findConflicts();
    if (conflicts.length) return { ok: false, conflicts };
    const ctx = DB.currentContext(), removed = {};
    COLLECTIONS.forEach((name) => {
      const before = ctx.ws[name] || [];
      const kept = before.filter((record) => !isDemo(record));
      removed[name] = before.length - kept.length;
      ctx.ws[name] = kept;
    });
    delete ctx.ws.settings.demoData;
    DB.persist();
    return { ok: true, removed, status: status() };
  }

  global.DemoData = { DATASET_ID, status, load, remove, findConflicts, isDemo };
})(window);
