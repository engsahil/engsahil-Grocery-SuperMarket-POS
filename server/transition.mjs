import { round2, saleBalance } from "./model.mjs";

const DERIVED = {
  sales: new Set(["returnedAmount", "refundedAmount", "creditApplied", "balance", "type"]),
  customers: new Set(["balance"]),
  suppliers: new Set(["balance"]),
};
const PAYMENT_METHODS = new Set(["cash", "card", "bank", "wallet"]);
const num = (value) => Number.isFinite(Number(value)) ? Number(value) : 0;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const near = (a, b) => Math.abs(num(a) - num(b)) < 0.011;

function fail(message) {
  const error = new Error(message);
  error.status = 403;
  error.code = "FORBIDDEN";
  throw error;
}
function byId(records) { return new Map((records || []).map((record) => [record.id, record])); }
function added(before, after) {
  const old = byId(before);
  return (after || []).filter((record) => !old.has(record.id));
}
function removed(before, after) {
  const current = byId(after);
  return (before || []).filter((record) => !current.has(record.id));
}
function changed(before, after) {
  const old = byId(before), current = byId(after);
  return (after || []).filter((record) => old.has(record.id) && !same(old.get(record.id), record))
    .map((record) => ({ before: old.get(record.id), after: record }));
}
function assertNoAddRemove(before, after, label) {
  if (added(before, after).length || removed(before, after).length) fail(`${label} cannot add or remove records in this workflow.`);
}
function assertFields(before, after, allowed, label, derived = []) {
  const ignored = new Set([...allowed, ...derived, "id"]);
  for (const key of new Set([...Object.keys(before || {}), ...Object.keys(after || {})])) {
    if (!ignored.has(key) && !same(before?.[key], after?.[key])) fail(`${label} cannot change ${key}.`);
  }
}
function assertOnlyDerived(before, after, collection, label) {
  assertFields(before, after, [], `${label} ${before.id}`, DERIVED[collection] || []);
}
function assertNewMovements(before, after, expected, label) {
  if (removed(before, after).length) fail("Existing stock movements cannot be removed.");
  // Existing movement rows are immutable; only new rows are permitted.
  const old = byId(before);
  for (const record of after || []) if (old.has(record.id) && !same(old.get(record.id), record)) fail("Existing stock movements are immutable.");
  const totals = new Map();
  for (const record of added(before, after)) {
    if (!record.productId || !Number.isFinite(Number(record.qty))) fail(`${label} contains an invalid stock movement.`);
    totals.set(record.productId, round2(num(totals.get(record.productId)) + num(record.qty)));
  }
  for (const [productId, delta] of Object.entries(expected)) {
    if (!near(totals.get(productId) || 0, delta)) fail(`Stock movement for ${productId} does not match the stock change.`);
    totals.delete(productId);
  }
  if ([...totals.values()].some((value) => !near(value, 0))) fail("A stock movement has no matching stock change.");
}
function productStockChanges(beforeProducts, afterProducts, allowOtherFields = false, allowAdditions = false) {
  if (!allowAdditions && added(beforeProducts, afterProducts).length) fail("Products cannot be added in this workflow.");
  if (removed(beforeProducts, afterProducts).length) fail("Products cannot be removed in this workflow.");
  const deltas = {};
  if (allowAdditions) {
    for (const product of added(beforeProducts, afterProducts)) if (!near(product.stock, 0)) deltas[product.id] = round2(num(product.stock));
  }
  for (const { before, after } of changed(beforeProducts, afterProducts)) {
    if (!allowOtherFields) assertFields(before, after, ["stock"], `Product ${before.id}`);
    const delta = round2(num(after.stock) - num(before.stock));
    if (!near(delta, 0)) deltas[before.id] = delta;
  }
  return deltas;
}
function assertPaymentMethod(record, label, allowStoreCredit = false) {
  if (record.method != null && !PAYMENT_METHODS.has(record.method) && !(allowStoreCredit && record.method === "store_credit")) fail(`${label} has an invalid payment method.`);
  if (!Number.isFinite(Number(record.amount)) || num(record.amount) <= 0) fail(`${label} has an invalid amount.`);
}
function assertNoOtherCollections(before, after, allowed) {
  const collections = ["categories", "products", "suppliers", "customers", "sales", "purchases", "expenses", "cash", "stockMovements", "returns", "employees", "shifts"];
  for (const key of collections) if (!allowed.includes(key) && !same(before[key] || [], after[key] || [])) fail(`${key} cannot be changed by this workflow.`);
}

