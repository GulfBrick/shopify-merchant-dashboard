import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AnswerReport, DataTable } from "../src/components/report-view";
import { streamQuestion, type ChatUpdate } from "../src/lib/chat-stream";
import { getRepeatCustomerRate } from "../src/lib/metrics";
import { loadOrders } from "../src/lib/orders";
import { buildReport, type Report } from "../src/lib/report";

const apparel = loadOrders("data/apparel-demo.csv");
const period = { startDate: "2025-09-27", endDate: "2025-10-26" };
const october = { startDate: "2025-10-01", endDate: "2025-10-27" };

function render(report: Report) {
  return renderToStaticMarkup(createElement(AnswerReport, { report, saved: false, toggle: () => {} }));
}

test("sales channels reconcile with total net sales in both chart and table views", () => {
  const split = buildReport(apparel, "getNetSales", { ...period, groupBy: "channel" });
  assert.equal(split.chart, "bar");
  assert.equal(split.unit, "cents");
  assert.deepEqual(split.rows.map(r => [r.label, r.value]), [["Online Store", 143600], ["Point of Sale", 17800]]);
  assert.equal(split.rows.reduce((sum, r) => sum + r.value!, 0), buildReport(apparel, "getNetSales", period).rows[0].value);
  for (const html of [render(split), renderToStaticMarkup(createElement(DataTable, { report: split }))]) {
    assert.match(html, /Sales channel/);
    assert.match(html, /\$1,436\.00/);
    assert.match(html, /\$178\.00/);
  }
});

test("exact frequency counts distinct checkouts per buyer inside the period", () => {
  const line = (customerId: string, orderId: string, orderDate = "2025-10-01") => ({
    ...apparel[0], customerId, orderId, orderDate, isRepeatCustomer: customerId === "single",
  });
  const rows = [
    line("single", "a"), line("single", "a"), line("single", "previous", "2025-09-30"),
    line("twice", "b"), line("twice", "b"), line("twice", "c", "2025-10-27"),
    line("three", "d"), line("three", "e"), line("three", "f"),
  ];
  const query = { ...october, ordersPerBuyer: 2 };
  assert.deepEqual(getRepeatCustomerRate(rows, query), { matchingCustomers: 1, totalCustomers: 3 });
  const report = buildReport(apparel, "getRepeatCustomerRate", query);
  assert.equal(report.unit, "buyers");
  assert.deepEqual(report.rows, [{ label: "Buyers with exactly 2 orders", value: 2, totalCustomers: 12 }]);
  const html = render(report);
  assert.match(html, /Buyers with exactly 2 orders/);
  assert.match(html, /<strong>2<\/strong>/);
  assert.doesNotMatch(html, /%|undefined/);
  assert.throws(() => buildReport(apparel, "getNetSales", query));
  assert.throws(() => buildReport(apparel, "getRepeatCustomerRate", { ...query, ordersPerBuyer: 1.5 }));
});

test("a category union deduplicates buyers and reports unavailable rates for no matches", () => {
  const rows = [
    { ...apparel[0], orderDate: period.startDate, customerId: "a", productCategory: "Gloves", isRepeatCustomer: true },
    { ...apparel[1], orderDate: period.startDate, customerId: "a", productCategory: "Hats", isRepeatCustomer: false },
    { ...apparel[2], orderDate: period.endDate, customerId: "b", productCategory: "Hats", isRepeatCustomer: false },
    { ...apparel[3], orderDate: period.endDate, customerId: "c", productCategory: "Other", isRepeatCustomer: true },
  ];
  const query = { ...period, categories: ["Hats", "Gloves"] };
  assert.deepEqual(getRepeatCustomerRate(rows, query), { totalCustomers: 2, repeatCustomers: 1, ratePct: 50 });
  const missing = buildReport(apparel, "getRepeatCustomerRate", query);
  assert.equal(missing.rows[0].value, null);
  assert.equal(missing.rows[0].totalCustomers, 0);
  const html = render(missing);
  assert.match(html, /Hats or Gloves/);
  assert.match(html, /N\/A/);
  assert.match(html, /0 buyers/);
  assert.doesNotMatch(html, /0%/);
});

test("the browser preserves report units and filters without buyer or order identifiers", async t => {
  const reports = [
    buildReport(apparel, "getNetSales", { ...period, groupBy: "channel" }),
    buildReport(apparel, "getRepeatCustomerRate", { ...october, ordersPerBuyer: 2 }),
    buildReport(apparel, "getRepeatCustomerRate", { ...period, categories: ["Hats", "Gloves"] }),
  ].map(report => ({ ...report, source: "apparel" }));
  let next = 0;
  t.mock.method(globalThis, "fetch", async () => {
    const event = { type: "tool-output-available", output: reports[next++] };
    return new Response("data: " + JSON.stringify(event) + "\n\ndata: [DONE]\n\n", {
      headers: { "Content-Type": "text/event-stream" },
    });
  });
  for (const report of reports) {
    const events: ChatUpdate[] = [];
    await streamQuestion("Test report", new AbortController().signal, e => events.push(e));
    assert.deepEqual(events, [{ type: "report", report }]);
    assert.doesNotMatch(JSON.stringify(events), /customerId|lineItemId|orderId|guest\d|fit\d/);
  }
});
