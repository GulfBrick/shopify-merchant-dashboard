import assert from "node:assert/strict";
import { test } from "node:test";
import { loadOrders } from "../src/lib/orders";
import { buildReport } from "../src/lib/report";

const lines = loadOrders("data/sample.csv");
const october = { startDate: "2025-10-01", endDate: "2025-10-27" };

test("rank products by revenue, ordered units or units kept after returns", () => {
  const revenue = buildReport(lines, "getProductSales", { ...october, rankBy: "netSalesCents" });
  assert.equal(revenue.unit, "cents");
  assert.equal(revenue.chart, "bar");
  assert.deepEqual(revenue.rows.map((r) => [r.productId, r.value]), [["bag", 5100], ["flask", 3600]]);
  const ordered = buildReport(lines, "getProductSales", { ...october, limit: 1 });
  const kept = buildReport(lines, "getProductSales", { ...october, rankBy: "netUnitsSold", limit: 1 });
  assert.deepEqual(ordered.rows.map((r) => [r.productId, r.value]), [["bag", 4]]);
  assert.deepEqual(kept.rows.map((r) => [r.productId, r.value]), [["flask", 2]]);
  assert.equal(kept.unit, "units");
});

test("weeks run Monday through Sunday with clipped endpoints and empty periods", () => {
  const sales = buildReport(lines, "getNetSales", { ...october, interval: "week" });
  assert.equal(sales.chart, "line");
  assert.deepEqual(sales.rows.map((r) => [r.startDate, r.endDate, r.value]), [
    ["2025-10-01", "2025-10-05", 3900],
    ["2025-10-06", "2025-10-12", 0],
    ["2025-10-13", "2025-10-19", 0],
    ["2025-10-20", "2025-10-26", 4800],
    ["2025-10-27", "2025-10-27", 0],
  ]);
});

test("weekly product series use the top product for the whole period", () => {
  const result = buildReport(lines, "getProductSales", {
    ...october, interval: "week", rankBy: "netSalesCents", limit: 1,
  });
  assert.ok(result.rows.every((r) => r.series === "Day Bag, 12L"));
  assert.deepEqual(result.rows.map((r) => r.value), [300, 0, 0, 4800, 0]);
});

test("returns by category, product and reason include a September purchase returned in October", () => {
  for (const [groupBy, label] of [
    ["category", "Bags"], ["product", "Day Bag, 12L"], ["reason", "Too small"],
  ] as const) {
    const report = buildReport(lines, "getReturns", { ...october, groupBy });
    assert.deepEqual(report.rows.map((r) => [r.label, r.value, r.refundCents]), [[label, 2, 8800]]);
  }
  const daily = buildReport(lines, "getReturns", {
    startDate: "2025-10-20", endDate: "2025-10-22", interval: "day",
  });
  assert.deepEqual(daily.rows.map((r) => r.value), [0, 1, 0]);
});

test("monthly rates use order dates, preserve the counts and leave missing rates null", () => {
  const rates = buildReport(lines, "getReturnRate", {
    startDate: "2025-09-29", endDate: "2025-11-02", interval: "month",
  });
  assert.equal(rates.unit, "percent");
  assert.deepEqual(rates.rows.map((r) => [r.label, r.unitsReturned, r.unitsFulfilled, r.value]), [
    ["2025-09", 1, 1, 100],
    ["2025-10", 1, 4, 25],
    ["2025-11", 0, 0, null],
  ]);
  const categories = buildReport(lines, "getReturnRate", { ...october, groupBy: "category" });
  assert.deepEqual(categories.rows.map((r) => [r.label, r.value]), [["Bags", 50], ["Drinkware", 0]]);
});

test("repeat customers are distinct within each period and raw identifiers stay private", () => {
  const repeat = buildReport(lines, "getRepeatCustomerRate", october);
  assert.equal(repeat.chart, "number");
  assert.equal(repeat.rows[0].value, 66.67);
  assert.equal(repeat.rows[0].totalCustomers, 3);
  assert.equal(repeat.rows[0].repeatCustomers, 2);
  assert.doesNotMatch(JSON.stringify(repeat), /customerId|lineItemId|orderId|buyer-/);
  const weekly = buildReport(lines, "getRepeatCustomerRate", { ...october, interval: "week" });
  assert.deepEqual(weekly.rows.map((r) => r.value), [0, null, null, 66.67, null]);
});

test("filters apply before ranking and empty matches have no invented groups", () => {
  const query = { ...october, category: "Bags", productId: "bag", salesChannel: "Online Store" };
  assert.equal(buildReport(lines, "getNetSales", query).rows[0].value, 300);
  const empty = { ...query, category: "Drinkware" };
  assert.deepEqual(buildReport(lines, "getProductSales", empty).rows, []);
  assert.equal(buildReport(lines, "getNetSales", empty).rows[0].value, 0);
  assert.equal(buildReport(lines, "getRepeatCustomerRate", empty).rows[0].value, null);
  assert.throws(() => buildReport(lines, "getNetSales", { ...query, groupBy: "reason" }));
  assert.throws(() => buildReport(lines, "getReturns", { ...query, limit: 0 }));
});
