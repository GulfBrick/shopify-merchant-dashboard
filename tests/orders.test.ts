import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { parseOrders } from "../src/lib/orders";
import { resolveDateRange } from "../src/lib/dates";
import { getNetSales, getReturns, getReturnRate } from "../src/lib/metrics";

const sample = readFileSync("data/sample.csv", "utf8");
const [header, first, second] = sample.trim().split(/\r?\n/);
const csv = (...lines: string[]) => [header, ...lines].join("\n");

test("the demo distinguishes returns received from returns on October purchases", () => {
  const rows = parseOrders(sample);
  const october = resolveDateRange("this_month");
  assert.equal(getNetSales(rows, october).netSalesCents, 8700);
  assert.equal(getReturns(rows, october).unitsReturned, 2);
  assert.equal(getReturnRate(rows, october).ratePct, 25);
});

test("a quoted comma, byte order mark, CRLF and blank optional fields round-trip", () => {
  const rows = parseOrders("\uFEFF" + csv(first, second).replaceAll("\n", "\r\n"));
  assert.equal(rows[0].productTitle, "Day Bag, 12L");
  assert.equal(rows[1].returned, false);
  assert.equal(rows[1].returnDate, null);
  assert.equal(rows[1].refundCents, 0);
  assert.equal(rows[1].returnReason, null);
});

test("amounts are read as decimal cents without floating point rounding", () => {
  const [item] = parseOrders(csv(second.replace("18.00,0.00,36.00", "0.29,0.01,0.57")));
  assert.equal(item.unitPriceCents, 29);
  assert.equal(item.lineTotalCents, 57);
  assert.equal(item.discountCents, 1);
});

test("missing headers, duplicate headers and duplicate line items fail explicitly", () => {
  assert.throws(() => parseOrders(header.replace("order_id", "wrong")), /order_id/);
  assert.throws(() => parseOrders(header.replace("order_id", "quantity")), /duplicate/i);
  assert.throws(() => parseOrders(csv(first, first)), /line_item_id/);
  assert.deepEqual(parseOrders(header), []);
});

test("invalid fields identify the failing record and column", () => {
  const cases: [string, RegExp][] = [
    [first.replace("2025-09-29", "2025-09-31"), /order_date/],
    [first.replace("2025-10-21", "2025-09-28"), /return_date/],
    [first.replace("2025-10-21", ""), /return_date/],
    [first.replace("false", "no"), /is_repeat_customer/],
    [first.replace("fulfilled", "unknown"), /fulfillment_status/],
    [first.replace(",1,48", ",0,48"), /quantity/],
    [first.replace("48.00", "48.005"), /unit_price/],
    [first.replace("48.00", "49.00"), /line_total/],
    [first.replace("buyer-a", ""), /customer_id/],
  ];
  for (const [badLine, expected] of cases) {
    assert.throws(() => parseOrders(csv(second, badLine)), (error) => {
      assert.ok(error instanceof Error);
      assert.match(error.message, /record 3/);
      assert.match(error.message, expected);
      return true;
    });
  }
});