function validateCrud(before, after) {
  const rules = {
    categories: { fields: ["name", "parentId", "parentName", "description", "status"] },
    customers: { fields: ["name", "phone", "email", "address", "creditLimit", "loyaltyPoints"] },
    suppliers: { fields: ["name", "contact", "phone", "email", "address", "taxId"] },
  };
  for (const [collection, rule] of Object.entries(rules)) {
    for (const { before: oldRecord, after: newRecord } of changed(before[collection], after[collection])) {
      assertFields(oldRecord, newRecord, rule.fields, `${collection} ${oldRecord.id}`, DERIVED[collection] || []);
    }
  }
  for (const customer of removed(before.customers, after.customers)) {
    if ((after.sales || []).some((sale) => sale.customerId === customer.id) || (after.cash || []).some((entry) => entry.ref2 === customer.id && entry.type === "customer_pay")) fail("A customer with sales history cannot be deleted.");
  }
  for (const supplier of removed(before.suppliers, after.suppliers)) {
    if ((after.purchases || []).some((purchase) => purchase.supplierId === supplier.id) || (after.cash || []).some((entry) => entry.ref2 === supplier.id && entry.type === "supplier_pay")) fail("A supplier with purchase history cannot be deleted.");
  }
  for (const category of removed(before.categories, after.categories)) {
    if ((after.products || []).some((product) => product.categoryId === category.id)) fail("A category with products cannot be deleted.");
  }
}

function validateProducts(before, after, inventoryOnly = false) {
  const deltas = productStockChanges(before.products, after.products, !inventoryOnly, !inventoryOnly);
  if (!inventoryOnly) {
    const old = byId(before.products);
    for (const record of after.products || []) {
      const prior = old.get(record.id);
      if (prior) assertFields(prior, record, ["name", "categoryId", "sku", "barcode", "cost", "price", "wholesalePrice", "retailPrice", "unit", "taxRate", "stock", "minStock", "maxStock", "expiryDate", "batchNo", "image", "units", "variants", "status"], `Product ${record.id}`);
      else if (!record.id || !record.name || num(record.price) < 0) fail("A new product is invalid.");
    }
    if (removed(before.products, after.products).length) fail("Products must be archived, not deleted, through this workflow.");
  }
  for (const [productId, delta] of Object.entries(deltas)) {
    const product = (after.products || []).find((item) => item.id === productId);
    if (!product) fail("A product referenced by a stock change no longer exists.");
    if (!before.settings?.inventory?.allowNegative && num(product.stock) < 0) fail("Negative stock is not allowed.");
  }
  assertNewMovements(before.stockMovements, after.stockMovements, deltas, "Product");
}

function validateExpense(before, after) {
  const expenseChanges = changed(before.expenses, after.expenses);
  const oldExpenses = byId(before.expenses), newExpenses = byId(after.expenses);
  for (const { before: oldRecord, after: newRecord } of expenseChanges) {
    assertFields(oldRecord, newRecord, ["category", "amount", "method", "date", "note"], `Expense ${oldRecord.id}`);
    if (num(newRecord.amount) <= 0) fail("Expense amount must be greater than zero.");
  }
  for (const expense of added(before.expenses, after.expenses)) {
    if (!expense.id || num(expense.amount) <= 0) fail("A new expense is invalid.");
    const entries = (after.cash || []).filter((entry) => entry.type === "expense" && entry.expenseId === expense.id);
    if (entries.length !== 1 || !near(entries[0].amount, expense.amount)) fail("Each new expense must have one matching cash entry.");
  }
  for (const expense of removed(before.expenses, after.expenses)) {
    const oldEntries = (before.cash || []).filter((entry) => entry.type === "expense" && (entry.expenseId === expense.id || entry.ref === expense.ref));
    const newEntries = (after.cash || []).filter((entry) => entry.type === "expense" && (entry.expenseId === expense.id || entry.ref === expense.ref));
    if (oldEntries.length && oldEntries.length !== newEntries.length) fail("An expense and its cash entry must be removed together.");
  }
  const oldCash = byId(before.cash);
  for (const entry of after.cash || []) {
    const prior = oldCash.get(entry.id);
    if (!prior) {
      if (entry.type !== "expense" || !newExpenses.has(entry.expenseId)) fail("Cash entries can only be added for expenses.");
      assertPaymentMethod(entry, "Expense cash entry");
    } else {
      if (same(prior, entry)) continue;
      assertFields(prior, entry, ["amount", "method", "date", "note"], `Cash ${entry.id}`);
      if (entry.type !== "expense" || !newExpenses.has(entry.expenseId)) fail("An existing cash entry is not linked to this expense workflow.");
    }
  }
  for (const entry of removed(before.cash, after.cash)) {
    if (entry.type !== "expense" || !removed(before.expenses, after.expenses).some((expense) => expense.id === entry.expenseId || expense.ref === entry.ref)) fail("Only linked expense cash entries can be removed.");
  }
}

