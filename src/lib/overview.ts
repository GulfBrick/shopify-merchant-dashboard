import { addDays, DEMO_REFERENCE_DATE, resolveDateRange, type DateRange } from "./dates";
import { completedDays } from "./question-dates";
import { getProductSales } from "./metrics";
import type { OrderLine } from "./orders";
import { buildReport, type MetricName, type Report } from "./report";

export type OverviewPeriod = {
  label: string;
  range: DateRange;
  metrics: { total: Report; trend: Report }[];
  products: Report;
  reasons: Report;
  channels?: { online: OverviewPeriod; store: OverviewPeriod };
};

// Product rankings omit empty groups. Use the same calendar windows as net sales
// so the ungrouped units trend has exactly one value even on days with no orders.
function orderedUnits(rows: OrderLine[], sales: Report): Report {
  return {
    ...sales, metric: "getProductSales", unit: "units",
    rows: sales.rows.map(({ label, startDate, endDate }) => {
      const dates = startDate && endDate ? { startDate, endDate } : undefined;
      const unitsOrdered = getProductSales(rows, dates ?? sales.query)
        .reduce((sum, product) => sum + product.unitsOrdered, 0);
      return { ...dates, label: dates ? label : "Units ordered", value: unitsOrdered, unitsOrdered };
    }),
  };
}

/** Run on the server. Only aggregate reports cross the client boundary. */
export function buildOverview(rows: OrderLine[], apparel = false): OverviewPeriod[] {
  const lastSunday = resolveDateRange("last_week").endDate;
  const periods = [
    ["Last 8 weeks", { startDate: addDays(lastSunday, 1 - 8 * 7), endDate: lastSunday }, "week"],
    ["This month", resolveDateRange("this_month"), "day"],
    ["Last 7 days", apparel ? completedDays(7) : resolveDateRange("last_7_days"), "day"],
    ["Last month", resolveDateRange("last_month"), "day"],
    ["All dates", { startDate: "2025-05-01", endDate: DEMO_REFERENCE_DATE }, "month"],
  ] as const;

  // Filter before ranking, counting distinct buyers or selecting return dates.
  const online = rows.filter(row => row.salesChannel === "Online Store");
  const store = rows.filter(row => row.salesChannel === "Point of Sale");

  function summarize(lines: OrderLine[], [label, range, interval]: typeof periods[number]): OverviewPeriod {
    const pair = (metric: MetricName) => ({
      total: buildReport(lines, metric, range),
      trend: buildReport(lines, metric, { ...range, interval }),
    });
    const sales = pair("getNetSales");
    return {
      label,
      range,
      metrics: [
        sales,
        { total: orderedUnits(lines, sales.total), trend: orderedUnits(lines, sales.trend) },
        pair("getReturns"),
        pair("getReturnRate"),
        pair("getRepeatCustomerRate"),
      ],
      products: buildReport(lines, "getProductSales", { ...range, rankBy: "netSalesCents", limit: 5 }),
      reasons: buildReport(lines, "getReturns", { ...range, groupBy: "reason" }),
    };
  }

  return periods.map(period => ({
    ...summarize(rows, period),
    channels: { online: summarize(online, period), store: summarize(store, period) },
  }));
}
