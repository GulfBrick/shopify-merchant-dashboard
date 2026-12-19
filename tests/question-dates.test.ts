import assert from "node:assert/strict";
import { test } from "node:test";
import { questionDates } from "../src/lib/question-dates";

const cases: [string, string, string][] = [
  ["What sold today?", "2025-10-27", "2025-10-27"],
  ["What came back yesterday?", "2025-10-26", "2025-10-26"],
  ["Sales this week", "2025-10-27", "2025-10-27"],
  ["Jackets returned last wk", "2025-10-20", "2025-10-26"],
  ["Sales and returns last week?", "2025-10-20", "2025-10-26"],
  ["Returns by category this month", "2025-10-01", "2025-10-27"],
  ["Revenue last month", "2025-09-01", "2025-09-30"],
  ["Sales by week last 8 weeks", "2025-09-01", "2025-10-26"],
  ["What came back over the last couple weeks?", "2025-10-13", "2025-10-26"],
  ["Last couple of weeks", "2025-10-13", "2025-10-26"],
  ["Daily sales last 14 days", "2025-10-14", "2025-10-27"],
  ["Top 10 products in the last 30 days", "2025-09-28", "2025-10-27"],
  ["Last 7 days", "2025-10-21", "2025-10-27"],
  ["Sales since July 1? We're ordering for the holidays this week.", "2025-07-01", "2025-10-27"],
  ["Weekly revenue since august", "2025-08-01", "2025-10-27"],
  ["Which products came back from Sept 1 through last Sunday?", "2025-09-01", "2025-10-26"],
  ["Top 10 products by revenue Oct 1 to Oct 15", "2025-10-01", "2025-10-15"],
  ["Sales May through October so I can compare against our forecast", "2025-05-01", "2025-10-27"],
  ["Sales over May–October 2025", "2025-05-01", "2025-10-27"],
  ["How many sold in September?", "2025-09-01", "2025-09-30"],
  ["October 2025 revenue", "2025-10-01", "2025-10-27"],
  ["Sales Oct. 1st, 2025", "2025-10-01", "2025-10-01"],
  ["Sales 2025-09-04", "2025-09-04", "2025-09-04"],
  ["Since 2025-10-01", "2025-10-01", "2025-10-27"],
  ["From 2025-05-01 to 2025-10-27", "2025-05-01", "2025-10-27"],
  ["Between 2025-08-31 and 2025-09-01", "2025-08-31", "2025-09-01"],
];

for (const [question, startDate, endDate] of cases) {
  test(question, () => {
    assert.deepEqual(questionDates(question), { startDate, endDate });
  });
}

test("unclear, invalid, unavailable and comparison periods request a single usable period", () => {
  for (const question of [
    "Top 10 products",
    "May I see my best sellers?",
    "I may order more in a couple of hours",
    "repeat customer share by month",
    "sales this season",
    "since summer",
    "sales recently",
    "sales lately",
    "since we launched our winter shoes in Sept",
    "Black Friday last year",
    "Oct 1 last year",
    "last 0 days",
    "last 200 days",
    "last 8 months",
    "April through May",
    "May 2024",
    "December 2025",
    "November 1",
    "October 28",
    "Oct 15 to Oct 31",
    "Oct 1 to Sept 1",
    "2025-05-01 through 2025-11-01",
    "2025-09-31",
    "Oct 2024 through Oct 2025",
    "September 31 to October 3",
    "between Oct 1 and",
    "since yesterday vs today",
    "this month vs last month",
    "September and October",
    "last week versus next week",
    "August compared with September and October",
  ]) {
    assert.ok("clarification" in questionDates(question), question);
  }
});