function validateCash(before, after) {
  for (const entry of added(before.cash, after.cash)) {
    if (!["opening", "in", "out"].includes(entry.type) || (entry.method && entry.method !== "cash")) fail("Manual cash entries must use opening, in, or out with cash.");
    assertPaymentMethod(entry, "Cash entry");
  }
  if (changed(before.cash, after.cash).length || removed(before.cash, after.cash).length) fail("Existing cash entries are immutable in this workflow.");
  for (const { before: oldShift, after: newShift } of changed(before.shifts, after.shifts)) {
    assertFields(oldShift, newShift, ["opening", "closedAt", "expected", "actual", "difference", "note"], `Shift ${oldShift.id}`);
    if (newShift.closedAt && !near(num(newShift.difference), num(newShift.actual) - num(newShift.expected))) fail("Shift difference does not match the counted cash.");
  }
  if (removed(before.shifts, after.shifts).length) fail("Shifts cannot be deleted.");
}

function validateCustomerPayment(before, after) {
  const entries = added(before.cash, after.cash);
  if (entries.length !== 1 || entries[0].type !== "customer_pay") fail("A customer payment must add exactly one customer payment entry.");
  const entry = entries[0]; assertPaymentMethod(entry, "Customer payment");
  if (changed(before.cash, after.cash).length || removed(before.cash, after.cash).length) fail("Existing cash entries are immutable in this workflow.");
  let allocated = 0;
  for (const { before: oldSale, after: newSale } of changed(before.sales, after.sales)) {
    assertFields(oldSale, newSale, ["paid"], `Sale ${oldSale.id}`, DERIVED.sales);
    const delta = round2(num(newSale.paid) - num(oldSale.paid));
    if (delta <= 0 || num(newSale.paid) < num(oldSale.paid)) fail("A customer payment cannot reduce or leave sale paid unchanged.");
    if (entry.saleId && entry.saleId !== oldSale.id) fail("The payment entry references a different sale.");
    allocated = round2(allocated + delta);
  }
  if (!changed(before.sales, after.sales).length || !near(allocated, entry.amount)) fail("Customer payment allocation does not match the cash entry.");
  if (entry.saleId && !changed(before.sales, after.sales).some(({ before: sale }) => sale.id === entry.saleId)) fail("The selected sale was not paid.");
  for (const { before: oldCustomer, after: newCustomer } of changed(before.customers, after.customers)) assertOnlyDerived(oldCustomer, newCustomer, "customers", "Customer");
  if (added(before.customers, after.customers).length || removed(before.customers, after.customers).length) fail("Customers cannot be added or removed by a payment.");
}

