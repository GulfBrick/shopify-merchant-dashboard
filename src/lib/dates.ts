/** The most recent order date in the historical data. */
export const DEMO_REFERENCE_DATE = "2025-10-27";

/** Both endpoints are inclusive store-local dates in YYYY-MM-DD format. */
export type DateRange = { startDate: string; endDate: string };

export type DatePeriod =
  | "today"
  | "yesterday"
  | "this_week"
  | "last_week"
  | "last_7_days"
  | "this_month"
  | "last_month"
  | "this_year"
  | DateRange;

export type DateOptions = {
  referenceDate?: string;
  now?: Date;
  timeZone?: string;
};

export function isIsoDate(value: string): boolean {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value);
  // Some impossible dates such as February 30 roll over into the following month.
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function assertDateRange(range: DateRange): void {
  if (!range || !isIsoDate(range.startDate) || !isIsoDate(range.endDate)) {
    throw new RangeError("Both dates must be valid YYYY-MM-DD calendar dates.");
  }
  if (range.startDate > range.endDate) {
    throw new RangeError("startDate cannot be after endDate.");
  }
}

function storeDate(now: Date, timeZone = "UTC"): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const field = (name: string) => parts.find((p) => p.type === name)?.value;
  return [field("year"), field("month"), field("day")].join("-");
}

// Once the store's calendar date is known, UTC arithmetic avoids daylight-saving shifts.
export function addDays(day: string, offset: number): string {
  const date = new Date(day);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

/** Defaults to the historical demo. For live queries pass { now: new Date(), timeZone }. */
export function resolveDateRange(period: DatePeriod, options: DateOptions = {}): DateRange {
  if (typeof period === "object") {
    assertDateRange(period);
    return { startDate: period.startDate, endDate: period.endDate };
  }

  const today = options.referenceDate ??
    (options.now ? storeDate(options.now, options.timeZone) : DEMO_REFERENCE_DATE);
  if (!isIsoDate(today)) throw new RangeError("Invalid referenceDate. Use YYYY-MM-DD.");

  const daysSinceMonday = (new Date(today).getUTCDay() + 6) % 7;
  const monthStart = today.slice(0, 7) + "-01";
  switch (period) {
    case "today":
      return { startDate: today, endDate: today };
    case "yesterday": {
      const yesterday = addDays(today, -1);
      return { startDate: yesterday, endDate: yesterday };
    }
    case "this_week":
      return { startDate: addDays(today, -daysSinceMonday), endDate: today };
    case "last_week":
      return {
        startDate: addDays(today, -daysSinceMonday - 7),
        endDate: addDays(today, -daysSinceMonday - 1),
      };
    case "last_7_days":
      return { startDate: addDays(today, -6), endDate: today };
    case "this_month":
      return { startDate: monthStart, endDate: today };
    case "last_month": {
      const endDate = addDays(monthStart, -1);
      return { startDate: endDate.slice(0, 7) + "-01", endDate };
    }
    case "this_year":
      return { startDate: today.slice(0, 4) + "-01-01", endDate: today };
    default:
      throw new RangeError("Unknown date period.");
  }
}
