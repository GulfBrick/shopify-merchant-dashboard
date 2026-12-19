import assert from "node:assert/strict";
import { test } from "node:test";
import { loadOrders } from "../src/lib/orders";
import { buildOverview } from "../src/lib/overview";

const rows = loadOrders("data/sample.csv");
const periods = buildOverview(rows);

test("overview uses five inclusive periods with matching totals and complete trend axes", () => {
  assert.deepEqual(periods.map(({ label, range, metrics }) => [
    label, range.startDate, range.endDate, metrics[0].trend.query.interval, metrics[0].trend.rows.length,
  ]), [
    ["Last 8 weeks", "2025-09-01", "2025-10-26", "week", 8],
    ["This month", "2025-10-01", "2025-10-27", "day", 27],
    ["Last 7 days", "2025-10-21", "2025-10-27", "day", 7],
    ["Last month", "2025-09-01", "2025-09-30", "day", 30],
    ["All dates", "2025-05-01", "2025-10-27", "month", 6],
  ]);
  for (const { range, metrics } of periods) {
    assert.deepEqual(metrics.map(({ total }) => total.metric), [
      "getNetSales", "getProductSales", "getReturns", "getReturnRate", "getRepeatCustomerRate",
    ]);
    for (const { total, trend } of metrics) {
      assert.equal(total.chart, "number");
      assert.equal(total.rows.length, 1);
      assert.deepEqual(total.query, range);
      assert.equal(trend.metric, total.metric);
      assert.equal(trend.unit, total.unit);
      assert.equal(trend.chart, "line");
      assert.equal(trend.rows.length, metrics[0].trend.rows.length);
      assert.equal(trend.rows[0].startDate, range.startDate);
      assert.equal(trend.rows.at(-1)?.endDate, range.endDate);
    }
  }
});

test("units sum all products and statuses, with distinct return and repeat denominators", () => {
  const { metrics } = periods[1];
  assert.deepEqual(metrics.map(({ total }) => total.rows[0].value), [8700, 7, 2, 25, 66.67]);
  assert.equal(metrics[1].trend.rows[1].unitsOrdered, 3);
  const weekly = periods[0].metrics[1].trend.rows;
  assert.deepEqual(weekly.map((r) => r.value), [0, 0, 0, 0, 4, 0, 0, 4]);
  assert.ok(weekly.every((r) => !r.series && !r.productId));
  assert.doesNotMatch(JSON.stringify(periods), /customerId|lineItemId|orderId|buyer-|demo-/);
});

test("the five highest revenue products do not limit the units total", () => {
  const items = Array.from({ length: 6 }, (_, i) => ({
    ...rows[1], lineItemId: "test-" + i, productId: String(i), productTitle: "Item " + i,
    unitPriceCents: 100 + i, lineTotalCents: (100 + i) * 2,
  }));
  const { products, metrics } = buildOverview(items)[1];
  assert.equal(products.unit, "cents");
  assert.deepEqual(products.rows.map((r) => r.value), [210, 208, 206, 204, 202]);
  assert.equal(metrics[1].total.rows[0].value, 12);
});

test("empty periods have zero counts, undefined rates and no invented products", () => {
  const { metrics, products } = buildOverview([])[0];
  assert.deepEqual(products.rows, []);
  assert.deepEqual(metrics.map(({ total }) => total.rows[0].value), [0, 0, 0, null, null]);
  assert.deepEqual(metrics[1].trend.rows.map((r) => r.value), Array(8).fill(0));
});

test("apparel channels recompute totals, products and return reasons on the same calendar", () => {
  const apparel = buildOverview(loadOrders("data/apparel-demo.csv"), true);
  const week = apparel[2];
  assert.deepEqual(week.range, { startDate: "2025-10-20", endDate: "2025-10-26" });
  assert.ok(week.channels);
  const { online, store } = week.channels;
  assert.deepEqual(online.metrics.map(m => m.total.rows[0].value), [53500, 6, 3, 0, 33.33]);
  assert.deepEqual(store.metrics.map(m => m.total.rows[0].value), [6800, 1, 1, 0, 100]);
  assert.equal(online.products.rows[0].label, "Fjord Winter Jacket");
  assert.equal(store.products.rows[0].label, "Ridge Sweater");
  assert.deepEqual(online.reasons.rows.map(row => [row.label, row.value]), [["Too small", 2], ["Colour", 1]]);
  assert.deepEqual(store.reasons.rows.map(row => [row.label, row.value]), [["Too wide", 1]]);

  for (const period of apparel) {
    assert.ok(period.channels);
    for (const scope of [period, period.channels.online, period.channels.store]) {
      assert.deepEqual(scope.range, period.range);
      assert.deepEqual(scope.reasons.query, { ...period.range, groupBy: "reason" });
      const returns = scope.metrics[2].total.rows[0];
      assert.equal(scope.reasons.rows.reduce((n, row) => n + (row.unitsReturned ?? 0), 0), returns.unitsReturned);
      assert.equal(scope.reasons.rows.reduce((n, row) => n + (row.refundCents ?? 0), 0), returns.refundCents);
      if (scope !== period) assert.equal(scope.channels, undefined);
    }
  }
  assert.doesNotMatch(JSON.stringify(apparel), /customerId|lineItemId|orderId|guest\d/);
});

test("unknown sales channels stay in the combined view and leave both named scopes empty", () => {
  const [line] = loadOrders("data/apparel-demo.csv");
  const all = buildOverview([{ ...line, salesChannel: "Online Store Wholesale" }], true)[4];
  assert.equal(all.metrics[1].total.rows[0].value, line.quantity);
  assert.ok(all.channels);
  for (const scope of [all.channels.online, all.channels.store]) {
    assert.deepEqual(scope.metrics.map(m => m.total.rows[0].value), [0, 0, 0, null, null]);
    assert.deepEqual(scope.metrics[1].trend.rows.map(row => row.value), Array(6).fill(0));
    assert.deepEqual(scope.products.rows, []);
    assert.deepEqual(scope.reasons.rows, []);
  }
});
