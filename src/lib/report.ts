import type { DateRange } from "./dates";
import {
  getNetSales, getProductSales, getRepeatCustomerRate, getReturnRate, getReturns,
  metricGroup, selectMetricLines, type GroupBy, type MetricQuery,
} from "./metrics";
import type { OrderLine } from "./orders";

export type MetricName =
  | "getNetSales" | "getProductSales" | "getReturns" | "getReturnRate" | "getRepeatCustomerRate";
export type ReportQuery = MetricQuery & {
  interval?: "day" | "week" | "month";
  groupBy?: GroupBy;
  rankBy?: "unitsOrdered" | "netUnitsSold" | "netSalesCents";
  limit?: number;
  ordersPerBuyer?: number;
};

export type ReportRow = {
  label: string;
  value: number | null;
  series?: string;
  startDate?: string;
  endDate?: string;
  productId?: string;
  unitsOrdered?: number;
  unitsFulfilled?: number;
  netUnitsSold?: number;
  netSalesCents?: number;
  unitsReturned?: number;
  refundCents?: number;
  repeatCustomers?: number;
  totalCustomers?: number;
  ratePct?: number | null;
};

export type Report = {
  metric: MetricName;
  query: ReportQuery;
  chart: "line" | "bar" | "number";
  unit: "cents" | "percent" | "units" | "buyers";
  rows: ReportRow[];
};

const labels: Record<MetricName, string> = {
  getNetSales: "Net sales",
  getProductSales: "Product sales",
  getReturns: "Returned units",
  getReturnRate: "Return rate",
  getRepeatCustomerRate: "Repeat customer rate",
};

export function buyerCountLabel(count: number) {
  return `Buyers with exactly ${count} ${count === 1 ? "order" : "orders"}`;
}

// Step across calendar boundaries in UTC so DST never moves a store date.
function periods({ startDate, endDate, interval }: ReportQuery): DateRange[] {
  const cursor = new Date(startDate);
  const last = new Date(endDate);
  const ranges: DateRange[] = [];
  while (cursor <= last) {
    const start = cursor.toISOString().slice(0, 10);
    if (interval === "week") {
      cursor.setUTCDate(cursor.getUTCDate() + (7 - cursor.getUTCDay()) % 7);
    } else if (interval === "month") {
      cursor.setUTCMonth(cursor.getUTCMonth() + 1, 0);
    }
    const end = cursor < last ? cursor.toISOString().slice(0, 10) : endDate;
    ranges.push({ startDate: start, endDate: end });
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return ranges;
}

function splitGroups(lines: OrderLine[], metric: MetricName, by?: GroupBy, ordersPerBuyer?: number) {
  if (!by) {
    const label = ordersPerBuyer === undefined ? labels[metric] : buyerCountLabel(ordersPerBuyer);
    return [{ key: metric, label, lines }];
  }
  const groups = new Map<string, { key: string; label: string; lines: OrderLine[] }>();
  for (const line of lines) {
    const { key, label } = metricGroup(line, by);
    const group = groups.get(key) ?? { key, label, lines: [] };
    group.lines.push(line);
    groups.set(key, group);
  }
  // Distinct SKUs can share a title. Keep the legend, bars and rankings unambiguous.
  if (by === "product") {
    const titles = new Set<string>();
    const duplicates = new Set<string>();
    for (const { label } of groups.values()) {
      if (titles.has(label)) duplicates.add(label);
      titles.add(label);
    }
    for (const group of groups.values()) {
      if (duplicates.has(group.label)) group.label += " (" + group.key + ")";
    }
  }
  return [...groups.values()];
}

/** Return only aggregate numbers. Recompute rates for each slice from its own counts. */
function measure(lines: OrderLine[], metric: MetricName, range: DateRange,
                 { rankBy = "unitsOrdered", ordersPerBuyer }: ReportQuery) {
  switch (metric) {
    case "getNetSales": {
      const sales = getNetSales(lines, range);
      return { ...sales, value: sales.netSalesCents };
    }
    case "getProductSales": {
      const totals = { ...getNetSales(lines, range), unitsOrdered: 0, unitsFulfilled: 0, netUnitsSold: 0 };
      for (const product of getProductSales(lines, range)) {
        totals.unitsOrdered += product.unitsOrdered;
        totals.unitsFulfilled += product.unitsFulfilled;
        totals.netUnitsSold += product.netUnitsSold;
      }
      return { ...totals, value: totals[rankBy] };
    }
    case "getReturns": {
      const { unitsReturned, refundCents } = getReturns(lines, range);
      return { unitsReturned, refundCents, value: unitsReturned };
    }
    case "getReturnRate": {
      const rate = getReturnRate(lines, range);
      return { ...rate, value: rate.ratePct };
    }
    case "getRepeatCustomerRate": {
      if (ordersPerBuyer !== undefined) {
        const { matchingCustomers, totalCustomers } = getRepeatCustomerRate(lines, { ...range, ordersPerBuyer });
        return { value: matchingCustomers, totalCustomers };
      }
      const rate = getRepeatCustomerRate(lines, range);
      return { ...rate, value: rate.ratePct };
    }
  }
}

/** Rank groups once for the whole range, then keep the same series in each period. */
export function buildReport(rows: readonly OrderLine[], metric: MetricName, query: ReportQuery): Report {
  const { interval, rankBy, limit, ordersPerBuyer } = query;
  const by = query.groupBy ?? (metric === "getProductSales" ? "product" : undefined);
  if (by === "reason" && metric !== "getReturns") {
    throw new RangeError("Only returns can be grouped by reason.");
  }
  if (ordersPerBuyer !== undefined && metric !== "getRepeatCustomerRate") {
    throw new RangeError("Order frequency applies only to buyers.");
  }
  if (limit !== undefined && (!Number.isSafeInteger(limit) || limit < 1)) {
    throw new RangeError("The result limit must be a positive integer.");
  }
  const dateField = metric === "getReturns" ? "returnDate" : "orderDate";
  const selected = selectMetricLines(rows, query, dateField);
  const range = { startDate: query.startDate, endDate: query.endDate };
  const ranked = splitGroups(selected, metric, by, ordersPerBuyer)
    .map((group) => ({ ...group, totals: measure(group.lines, metric, range, query) }))
    .sort((a, b) =>
      (b.totals.value ?? -Infinity) - (a.totals.value ?? -Infinity) || a.key.localeCompare(b.key, "en")
    )
    .slice(0, limit);

  const output: ReportRow[] = [];
  const windows = interval ? periods(query) : [range];
  for (const window of windows) {
    for (const group of ranked) {
      const summary = interval ? measure(group.lines, metric, window, query) : group.totals;
      const dateLabel = interval === "month" ? window.startDate.slice(0, 7) : window.startDate;
      output.push({
        label: interval ? dateLabel : group.label,
        ...summary,
        ...(by === "product" && { productId: group.key }),
        ...(interval && window),
        ...(interval && by && { series: group.label }),
      });
    }
  }
  const cents = metric === "getNetSales" || (metric === "getProductSales" && rankBy === "netSalesCents");
  const rate = metric === "getReturnRate" || metric === "getRepeatCustomerRate";
  return {
    metric,
    query,
    chart: interval ? "line" : by ? "bar" : "number",
    unit: ordersPerBuyer !== undefined ? "buyers" : cents ? "cents" : rate ? "percent" : "units",
    rows: output,
  };
}