function validateSupplierPayment(before, after) {
  const entries = added(before.cash, after.cash);
  if (entries.length !== 1 || entries[0].type !== "supplier_pay") fail("A supplier payment must add exactly one supplier payment entry.");
  const entry = entries[0]; assertPaymentMethod(entry, "Supplier payment");
  if (changed(before.cash, after.cash).length || removed(before.cash, after.cash).length) fail("Existing cash entries are immutable in this workflow.");
  let allocated = 0;
  const purchaseChanges = changed(before.purchases, after.purchases);
  for (const { before: oldPurchase, after: newPurchase } of purchaseChanges) {
    assertFields(oldPurchase, newPurchase, ["paid", "balance"], `Purchase ${oldPurchase.id}`);
    const delta = round2(num(newPurchase.paid) - num(oldPurchase.paid));
    if (delta <= 0) fail("A supplier payment cannot reduce or leave a purchase paid unchanged.");
    const expectedBalance = Math.max(0, round2(num(newPurchase.total) - num(newPurchase.paid) - num(newPurchase.returnedAmount)));
    if (!near(newPurchase.balance, expectedBalance)) fail("Purchase balance does not match paid and returned amounts.");
    if (entry.purchaseId && entry.purchaseId !== oldPurchase.id) fail("The payment entry references a different purchase.");
    allocated = round2(allocated + delta);
  }
  if (!purchaseChanges.length || !near(allocated, entry.amount)) fail("Supplier payment allocation does not match the cash entry.");
  for (const { before: oldSupplier, after: newSupplier } of changed(before.suppliers, after.suppliers)) assertOnlyDerived(oldSupplier, newSupplier, "suppliers", "Supplier");
}

function validatePurchaseOrder(before, after) {
  if (changed(before.purchases, after.purchases).length || removed(before.purchases, after.purchases).length) fail("Purchase orders can only be added, not edited or removed.");
  const orders = added(before.purchases, after.purchases);
  if (!orders.length) fail("A purchase order is required.");
  const productIds = new Set((before.products || []).map((product) => product.id));
  const supplierIds = new Set((before.suppliers || []).map((supplier) => supplier.id));
  for (const order of orders) {
    if (!order.id || !order.ref || !supplierIds.has(order.supplierId) || !Array.isArray(order.items) || !order.items.length) fail("The purchase order is incomplete.");
    let total = 0;
    for (const item of order.items) {
      if (!productIds.has(item.productId) || num(item.qty) <= 0 || num(item.cost) < 0 || num(item.received) !== 0) fail("Purchase order items are invalid.");
      total = round2(total + num(item.cost) * num(item.qty));
    }
    if (!near(order.total, total) || !near(order.balance, total) || num(order.paid) !== 0 || order.status !== "ordered") fail("Purchase order totals or status are invalid.");
  }
  for (const { before: oldSupplier, after: newSupplier } of changed(before.suppliers, after.suppliers)) assertOnlyDerived(oldSupplier, newSupplier, "suppliers", "Supplier");
}

function validatePurchaseReceive(before, after) {
  const deltas = productStockChanges(before.products, after.products);
  const receiptDeltas = new Map();
  for (const { before: oldOrder, after: newOrder } of changed(before.purchases, after.purchases)) {
    if (oldOrder.items?.length !== newOrder.items?.length) fail("Purchase items cannot be added or removed while receiving.");
    for (let index = 0; index < (oldOrder.items || []).length; index += 1) {
      const oldItem = oldOrder.items[index], newItem = newOrder.items[index];
      assertFields(oldItem, newItem, ["received"], `Purchase item ${oldItem.productId}`);
      const delta = round2(num(newItem.received) - num(oldItem.received));
      if (delta < 0 || num(newItem.received) > num(oldItem.qty) + 0.001) fail("Received quantity is outside the ordered quantity.");
      if (delta) receiptDeltas.set(oldItem.productId, round2(num(receiptDeltas.get(oldItem.productId)) + delta));
    }
    const allReceived = (newOrder.items || []).every((item) => num(item.received) >= num(item.qty));
    if (newOrder.status !== (allReceived ? "received" : "partial")) fail("Purchase status does not match received quantities.");
  }
  for (const [productId, delta] of receiptDeltas) if (!near(deltas[productId] || 0, delta)) fail("Received quantities do not match product stock.");
  for (const [productId, delta] of Object.entries(deltas)) if (!near(receiptDeltas.get(productId) || 0, delta)) fail("Product stock changed without a matching receipt.");
  assertNewMovements(before.stockMovements, after.stockMovements, deltas, "Purchase receipt");
}

