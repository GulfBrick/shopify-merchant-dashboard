import type { DateRange } from "./dates";
import { buyerCountLabel, type Report } from "./report";

/** A one-item comparison is still a comparison. Only a missing row set is empty. */
export function displayKind({ rows, metric, query, chart }: Report): Report["chart"] | "empty" | "table" {
  if (rows.length === 0) return "empty";
  if (query.interval) return "line";
  if (metric === "getProductSales" && query.limit !== undefined) return "table";
  return chart;
}

/** Every bar starts at the same zero, including when refunds exceed sales. */
export function barScale({ rows, unit }: Report) {
  const min = rows.reduce((min, r) => Math.min(min, r.value ?? 0), 0);
  const max = unit === "percent" ? 100 : rows.reduce((max, r) => Math.max(max, r.value ?? 0), 0);
  const scale = 100 / (max - min || 1);
  const zero = Math.abs(min) * scale;
  return {
    zero,
    position(value: number | null) {
      const width = Math.abs(value ?? 0) * scale;
      return { left: (value ?? 0) < 0 ? zero - width : zero, width };
    },
  };
}

const decimal = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });

export function formatValue(value: number | null, unit: Report["unit"], currency = "USD"): string {
  if (value === null) return "N/A";
  if (unit === "cents") {
    return (value / 100).toLocaleString("en-US", {
      style: "currency", currency, minimumFractionDigits: 2, maximumFractionDigits: 2,
    });
  }
  // The API returns rates as percentages already, e.g. 25 means 25%.
  return decimal.format(value) + (unit === "percent" ? "%" : "");
}

const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Validated store dates are calendar days. Preserve them in every browser time zone. */
export function formatRange({ startDate, endDate }: DateRange): string {
  const [year, month, day] = startDate.split("-");
  const [endYear, endMonth, endDay] = endDate.split("-");
  const start = months[Number(month) - 1] + " " + Number(day);
  const end = months[Number(endMonth) - 1] + " " + Number(endDay);
  if (startDate === endDate) return start + ", " + year;
  if (year !== endYear) return start + ", " + year + " – " + end + ", " + endYear;
  return start + " – " + (month === endMonth ? Number(endDay) : end) + ", " + year;
}

const frequencies = { day: "daily", week: "weekly", month: "monthly" };
const rankings = { netSalesCents: "revenue", unitsOrdered: "units ordered", netUnitsSold: "units kept" };

export function groupLabel(group: Report["query"]["groupBy"]) {
  return group === "channel" ? "Sales channel" : group ?? "Product";
}

export function reportTitle({ metric, query }: Report): string {
  const { interval, limit, rankBy = "unitsOrdered" } = query;
  const group = query.groupBy ?? (metric === "getProductSales" ? "product" : undefined);
  const names = {
    getNetSales: "net sales",
    getProductSales: rankings[rankBy],
    getReturns: "returns",
    getReturnRate: "return rate",
    getRepeatCustomerRate: query.ordersPerBuyer === undefined
      ? "repeat customer rate" : buyerCountLabel(query.ordersPerBuyer).toLowerCase(),
  };
  const measure = names[metric];
  let title = interval ? frequencies[interval] + " " + measure : measure;
  if (group && limit) {
    const name = groupLabel(group).toLowerCase();
    const plural = group === "category" ? "categories" : name + "s";
    const top = limit === 1 ? "top " + name : "top " + limit + " " + plural;
    title = interval ? title + " for " + top : top + " by " + measure;
  } else if (group) {
    title += " by " + groupLabel(group).toLowerCase();
  }
  return title[0].toUpperCase() + title.slice(1);
}

// An order can be unfulfilled. Only fulfilled units can be counted as kept or returned.
export function productOutcomes(products: Report) {
  const rows = products.rows.map(row => {
    const ordered = row.unitsOrdered ?? 0;
    const fulfilled = row.unitsFulfilled ?? 0;
    const kept = row.netUnitsSold ?? 0;
    return {
      label: row.label, ordered, kept, returned: fulfilled - kept,
      other: ordered - fulfilled, sales: row.netSalesCents ?? null,
    };
  });
  // Compare like quantities. An unfilled order must never look like a return.
  const comparable = rows.filter(r => !r.other && r.ordered > 0);
  let pair: { more: typeof rows[number]; less: typeof rows[number] } | undefined;
  for (const more of comparable) {
    for (const less of comparable) {
      const best = pair ? pair.more.kept - pair.less.kept : 0;
      if (more.ordered === less.ordered && more.kept - less.kept > best) pair = { more, less };
    }
  }
  return { rows, pair, scale: Math.max(1, ...rows.map(row => row.ordered)) };
}
