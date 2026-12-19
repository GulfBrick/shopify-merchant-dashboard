import assert from "node:assert/strict";
import { test } from "node:test";
import { storeSource } from "../src/lib/store-source";
import { screenQuestion, selectFilters, consistent, requestedInput, type ToolInput } from "../src/lib/merchant-question";
import { loadOrders } from "../src/lib/orders";
import { buildOverview } from "../src/lib/overview";
import { buildReport, type MetricName } from "../src/lib/report";
import { displayKind } from "../src/lib/display";

const rows = loadOrders("data/apparel-demo.csv");
const defaultRange = { startDate: "2025-09-27", endDate: "2025-10-26" };
const week = { startDate: "2025-10-20", endDate: "2025-10-26" };

test("private exports require local development and a deliberate choice", () => {
  const env = { ORDERS_SOURCE: "private", NODE_ENV: "development" };
  assert.equal(storeSource({}), "sample");
  assert.equal(storeSource(env), "private");
  assert.equal(storeSource({ ...env, NODE_ENV: "production" }), null);
  assert.equal(storeSource({ ...env, VERCEL: "1" }), null);
  assert.equal(storeSource({ ...env, VERCEL_ENV: "preview" }), null);
  assert.equal(storeSource({ ORDERS_SOURCE: "../private/orders.csv" }), null);
  assert.equal(storeSource({ ORDERS_SOURCE: "apparel", VERCEL_ENV: "preview" }), "apparel");
});

test("apparel windows end on a completed day, except for named in-progress periods", () => {
  assert.deepEqual(screenQuestion("Sales last 7 days", true), buildOverview(rows, true)[2].range);
  assert.deepEqual(screenQuestion("Sales last 30 days", true), defaultRange);
  assert.deepEqual(screenQuestion("Sales this month", true), { startDate: "2025-10-01", endDate: "2025-10-27" });
  assert.deepEqual(screenQuestion("sales last 30 days"), { startDate: "2025-09-28", endDate: "2025-10-27" });
  assert.ok("clarification" in screenQuestion("sales December 2025", true));
  assert.ok("clarification" in screenQuestion("sales last year", true));
  assert.ok("clarification" in screenQuestion("What was this month's ad spend?", true));
  assert.ok("clarification" in screenQuestion("How many jackets do we have in stock?", true));
});

// Deterministic expectations only. These cases supply the proposed arguments,
// so they cannot grade a model, measure rendering time or stand in for a live run.
function expected(question: string, metric: MetricName, input: ToolInput) {
  assert.deepEqual(screenQuestion(question, true), { startDate: input.startDate, endDate: input.endDate });
  assert.ok(consistent(question, metric, input));
  const result = selectFilters(rows, requestedInput(input, question), question);
  assert.ok(result);
  const report = buildReport(result.rows, metric, result.query);
  assert.doesNotMatch(JSON.stringify(report), /guest\d|customerId|lineItemId|orderId/);
  return report;
}

test("winter jackets exclude rain jackets and a return on the next Monday", () => {
  const question = "Which winter jackets came back last week?";
  const report = expected(question, "getReturns", { ...week, product: "winter jacket", groupBy: "product" });
  assert.equal(displayKind(report), "bar");
  assert.deepEqual(report.rows.map(row => [row.label, row.value, row.refundCents]),
    [["Fjord Winter Jacket", 2, 32000], ["Cairn Winter Jacket", 1, 13500]]);
  assert.equal(selectFilters(rows, { ...week, category: "Jackets" }, question), undefined);
  assert.equal(selectFilters(rows, { ...week, product: "jacket" }, question), undefined);
  const all = expected("Which jackets came back last week?", "getReturns",
    { ...week, category: "Jackets", groupBy: "product" });
  assert.equal(all.rows.reduce((sum, row) => sum + (row.value ?? 0), 0), 4);
});