function validateSaleCancel(before, after) {
  const sales = changed(before.sales, after.sales);
  if (sales.length !== 1 || added(before.sales, after.sales).length || removed(before.sales, after.sales).length) fail("Cancellation must change exactly one existing sale.");
  const { before: oldSale, after: newSale } = sales[0];
  if (!["completed", "credit"].includes(oldSale.status) || newSale.status !== "cancelled") fail("Only a completed or credit sale can be cancelled.");
  if ((after.returns || []).some((record) => record.type === "sales" && record.saleId === oldSale.id)) fail("A sale with returns cannot be cancelled.");
  assertFields(oldSale, newSale, ["status", "cancelledAt", "cancelledBy", "cancelReason", "balance"], `Sale ${oldSale.id}`, DERIVED.sales);
  const expectedStock = new Map();
  for (const item of oldSale.items || []) expectedStock.set(item.productId, round2(num(expectedStock.get(item.productId)) + num(item.qty)));
  const deltas = productStockChanges(before.products, after.products);
  for (const [productId, qty] of expectedStock) if (!near(deltas[productId] || 0, qty)) fail("Cancelled sale quantities do not match restored stock.");
  for (const productId of Object.keys(deltas)) if (!expectedStock.has(productId)) fail("Cancellation changed stock for an unrelated product.");
  assertNewMovements(before.stockMovements, after.stockMovements, deltas, "Sale cancellation");
  const oldCash = byId(before.cash);
  for (const entry of added(before.cash, after.cash)) {
    if (entry.type !== "expense" || !oldCash.has(entry.reversalOf)) fail("Cancellation can only add linked cash reversals.");
    const original = oldCash.get(entry.reversalOf);
    if (!near(entry.amount, original.amount) || original.saleId !== oldSale.id && original.saleRef !== oldSale.ref) fail("Cash reversal does not match the original receipt.");
  }
  if (changed(before.cash, after.cash).length || removed(before.cash, after.cash).length) fail("Existing cash entries are immutable during cancellation.");
  for (const { before: oldCustomer, after: newCustomer } of changed(before.customers, after.customers)) assertOnlyDerived(oldCustomer, newCustomer, "customers", "Customer");
}

function validateSaleReturnValues(before, returnRecord, replacementSale = null) {
  const sale = byId(before.sales).get(returnRecord.saleId);
  const taxEnabled = sale.taxEnabled != null ? !!sale.taxEnabled : num(sale.tax) > 0;
  let amount = 0;
  for (const item of returnRecord.items || []) {
    const line = (sale.items || []).find((candidate) => candidate.productId === item.productId);
    if (!line) fail("A returned item does not belong to the original sale.");
    const qty = num(item.qty), gross = num(line.price) * qty;
    const fixed = num(line.qty) ? num(line.discountFixed) * (qty / num(line.qty)) : 0;
    const base = Math.max(0, gross - gross * num(line.discountPct) / 100 - fixed);
    const rate = num(line.taxRate);
    const tax = taxEnabled && rate > 0 ? (sale.taxInclusive ? base - base / (1 + rate / 100) : base * rate / 100) : 0;
    const total = sale.taxInclusive ? base : base + tax;
    if (!near(item.total, total)) fail("A returned item has an incorrect value.");
    amount = round2(amount + total);
  }
  if (!near(returnRecord.amount, amount)) fail("Return amount does not match its items.");
  if (replacementSale) {
    if (!near(returnRecord.replacementAmount, replacementSale.total) || !near(returnRecord.amount, replacementSale.total)) fail("Exchange values must match.");
    const subtotal = round2((replacementSale.items || []).reduce((sum, item) => sum + num(item.total), 0));
    if (!near(replacementSale.subtotal, subtotal)) fail("Replacement invoice subtotal is invalid.");
  } else {
    const outstanding = saleBalance(before, sale);
    const credit = round2(Math.min(amount, outstanding));
    const refund = round2(Math.max(0, amount - credit));
    if (!near(returnRecord.creditApplied, credit) || !near(returnRecord.refundedAmount, refund)) fail("Return settlement does not match the outstanding balance.");
  }
}

