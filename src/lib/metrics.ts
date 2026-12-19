import { assertDateRange, type DateRange } from "./dates";
import type { OrderLine } from "./orders";

export type MetricQuery = DateRange & {
  productId?: string;
  category?: string;
  categories?: string[];
  salesChannel?: string;
};

type Lines = readonly OrderLine[];

// A return can happen months after the purchase. Only getReturns uses event dates.
export function selectMetricLines(rows: Lines, query: MetricQuery, dateField: "orderDate" | "returnDate") {
  assertDateRange(query);
  return rows.filter((line) => {
    const date = line[dateField];
    return date !== null && date >= query.startDate && date <= query.endDate
      && (query.productId === undefined || line.productId === query.productId)
      && (query.category === undefined || line.productCategory === query.category)
      && (query.categories === undefined || query.categories.includes(line.productCategory))
      && (query.salesChannel === undefined || line.salesChannel === query.salesChannel);
  });
}

function percentage(part: number, whole: number): number | null {
  return whole === 0 ? null : Math.round(part * 10_000 / whole) / 100;
}

/** Sales attributed to orders placed in the window, after all known refunds. */
export function getNetSales(rows: Lines, query: MetricQuery) {
  let netSalesCents = 0;
  for (const line of selectMetricLines(rows, query, "orderDate")) {
    if (line.fulfillmentStatus === "fulfilled") {
      // lineTotalCents already includes the discount. A refund can be partial.
      netSalesCents += line.lineTotalCents - line.refundCents;
    }
  }
  return { netSalesCents };
}

export type ProductSales = {
  productId: string;
  productTitle: string;
  unitsOrdered: number;
  unitsFulfilled: number;
  netUnitsSold: number;
};

export function getProductSales(rows: Lines, query: MetricQuery): ProductSales[] {
  const products = new Map<string, ProductSales>();
  for (const line of selectMetricLines(rows, query, "orderDate")) {
    const { productId, productTitle, quantity } = line;
    const product = products.get(productId) ?? {
      productId, productTitle, unitsOrdered: 0, unitsFulfilled: 0, netUnitsSold: 0,
    };
    product.unitsOrdered += quantity;
    if (line.fulfillmentStatus === "fulfilled") {
      product.unitsFulfilled += quantity;
      if (!line.returned) product.netUnitsSold += quantity;
    }
    products.set(productId, product);
  }
  return [...products.values()].sort((a, b) =>
    b.unitsOrdered - a.unitsOrdered || a.productId.localeCompare(b.productId)
  );
}

export type GroupBy = "product" | "category" | "reason" | "channel";
export type ReturnsQuery = MetricQuery & { groupBy?: GroupBy };

export function metricGroup(line: OrderLine, by: GroupBy) {
  if (by === "product") return { key: line.productId, label: line.productTitle };
  if (by === "channel") return { key: line.salesChannel, label: line.salesChannel };
  const label = by === "category" ? line.productCategory : line.returnReason ?? "Unspecified";
  return { key: label, label };
}

export type ReturnGroup = {
  key: string;
  label: string;
  unitsReturned: number;
  refundCents: number;
};

/** Events received during the window, including items bought before it began. */
export function getReturns(rows: Lines, query: ReturnsQuery) {
  let unitsReturned = 0;
  let refundCents = 0;
  const groups = new Map<string, ReturnGroup>();
  for (const line of selectMetricLines(rows, query, "returnDate")) {
    if (!line.returned) continue;
    unitsReturned += line.quantity;
    refundCents += line.refundCents;
    if (!query.groupBy) continue;

    const { key, label } = metricGroup(line, query.groupBy);
    const group = groups.get(key) ?? { key, label, unitsReturned: 0, refundCents: 0 };
    group.unitsReturned += line.quantity;
    group.refundCents += line.refundCents;
    groups.set(key, group);
  }
  return {
    unitsReturned,
    refundCents,
    groups: [...groups.values()].sort((a, b) =>
      b.unitsReturned - a.unitsReturned || a.key.localeCompare(b.key)
    ),
  };
}

/** Both counts refer to the same fulfilled orders, even if a return arrived later. */
export function getReturnRate(rows: Lines, query: MetricQuery) {
  let unitsFulfilled = 0;
  let unitsReturned = 0;
  for (const line of selectMetricLines(rows, query, "orderDate")) {
    if (line.fulfillmentStatus !== "fulfilled") continue;
    unitsFulfilled += line.quantity;
    if (line.returned) unitsReturned += line.quantity;
  }
  return { unitsReturned, unitsFulfilled, ratePct: percentage(unitsReturned, unitsFulfilled) };
}

export function getRepeatCustomerRate(rows: Lines, query: MetricQuery & { ordersPerBuyer: number }):
  { matchingCustomers: number; totalCustomers: number };
export function getRepeatCustomerRate(rows: Lines, query: MetricQuery):
  { repeatCustomers: number; totalCustomers: number; ratePct: number | null };
export function getRepeatCustomerRate(rows: Lines, query: MetricQuery & { ordersPerBuyer?: number }) {
  const lines = selectMetricLines(rows, query, "orderDate");
  // A repeat flag can refer to an earlier period. Count distinct checkouts for an exact frequency.
  if (query.ordersPerBuyer !== undefined) {
    if (!Number.isSafeInteger(query.ordersPerBuyer) || query.ordersPerBuyer < 1) {
      throw new RangeError("Orders per buyer must be a positive integer.");
    }
    const orders = new Map<string, Set<string>>();
    for (const line of lines) {
      const ids = orders.get(line.customerId) ?? new Set<string>();
      ids.add(line.orderId);
      orders.set(line.customerId, ids);
    }
    let matchingCustomers = 0;
    for (const ids of orders.values()) {
      if (ids.size === query.ordersPerBuyer) matchingCustomers++;
    }
    return { matchingCustomers, totalCustomers: orders.size };
  }
  const all = new Set<string>();
  const repeat = new Set<string>();
  for (const line of lines) {
    all.add(line.customerId);
    if (line.isRepeatCustomer) repeat.add(line.customerId);
  }
  return {
    repeatCustomers: repeat.size,
    totalCustomers: all.size,
    ratePct: percentage(repeat.size, all.size),
  };
}
