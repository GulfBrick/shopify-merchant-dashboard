import assert from "node:assert/strict";
import { test } from "node:test";
import {
  getNetSales,
  getProductSales,
  getRepeatCustomerRate,
  getReturnRate,
  getReturns,
} from "../src/lib/metrics";
import { parseOrders } from "../src/lib/orders";

// Synthetic orders. A single order can span products, and returns can arrive later.
const rows = parseOrders(`order_id,line_item_id,order_date,customer_id,is_repeat_customer,product_id,product_title,product_category,variant,quantity,unit_price,discount_amount,line_total,sales_channel,fulfillment_status,returned,return_date,return_reason,refund_amount
o1,a,2025-10-01,c1,false,cap,Canvas Cap,Hats,Blue,2,10.00,1.00,19.00,Web,fulfilled,false,,,
o1,b,2025-10-01,c1,false,mug,Camp Mug,Cups,Yellow,1,5.00,0.00,5.00,Web,fulfilled,true,2025-11-03,Defective,3.50
o2,c,2025-10-31,c1,true,cap,Canvas Cap,Hats,Red,2,10.00,0.00,20.00,Shop,fulfilled,true,2025-10-31,Too large,20.00
o3,d,2025-10-15,c2,false,cap,Canvas Cap,Hats,Blue,3,10.00,0.00,30.00,Web,partially_fulfilled,false,,,
o4,e,2025-10-18,c3,true,mug,Camp Mug,Cups,Red,2,5.00,0.00,10.00,Shop,unfulfilled,false,,,
o5,f,2025-09-30,c4,false,mug,Camp Mug,Cups,Red,1,5.00,0.00,5.00,Web,fulfilled,true,2025-10-01,Defective,5.00
o6,g,2025-09-29,c5,false,cap,Canvas Cap,Hats,Blue,1,10.00,0.00,10.00,Web,fulfilled,true,2025-10-20,Too large,10.00`);
const october = { startDate: "2025-10-01", endDate: "2025-10-31" };

test("net sales use discounted line totals and deduct the actual refund", () => {
  // 19.00 + (5.00 - 3.50) + (20.00 - 20.00)
  assert.equal(getNetSales(rows, october).netSalesCents, 2050);
  const query = { ...october, productId: "mug", category: "Cups", salesChannel: "Web" };
  assert.equal(getNetSales(rows, query).netSalesCents, 150);
  assert.equal(getNetSales(rows, { ...query, category: "Hats" }).netSalesCents, 0);
});

test("product counts separate ordered, fully fulfilled and kept units across variants", () => {
  const sales = getProductSales(rows, october);
  assert.equal(sales.length, 2);
  assert.deepEqual(sales.find((item) => item.productId === "cap"), {
    productId: "cap",
    productTitle: "Canvas Cap",
    unitsOrdered: 7,
    unitsFulfilled: 4,
    netUnitsSold: 2,
  });
  assert.deepEqual(getProductSales(rows, { ...october, category: "Cups" }), [
    {
      productId: "mug",
      productTitle: "Camp Mug",
      unitsOrdered: 3,
      unitsFulfilled: 1,
      netUnitsSold: 0,
    },
  ]);
});

test("returns count events in the date range, including earlier purchases", () => {
  assert.deepEqual(getReturns(rows, october), {
    unitsReturned: 4,
    refundCents: 3500,
    groups: [],
  });
  const web = getReturns(rows, { ...october, salesChannel: "Web", groupBy: "product" });
  assert.equal(web.unitsReturned, 2);
  assert.equal(web.refundCents, 1500);
  assert.deepEqual(web.groups.slice().sort((a, b) => a.key.localeCompare(b.key)), [
    { key: "cap", label: "Canvas Cap", unitsReturned: 1, refundCents: 1000 },
    { key: "mug", label: "Camp Mug", unitsReturned: 1, refundCents: 500 },
  ]);
});

test("reason groups combine returns across different orders", () => {
  const { groups } = getReturns(rows, { ...october, groupBy: "reason" });
  assert.equal(groups.length, 2);
  const tooLarge = groups.find((group) => group.label === "Too large");
  assert.equal(tooLarge?.unitsReturned, 3);
  assert.equal(tooLarge?.refundCents, 3000);
});

test("return rate uses units sold in the period, including later returns", () => {
  assert.deepEqual(getReturnRate(rows, october), {
    unitsReturned: 3,
    unitsFulfilled: 5,
    ratePct: 60,
  });
  assert.equal(getReturnRate(rows, { ...october, productId: "mug" }).ratePct, 100);
  assert.equal(getReturnRate(rows, { ...october, productId: "cap" }).ratePct, 50);
});

test("a shopper with both new and repeat orders counts once as a repeat customer", () => {
  assert.deepEqual(getRepeatCustomerRate(rows, october), {
    repeatCustomers: 2,
    totalCustomers: 3,
    ratePct: 66.67,
  });
  assert.deepEqual(getRepeatCustomerRate(rows, { ...october, salesChannel: "Web" }), {
    repeatCustomers: 0,
    totalCustomers: 2,
    ratePct: 0,
  });
});

test("missing data gives zero counts and null rates", () => {
  const empty = { ...october, productId: "unknown" };
  assert.equal(getNetSales(rows, empty).netSalesCents, 0);
  assert.deepEqual(getProductSales(rows, empty), []);
  assert.deepEqual(getReturns(rows, empty), { unitsReturned: 0, refundCents: 0, groups: [] });
  assert.equal(getReturnRate(rows, empty).ratePct, null);
  assert.equal(getRepeatCustomerRate(rows, empty).ratePct, null);
  const pending = { ...october, productId: "mug", salesChannel: "Shop" };
  assert.equal(getReturnRate(rows, pending).ratePct, null);
});