function validateSaleReturn(before, after) {
  const newReturns = added(before.returns, after.returns);
  if (newReturns.length !== 1 || changed(before.returns, after.returns).length || removed(before.returns, after.returns).length) fail("A sale return must add exactly one return record.");
  const returnRecord = newReturns[0], oldSale = byId(before.sales).get(returnRecord.saleId);
  if (!oldSale || returnRecord.type !== "sales" || !["refund", "exchange"].includes(returnRecord.returnType)) fail("The sale return is invalid.");
  const priorQty = new Map();
  for (const record of before.returns || []) if (record.type === "sales" && record.saleId === oldSale.id) for (const item of record.items || []) priorQty.set(item.productId, num(priorQty.get(item.productId)) + num(item.qty));
  const expectedDeltas = new Map();
  for (const item of returnRecord.items || []) {
    const oldLine = (oldSale.items || []).find((line) => line.productId === item.productId);
    if (!oldLine || num(item.qty) <= 0 || num(item.qty) + num(priorQty.get(item.productId)) > num(oldLine.qty) + 0.001) fail("Return quantity exceeds the remaining sold quantity.");
    expectedDeltas.set(item.productId, round2(num(expectedDeltas.get(item.productId)) + num(item.qty)));
  }
  if (!expectedDeltas.size) fail("A sale return must contain items.");
  const salesChanges = changed(before.sales, after.sales);
  for (const { before: oldRecord, after: newRecord } of salesChanges) {
    if (oldRecord.id !== oldSale.id) fail("Only the original sale and its derived balances may change.");
    assertFields(oldRecord, newRecord, [], `Sale ${oldRecord.id}`, DERIVED.sales);
  }
  const replacementSales = added(before.sales, after.sales);
  if (returnRecord.returnType === "exchange") {
    if (replacementSales.length !== 1 || replacementSales[0].exchangeFor !== oldSale.id || !near(replacementSales[0].paid, replacementSales[0].total)) fail("An exchange must add one fully paid replacement sale.");
    for (const item of replacementSales[0].items || []) expectedDeltas.set(item.productId, round2(num(expectedDeltas.get(item.productId)) - num(item.qty)));
  } else if (replacementSales.length) fail("A refund cannot create a replacement sale.");
  validateSaleReturnValues(before, returnRecord, returnRecord.returnType === "exchange" ? replacementSales[0] : null);
  if (removed(before.sales, after.sales).length) fail("Sales cannot be removed by a return.");
  const deltas = productStockChanges(before.products, after.products);
  for (const [productId, delta] of expectedDeltas) if (!near(deltas[productId] || 0, delta)) fail("Return quantities do not match product stock.");
  for (const productId of Object.keys(deltas)) if (!expectedDeltas.has(productId)) fail("A return changed unrelated product stock.");
  assertNewMovements(before.stockMovements, after.stockMovements, deltas, "Sale return");
  const refundEntries = added(before.cash, after.cash);
  for (const entry of refundEntries) {
    if (entry.type !== "expense" || entry.saleId !== oldSale.id || entry.returnRef !== returnRecord.ref || !near(entry.amount, returnRecord.refundedAmount)) fail("Sale refund cash entry is invalid.");
    assertPaymentMethod(entry, "Sale refund", true);
  }
  if (refundEntries.length !== (near(returnRecord.refundedAmount, 0) ? 0 : 1)) fail("Sale refund must have exactly one matching cash entry when money is refunded.");
  if (changed(before.cash, after.cash).length || removed(before.cash, after.cash).length) fail("Existing cash entries are immutable during a sale return.");
  for (const { before: oldCustomer, after: newCustomer } of changed(before.customers, after.customers)) {
    const allowed = returnRecord.method === "store_credit" ? ["storeCredit"] : [];
    assertFields(oldCustomer, newCustomer, allowed, `Customer ${oldCustomer.id}`, DERIVED.customers);
  }
}

