import assert from "node:assert/strict";
import type { UIMessageChunk } from "ai";
import type { MetricName, ReportQuery } from "../src/lib/report";

// Send five questions over HTTP to a running Next.js server using the fictional sample.
// The assertions are independent of the implementation and never load the server key.
const october = { startDate: "2025-10-01", endDate: "2025-10-27" };
const cases: [string, MetricName, ReportQuery, number[]][] = [
  ["sales by week last 8 weeks", "getNetSales",
    { startDate: "2025-09-01", endDate: "2025-10-26", interval: "week" }, [0, 0, 0, 0, 3900, 0, 0, 4800]],
  ["top 10 products by revenue Oct 1 to Oct 15", "getProductSales",
    { ...october, endDate: "2025-10-15", rankBy: "netSalesCents", limit: 10 }, [3600, 300]],
  ["returns by category this month", "getReturns", { ...october, groupBy: "category" }, [2]],
  ["return rate this month", "getReturnRate", october, [25]],
  ["repeat customer share by month since September", "getRepeatCustomerRate",
    { ...october, startDate: "2025-09-01", interval: "month" }, [0, 66.67]],
];

async function run() {
  const port = Number(process.argv[2] ?? 3000);
  assert.ok(Number.isInteger(port) && port > 0 && port < 65536);
  let passed = 0;
  for (const [question, metric, query, values] of cases) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/api/chat`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question }), signal: AbortSignal.timeout(55_000),
      });
      assert.equal(response.status, 200, `HTTP ${response.status}`);
      assert.match(response.headers.get("content-type") ?? "", /^text\/event-stream/);
      const body = await response.text();
      assert.ok(body.includes("data: [DONE]"), "incomplete stream");
      const events = body.split(/\r?\n/).filter(line => line.startsWith("data: {"))
        .map(line => JSON.parse(line.slice(6)) as UIMessageChunk);
      const calls = events.filter(event => event.type === "tool-input-available");
      const results = events.filter(event => event.type === "tool-output-available");
      const explanation = events.find(event => event.type === "text-delta")?.delta;
      assert.equal(calls.length, 1, explanation || "expected a single call");
      assert.equal(results.length, 1);
      assert.equal(calls[0].toolName, metric);
      assert.equal(calls[0].toolCallId, results[0].toolCallId);
      const actual = calls[0].input as Record<string, unknown>;
      for (const [key, expected] of Object.entries(query)) assert.equal(actual[key], expected, key);
      const output = results[0].output as { source: string; rows: { value: number }[] };
      assert.equal(output.source, "sample", "Start the server with ORDERS_SOURCE=sample");
      assert.deepEqual(output.rows.map(row => row.value), values);
      passed++;
      console.log("PASS", metric, query.startDate, query.endDate);
    } catch (error) {
      console.error("FAIL", metric, error instanceof Error ? error.message : "unexpected response");
    }
  }
  console.log(`${passed}/${cases.length} live checks passed`);
  if (passed !== cases.length) process.exitCode = 1;
}

void run();
