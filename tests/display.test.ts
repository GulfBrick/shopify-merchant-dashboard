import assert from "node:assert/strict";
import { test } from "node:test";
import { barScale, displayKind, formatRange, formatValue, productOutcomes, reportTitle } from "../src/lib/display";
import { loadOrders } from "../src/lib/orders";
import { buildReport } from "../src/lib/report";

const lines = loadOrders("data/sample.csv");
const october = { startDate: "2025-10-01", endDate: "2025-10-27" };

test("totals and rates use cards, including a true zero and an unavailable rate", () => {
  const zero = buildReport([], "getNetSales", october);
  const missing = buildReport([], "getReturnRate", october);
  const repeat = buildReport(lines, "getRepeatCustomerRate", october);
  for (const report of [zero, missing, repeat]) assert.equal(displayKind(report), "number");
  assert.equal(formatValue(zero.rows[0].value, zero.unit), "$0.00");
  assert.equal(formatValue(missing.rows[0].value, missing.unit), "N/A");
  assert.equal(reportTitle(missing), "Return rate");
  assert.equal(reportTitle(repeat), "Repeat customer rate");
});

test("one group still uses a bar and no groups show the empty state", () => {
  const returns = buildReport(lines, "getReturns", { ...october, groupBy: "product" });
  assert.equal(returns.rows.length, 1);
  assert.equal(displayKind(returns), "bar");
  assert.equal(reportTitle(returns), "Returns by product");
  assert.equal(displayKind(buildReport([], "getReturns", returns.query)), "empty");
  const reasons = buildReport(lines, "getReturns", { ...october, groupBy: "reason" });
  assert.equal(reportTitle(reasons), "Returns by reason");
});

test("product comparisons switch to tables only for explicit rankings without an interval", () => {
  const bars = buildReport(lines, "getProductSales", october);
  assert.equal(displayKind(bars), "bar");
  assert.equal(reportTitle(bars), "Units ordered by product");
  const ranked = buildReport(lines, "getProductSales", { ...october, rankBy: "netSalesCents", limit: 10 });
  assert.equal(displayKind(ranked), "table");
  assert.equal(reportTitle(ranked), "Top 10 products by revenue");
  assert.equal(displayKind(buildReport([], "getProductSales", ranked.query)), "empty");
  const single = buildReport(lines, "getProductSales", { ...october, rankBy: "netUnitsSold", limit: 1 });
  assert.equal(displayKind(single), "table");
  assert.equal(reportTitle(single), "Top product by units kept");
  const weekly = buildReport(lines, "getProductSales", { ...ranked.query, interval: "week" });
  assert.equal(displayKind(weekly), "line");
  assert.equal(reportTitle(weekly), "Weekly revenue for top 10 products");
});

test("time series retain line charts for sales, grouped rates and missing periods", () => {
  const sales = buildReport(lines, "getNetSales", { ...october, interval: "week" });
  const rates = buildReport(lines, "getReturnRate", { ...october, groupBy: "category", interval: "day" });
  const repeat = buildReport([], "getRepeatCustomerRate", { ...october, interval: "month" });
  for (const report of [sales, rates, repeat]) assert.equal(displayKind(report), "line");
  assert.equal(reportTitle(sales), "Weekly net sales");
  assert.equal(reportTitle(rates), "Daily return rate by category");
  assert.equal(reportTitle(repeat), "Monthly repeat customer rate");
});

test("money converts cents once, percentages retain their scale and counts stay visible", () => {
  assert.equal(formatValue(123456, "cents"), "$1,234.56");
  assert.equal(formatValue(105, "cents", "EUR"), "€1.05");
  assert.equal(formatValue(25, "percent"), "25%");
  assert.equal(formatValue(42.129, "percent"), "42.13%");
  assert.equal(formatValue(0, "percent"), "0%");
  assert.equal(formatValue(0, "units"), "0");
  assert.equal(formatValue(10000, "units"), "10,000");
  assert.equal(formatValue(null, "units"), "N/A");
});

test("negative revenue extends left from a common zero baseline", () => {
  const report = buildReport(lines, "getProductSales", { ...october, rankBy: "netSalesCents" });
  const scale = barScale({ ...report, rows: [{label: "A", value: -200}, {label: "B", value: 600}] });
  assert.equal(scale.zero, 25);
  assert.deepEqual(scale.position(-200), { left: 0, width: 25 });
  assert.deepEqual(scale.position(600), { left: 25, width: 75 });
  assert.deepEqual(scale.position(0), { left: 25, width: 0 });
});

test("different products with the same name keep separate trend lines and table labels", () => {
  const matching = lines.map(line => ({ ...line, productTitle: "Travel set" }));
  const monthly = buildReport(matching, "getProductSales", { ...october, interval: "month" });
  const ranked = buildReport(matching, "getProductSales", { ...october, limit: 10 });
  assert.deepEqual(monthly.rows.map(r => r.series), ["Travel set (bag)", "Travel set (flask)"]);
  assert.deepEqual(ranked.rows.map(r => r.label), monthly.rows.map(r => r.series));
  assert.deepEqual(monthly.rows.map(r => r.value), [4, 3]);
});

test("calendar ranges omit redundant dates but preserve both years across New Year's Day", () => {
  assert.equal(formatRange(october), "Oct 1 – 27, 2025");
  assert.equal(formatRange({ startDate: "2025-09-01", endDate: "2025-10-26" }), "Sep 1 – Oct 26, 2025");
  assert.equal(formatRange({ startDate: "2024-02-29", endDate: "2024-02-29" }), "Feb 29, 2024");
  assert.equal(formatRange({ startDate: "2024-12-31", endDate: "2025-01-02" }), "Dec 31, 2024 – Jan 2, 2025");
});

test("product comparison uses the purchase cohort, including returns after its end", () => {
  const orders = loadOrders("data/apparel-demo.csv");
  const result = productOutcomes(buildReport(orders, "getProductSales", {
    startDate: "2025-09-01", endDate: "2025-10-26", rankBy: "netSalesCents", limit: 5,
  }));
  assert.equal(result.scale, 7);
  assert.deepEqual(result.pair?.less, {
    label: "Fjord Winter Jacket", ordered: 7, kept: 4, returned: 3, other: 0, sales: 64000,
  });
  assert.equal(result.pair?.more.label, "Swell Hoodie");
  assert.equal(result.pair?.more.kept, 7);
});

test("unfulfilled units stay separate and cannot produce a misleading comparison", () => {
  const orders = loadOrders("data/apparel-demo.csv");
  const report = buildReport(orders, "getProductSales", {startDate:"2025-09-01", endDate:"2025-10-26"});
  const { rows } = productOutcomes(report);
  const brook = rows.find(row => row.label === "Brook Hoodie");
  assert.deepEqual([brook?.ordered, brook?.kept, brook?.returned, brook?.other], [2, 0, 0, 2]);
  const mixed = { ...report, rows: [
    { label:"A", unitsOrdered: 2, unitsFulfilled: 1, netUnitsSold: 1, value: 2 },
    { label:"B", unitsOrdered: 2, unitsFulfilled: 2, netUnitsSold: 2, value: 2 },
  ] };
  assert.equal(productOutcomes(mixed).pair, undefined);
  assert.equal(productOutcomes({ ...report, rows: [] }).scale, 1);
});