function validatePurchaseReturn(before, after) {
  const newReturns = added(before.returns, after.returns);
  if (newReturns.length !== 1 || changed(before.returns, after.returns).length || removed(before.returns, after.returns).length) fail("A purchase return must add exactly one return record.");
  const returnRecord = newReturns[0], oldOrder = byId(before.purchases).get(returnRecord.poId);
  if (!oldOrder || returnRecord.type !== "purchase") fail("The purchase return is invalid.");
  const priorQty = new Map();
  for (const record of before.returns || []) if (record.type === "purchase" && record.poId === oldOrder.id) for (const item of record.items || []) priorQty.set(item.productId, num(priorQty.get(item.productId)) + num(item.qty));
  let returnAmount = 0;
  for (const item of returnRecord.items || []) {
    if (!near(item.total, num(item.cost) * num(item.qty))) fail("A purchase return item has an incorrect value.");
    returnAmount = round2(returnAmount + num(item.total));
  }
  if (!near(returnRecord.amount, returnAmount)) fail("Purchase return amount does not match its items.");
  const applied = round2(Math.min(returnAmount, num(oldOrder.balance)));
  const refundDue = round2(Math.max(0, returnAmount - applied));
  if (!near(returnRecord.applied, applied) || !near(returnRecord.refundedAmount, refundDue)) fail("Purchase return settlement does not match the payable balance.");
  const expectedDeltas = new Map();
  for (const item of returnRecord.items || []) {
    const oldItem = (oldOrder.items || []).find((line) => line.productId === item.productId);
    if (!oldItem || num(item.qty) <= 0 || num(item.qty) + num(priorQty.get(item.productId)) > num(oldItem.received) + 0.001) fail("Return quantity exceeds the remaining received quantity.");
    expectedDeltas.set(item.productId, round2(num(expectedDeltas.get(item.productId)) - num(item.qty)));
  }
  const deltas = productStockChanges(before.products, after.products);
  for (const [productId, delta] of expectedDeltas) if (!near(deltas[productId] || 0, delta)) fail("Purchase return quantities do not match product stock.");
  assertNewMovements(before.stockMovements, after.stockMovements, deltas, "Purchase return");
  const orderChanges = changed(before.purchases, after.purchases);
  if (orderChanges.length !== 1 || orderChanges[0].before.id !== oldOrder.id) fail("A purchase return must update its original purchase order.");
  const { before: oldRecord, after: newRecord } = orderChanges[0];
  assertFields(oldRecord, newRecord, ["items", "returnedAmount", "balance", "status"], `Purchase ${oldRecord.id}`);
  if (oldRecord.items?.length !== newRecord.items?.length) fail("Purchase items cannot be added or removed during a return.");
  for (let index = 0; index < (oldRecord.items || []).length; index += 1) {
    assertFields(oldRecord.items[index], newRecord.items[index], ["returned"], `Purchase item ${oldRecord.items[index].productId}`);
  }
  if (!near(newRecord.returnedAmount, num(oldRecord.returnedAmount) + returnAmount)) fail("Purchase returned amount is invalid.");
  const expectedBalance = Math.max(0, round2(num(newRecord.total) - num(newRecord.paid) - num(newRecord.returnedAmount)));
  if (!near(newRecord.balance, expectedBalance)) fail("Purchase balance does not match its return and payment.");
  const refundEntries = added(before.cash, after.cash);
  for (const entry of refundEntries) {
    if (entry.type !== "in" || entry.returnRef !== returnRecord.ref || !near(entry.amount, returnRecord.refundedAmount)) fail("Purchase refund cash entry is invalid.");
    assertPaymentMethod(entry, "Purchase refund");
  }
  if (refundEntries.length !== (near(returnRecord.refundedAmount, 0) ? 0 : 1)) fail("Purchase refund must have exactly one matching cash entry when money is refunded.");
  if (changed(before.cash, after.cash).length || removed(before.cash, after.cash).length) fail("Existing cash entries are immutable during a purchase return.");
  for (const { before: oldSupplier, after: newSupplier } of changed(before.suppliers, after.suppliers)) {
    const allowed = returnRecord.method === "credit" ? ["creditBalance"] : [];
    assertFields(oldSupplier, newSupplier, allowed, `Supplier ${oldSupplier.id}`, DERIVED.suppliers);
  }
}

export function validateTransition(before, after, intent) {
  if (intent === "crud") return validateCrud(before, after);
  if (intent === "products") return validateProducts(before, after);
  if (intent === "inventory") return validateProducts(before, after, true);
  if (intent === "expense") return validateExpense(before, after);
  if (intent === "cash") return validateCash(before, after);
  if (intent === "customer_payment") return validateCustomerPayment(before, after);
  if (intent === "supplier_payment") return validateSupplierPayment(before, after);
  if (intent === "purchase_order") return validatePurchaseOrder(before, after);
  if (intent === "purchase_receive") return validatePurchaseReceive(before, after);
  if (intent === "sale_cancel") return validateSaleCancel(before, after);
  if (intent === "sale_return") return validateSaleReturn(before, after);
  if (intent === "purchase_return") return validatePurchaseReturn(before, after);
  if (["settings", "expense_categories", "notification", "activity", "hold", "demo"].includes(intent)) return;
  fail("Unknown workspace transaction type.");
}
