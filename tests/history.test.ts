import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import { getNetSales, getProductSales, getRepeatCustomerRate, getReturnRate, getReturns } from "../src/lib/metrics";
import { loadOrders } from "../src/lib/orders";

// Keep the export and its exact totals out of the shared test source.
const file = "data/private/orders.csv";
const enabled = process.env.RUN_PRIVATE_HISTORY_TESTS === "1" && existsSync(file);
const options = { skip: !enabled && "Requires opt-in and a local private export" };

test("private metrics reconcile to the order lines in each calendar month", options, () => {
  const rows = loadOrders(file);
  assert.ok(rows.length > 0);
  for (let month = 5; month <= 10; month++) {
    const startDate = "2025-" + String(month).padStart(2, "0") + "-01";
    const endDate = new Date(Date.UTC(2025, month, 0)).toISOString().slice(0, 10);
    const range = { startDate, endDate };
    const orders = rows.filter(r => r.orderDate >= startDate && r.orderDate <= endDate);
    const shipped = orders.filter(r => r.fulfillmentStatus === "fulfilled");
    const totals = getProductSales(rows, range);
    assert.equal(totals.length, new Set(orders.map(r => r.productId)).size);
    assert.equal(totals.reduce((n, p) => n + p.unitsOrdered, 0), orders.reduce((n, r) => n + r.quantity, 0));
    assert.equal(totals.reduce((n, p) => n + p.netUnitsSold, 0),
      shipped.reduce((n, r) => n + (r.returned ? 0 : r.quantity), 0));
    assert.equal(getNetSales(rows, range).netSalesCents,
      shipped.reduce((n, r) => n + r.lineTotalCents - r.refundCents, 0));
    const repeat = getRepeatCustomerRate(rows, range);
    assert.equal(repeat.totalCustomers, new Set(orders.map(r => r.customerId)).size);
    assert.equal(repeat.repeatCustomers, new Set(orders.filter(r => r.isRepeatCustomer).map(r => r.customerId)).size);
    const rate = getReturnRate(rows, range);
    assert.equal(rate.unitsFulfilled, shipped.reduce((n, r) => n + r.quantity, 0));
    assert.equal(rate.unitsReturned, shipped.filter(r => r.returned).reduce((n, r) => n + r.quantity, 0));
  }
});

test("cross-month returns use the return event date and recorded refund", options, () => {
  const rows = loadOrders(file);
  const events = rows.filter(r => r.returned && r.returnDate && r.returnDate.slice(0, 7) !== r.orderDate.slice(0, 7));
  assert.ok(events.length > 0);
  for (const line of events) {
    const day = line.returnDate!;
    const onDay = rows.filter(r => r.returnDate === day);
    const result = getReturns(rows, { startDate: day, endDate: day });
    assert.equal(result.unitsReturned, onDay.reduce((n, r) => n + r.quantity, 0));
    assert.equal(result.refundCents, onDay.reduce((n, r) => n + r.refundCents, 0));
  }
});
