import assert from "node:assert/strict";
import { test } from "node:test";
import {
  assertDateRange,
  isIsoDate,
  resolveDateRange,
  type DatePeriod,
} from "../src/lib/dates";

const demoCases: [DatePeriod, string, string][] = [
  ["today", "2025-10-27", "2025-10-27"],
  ["yesterday", "2025-10-26", "2025-10-26"],
  ["this_week", "2025-10-27", "2025-10-27"],
  ["last_week", "2025-10-20", "2025-10-26"],
  ["last_7_days", "2025-10-21", "2025-10-27"],
  ["this_month", "2025-10-01", "2025-10-27"],
  ["last_month", "2025-09-01", "2025-09-30"],
  ["this_year", "2025-01-01", "2025-10-27"],
];

for (const [period, startDate, endDate] of demoCases) {
  test(`demo period ${period} includes both endpoints`, () => {
    assert.deepEqual(resolveDateRange(period), { startDate, endDate });
  });
}

test("Sunday is the last day of a Monday-based week", () => {
  const options = { referenceDate: "2025-01-05" };
  assert.deepEqual(resolveDateRange("this_week", options), {
    startDate: "2024-12-30", endDate: "2025-01-05",
  });
  assert.deepEqual(resolveDateRange("last_week", options), {
    startDate: "2024-12-23", endDate: "2024-12-29",
  });
});

test("the previous calendar month handles year changes and leap days", () => {
  assert.deepEqual(resolveDateRange("last_month", { referenceDate: "2025-01-31" }), {
    startDate: "2024-12-01", endDate: "2024-12-31",
  });
  assert.deepEqual(resolveDateRange("last_month", { referenceDate: "2024-03-31" }), {
    startDate: "2024-02-01", endDate: "2024-02-29",
  });
});

test("a live instant uses the store time zone across daylight-saving changes", () => {
  const now = new Date("2025-03-10T03:30:00Z");
  assert.deepEqual(resolveDateRange("this_week", { now, timeZone: "America/New_York" }), {
    startDate: "2025-03-03", endDate: "2025-03-09",
  });
  assert.deepEqual(resolveDateRange("this_week", { now, timeZone: "UTC" }), {
    startDate: "2025-03-10", endDate: "2025-03-10",
  });
});

test("custom ranges may include just one date", () => {
  const range = { startDate: "2024-02-29", endDate: "2024-02-29" };
  assert.deepEqual(resolveDateRange(range), range);
});

test("invalid dates and reversed ranges fail explicitly", () => {
  for (const invalid of ["", "2025-2-01", "2025-02-29", "2025-13-01", "2025-05-01T00:00Z"]) {
    assert.equal(isIsoDate(invalid), false);
    assert.throws(() => resolveDateRange("today", { referenceDate: invalid }), RangeError);
    assert.throws(() => assertDateRange({ startDate: invalid, endDate: "2025-12-31" }), RangeError);
  }
  assert.throws(() => resolveDateRange({ startDate: "2025-02-02", endDate: "2025-02-01" }), RangeError);
});