test("all dates matches the overview and can't override another named range", () => {
  assert.deepEqual(screenQuestion("sales for all dates", true), buildOverview(rows, true)[4].range);
  assert.ok("clarification" in screenQuestion("sales for all time versus last week", true));
});

test("a named jacket cannot be broadened to all winter jackets or all jackets", () => {
  for (const [name, broad, count] of [["Fjord winter jacket", "winter jacket", 2], ["rain jacket", "jacket", 1]] as const) {
    const q = "Which " + name + "s came back last week?";
    assert.equal(selectFilters(rows, { ...week, product: broad }, q), undefined);
    const filtered = expected(q, "getReturns", { ...week, product: name, groupBy: "product" });
    assert.deepEqual(filtered.rows.map(row => row.value), [count]);
  }
});

test("The apparel report uses only the requested channel", () => {
  const q = "Show net sales from the Online Store only for the last 30 days";
  const report = expected(q, "getNetSales", { ...defaultRange, salesChannel: "Online Store" });
  assert.equal(report.rows[0].value, 143600);
  assert.equal(selectFilters(rows, defaultRange, q), undefined);
});

test("The apparel report ranks all qualifying hoodies, with no extra rows", () => {
  const report = expected("For August, which were the top 5 hoodies by units ordered?", "getProductSales", {
    startDate: "2025-08-01", endDate: "2025-08-31", category: "Hoodies", limit: 5, rankBy: "unitsOrdered",
  });
  assert.equal(displayKind(report), "table");
  assert.deepEqual(report.rows.map(r => r.value), [3, 2, 1]);
});

test("a category includes styles whose titles omit the category name", () => {
  const styles = rows.map(row => row.productTitle === "Swell Hoodie" ? { ...row, productTitle: "Swell" } : row);
  const question = "Which hoodies sold best in August?";
  const dates = { startDate: "2025-08-01", endDate: "2025-08-31" };
  const args = requestedInput({ ...dates, product: "hoodie" }, question, styles);
  assert.deepEqual(args, { ...dates, category: "Hoodies" });
  assert.deepEqual(requestedInput({ ...dates, category: "Hoodies", product: "hoodie" }, question, styles), args);
  const selection = selectFilters(styles, args, question);
  assert.ok(selection);
  const report = buildReport(selection.rows, "getProductSales", selection.query);
  assert.deepEqual(report.rows.map(row => row.value), [3, 2, 1]);
  const named = { ...dates, product: "field hoodie" };
  assert.deepEqual(requestedInput(named, "Which Field Hoodies sold in August?", styles), named);
});

test("a filtered rate retains only a requested breakdown", () => {
  const args = { ...defaultRange, category: "Boots", groupBy: "product" as const };
  assert.deepEqual(requestedInput(args, "Boot return rate?", rows, "getReturnRate"), { ...defaultRange, category: "Boots" });
  assert.deepEqual(requestedInput(args, "Boot return rate by product?", rows, "getReturnRate"), args);
});

test("The apparel report uses the fulfilled boot cohort", () => {
  const report = expected("What is the recent return rate for boots?", "getReturnRate", { ...defaultRange, category: "Boots" });
  const [row] = report.rows;
  assert.deepEqual([row.unitsReturned, row.unitsFulfilled, row.value], [1, 4, 25]);
});

test("The apparel report groups the jacket typo by reason and return date", () => {
  const report = expected("In September, show return reasons for jakets", "getReturns", {
    startDate: "2025-09-01", endDate: "2025-09-30", category: "Jackets", groupBy: "reason",
  });
  assert.deepEqual(report.rows.map(r => [r.label, r.value]), [["Too small", 3], ["Colour", 1]]);
});

test("The apparel report counts distinct buyers across the demo default range", () => {
  const report = expected("What share of buyers are repeat customers?", "getRepeatCustomerRate", defaultRange);
  const [row] = report.rows;
  assert.deepEqual([row.repeatCustomers, row.totalCustomers, row.value], [4, 13, 30.77]);
});
