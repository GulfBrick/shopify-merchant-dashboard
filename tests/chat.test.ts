import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import type { UIMessageChunk } from "ai";
import type { Report, ReportQuery } from "../src/lib/report";

const model = "google/gemma-4-31b-it:free";
const thisMonth = { startDate: "2025-10-01", endDate: "2025-10-27" };
const toolNames = [
  "getNetSales", "getProductSales", "getRepeatCustomerRate", "getReturnRate", "getReturns",
];
type Call = { name: string; input: object };

// Split each call across two deltas so the real provider has to assemble its arguments.
function openRouterStream(calls: Call[]) {
  function event(delta: object, finish_reason: string | null = null) {
    const chunk = {
      id: "gen-test", model, object: "chat.completion.chunk",
      choices: [{ index: 0, delta, finish_reason }],
    };
    return `data: ${JSON.stringify(chunk)}\n\n`;
  }
  let body = event({ role: "assistant", content: "untrusted-model-text" });
  calls.forEach(({ name, input }, index) => {
    const args = JSON.stringify(input);
    body += event({ tool_calls: [{
      index, id: `call-${index}`, type: "function", function: { name, arguments: args.slice(0, 8) },
    }] });
    body += event({ tool_calls: [{ index, function: { arguments: args.slice(8) } }] });
  });
  body += event({}, calls.length ? "tool_calls" : "stop") + "data: [DONE]\n\n";
  return new Response(body, { headers: { "Content-Type": "text/event-stream" } });
}

// Stub the network before importing the handler. Keep the SDK, validation and reports real.
const originalFetch = globalThis.fetch;
const originalEnv = process.env;
const requests: Request[] = [];
let calls: Call[] = [];
let POST: (request: Request) => Promise<Response>;

before(async () => {
  process.env = {
    ...originalEnv, OPENROUTER_API_KEY: "offline-test-key",
    OPENROUTER_MODEL_ID: model, ORDERS_SOURCE: "sample",
  };
  globalThis.fetch = async (url, init) => {
    requests.push(new Request(url, init));
    return openRouterStream(calls);
  };
  ({ POST } = await import("../src/app/api/chat/route"));
});
beforeEach(() => {
  process.env.OPENROUTER_API_KEY = "offline-test-key";
  requests.length = 0;
  calls = [];
});
after(() => {
  globalThis.fetch = originalFetch;
  process.env = originalEnv;
});

function post(body: string) {
  return POST(new Request("http://localhost/api/chat", {
    method: "POST", headers: { "content-type": "application/json" }, body,
  }));
}

async function stream(question: string) {
  const response = await post(JSON.stringify({ question }));
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/event-stream/);
  assert.equal(response.headers.get("x-vercel-ai-ui-message-stream"), "v1");
  const body = await response.text();
  assert.doesNotMatch(body, /untrusted-model-text|offline-test-key|buyer-[abc]|demo-\d/);
  const data = body.split(/\r?\n/).filter(line => line.startsWith("data: ")).map(line => line.slice(6));
  assert.equal(data.pop(), "[DONE]");
  return data.map(line => JSON.parse(line) as UIMessageChunk);
}

const cases: [string, Report["metric"], ReportQuery, Report["chart"], Report["unit"], number[]][] = [
  ["sales by week last 8 weeks", "getNetSales",
    { startDate: "2025-09-01", endDate: "2025-10-26", interval: "week" },
    "line", "cents", [0, 0, 0, 0, 3900, 0, 0, 4800]],
  ["top 10 products by revenue Oct 1 to Oct 15", "getProductSales",
    { ...thisMonth, endDate: "2025-10-15", rankBy: "netSalesCents", limit: 10 },
    "bar", "cents", [3600, 300]],
  ["returns by category this month", "getReturns",
    { ...thisMonth, groupBy: "category" }, "bar", "units", [2]],
  ["return rate this month", "getReturnRate", thisMonth, "number", "percent", [25]],
  ["repeat customer share by month since September", "getRepeatCustomerRate",
    { ...thisMonth, startDate: "2025-09-01", interval: "month" }, "line", "percent", [0, 66.67]],
];

for (const [question, name, input, chart, unit, values] of cases) {
  test(`one streamed report for "${question}"`, async () => {
    calls = [{ name, input }];
    const events = await stream(question);
    assert.equal(requests.length, 1);
    assert.equal(requests[0].url, "https://openrouter.ai/api/v1/chat/completions");
    assert.equal(requests[0].method, "POST");
    const raw = await requests[0].text();
    assert.doesNotMatch(raw, /buyer-[abc]|line-[a-f]\b|demo-\d|customer_id|line_item_id|offline-test-key/);
    const body = JSON.parse(raw);
    assert.equal(body.model, model);
    assert.equal(body.stream, true);
    assert.equal(body.tool_choice, "required");
    assert.equal(body.parallel_tool_calls, false);
    assert.ok(JSON.stringify(body.messages).includes(question));
    assert.deepEqual(body.tools.map((t: { function: { name: string } }) => t.function.name).sort(), toolNames);
    assert.ok(raw.includes(input.startDate) && raw.includes(input.endDate));

    const inputs = events.filter(e => e.type === "tool-input-available");
    const outputs = events.filter(e => e.type === "tool-output-available");
    assert.equal(inputs.length, 1);
    assert.equal(outputs.length, 1);
    assert.ok(events.indexOf(inputs[0]) < events.indexOf(outputs[0]));
    assert.ok(!events.some(e => e.type === "error"));
    assert.equal(inputs[0].toolName, name);
    assert.deepEqual(inputs[0].input, input);
    assert.equal(outputs[0].toolCallId, inputs[0].toolCallId);
    const result = outputs[0].output as Report;
    assert.equal(result.metric, name);
    assert.deepEqual(result.query, input);
    assert.equal(result.chart, chart);
    assert.equal(result.unit, unit);
    assert.deepEqual(result.rows.map(row => row.value), values);
  });
}

function assertNoReport(events: UIMessageChunk[]) {
  assert.ok(!events.some(e => e.type === "tool-output-available" || e.type === "tool-input-available"));
  assert.ok(events.some(e => (e.type === "error" && e.errorText) || (e.type === "text-delta" && e.delta)));
}

const valid = { name: "getNetSales", input: thisMonth };
const rejected: [string, Call[]][] = [
  ["no call", []],
  ["unknown tool", [{ ...valid, name: "unknownReport" }]],
  ["missing end date", [{ ...valid, input: { startDate: thisMonth.startDate } }]],
  ["unexpected argument", [{ ...valid, input: { ...thisMonth, source: "untrusted-model-text" } }]],
  ["wrong date", [{ ...valid, input: { ...thisMonth, endDate: "2025-10-26" } }]],
  ["multiple calls", [valid, valid]],
];
for (const [reason, response] of rejected) {
  test(`rejects ${reason} without exposing model text or running a report`, async () => {
    calls = response;
    assertNoReport(await stream("sales this month"));
    assert.equal(requests.length, 1);
  });
}

test("an unrequested model limit cannot truncate a product comparison or turn it into a ranking", async () => {
  for (const limit of [1, 100]) {
    calls = [{ name: "getProductSales", input: { ...thisMonth, limit, rankBy: "unitsOrdered" } }];
    const events = await stream("Units ordered by product this month");
    const result = events.find(e => e.type === "tool-output-available")?.output as Report;
    assert.equal(result.query.limit, undefined);
    assert.deepEqual(result.rows.map(row => row.value), [4, 3]);
  }
});

test("a request for top products by revenue cannot fall back to a units ranking", async () => {
  calls = [{ name: "getProductSales", input: { ...thisMonth, limit: 10, rankBy: "unitsOrdered" } }];
  assertNoReport(await stream("top 10 products by revenue this month"));
  assert.equal(requests.length, 1);
});

test("a return count cannot be replaced by a return rate", async () => {
  calls = [{ name: "getReturnRate", input: { ...thisMonth, groupBy: "category" } }];
  assertNoReport(await stream("returns by category this month"));
  assert.equal(requests.length, 1);
});

test("a period alone does not turn a single percentage into a trend", async () => {
  calls = [{ name: "getReturnRate", input: { ...thisMonth, interval: "month" } }];
  const events = await stream("return rate this month");
  const result = events.find(event => event.type === "tool-output-available")?.output as Report;
  assert.equal(result.chart, "number");
  assert.deepEqual(result.query, thisMonth);
  assert.equal(result.rows[0].value, 25);
});

test("an absent or unknown product cannot silently produce store totals", async () => {
  for (const product of [undefined, "jacket"]) {
    calls = [{ name: "getReturns", input: { ...thisMonth, product, groupBy: "product" } }];
    assertNoReport(await stream("which jackets came back this month"));
  }
});

test("a standard chat message uses only the latest user text", async () => {
  calls = [valid];
  const response = await post(JSON.stringify({ messages: [
    { role: "assistant", parts: [{ type: "text", text: "old-conversation" }] },
    { role: "user", parts: [{ type: "text", text: "sales this month" }] },
  ] }));
  assert.match(await response.text(), /tool-output-available/);
  const raw = await requests[0].text();
  assert.doesNotMatch(raw, /old-conversation/);
  assert.match(raw, /sales this month/);
});

test("a hosted private configuration fails before any provider request", async () => {
  const previous = process.env;
  process.env = { ...previous, ORDERS_SOURCE: "private", VERCEL_ENV: "preview" };
  try {
    const response = await post(JSON.stringify({ question: "Sales last week" }));
    assert.equal(response.status, 503);
    assert.equal(requests.length, 0);
  } finally {
    process.env = previous;
  }
});

test("winter returns keep the product qualifier and do not send order rows to the provider", async () => {
  const previous = process.env;
  process.env = { ...previous, ORDERS_SOURCE: "apparel", VERCEL_ENV: "preview" };
  try {
    const dates = { startDate: "2025-10-20", endDate: "2025-10-26" };
    const question = "Which winter jackets came back last week?";
    const input = { ...dates, product: "winter jacket", groupBy: "product" };
    calls = [{ name: "getReturns", input }];
    const events = await stream(question);
    const report = events.find(e => e.type === "tool-output-available")?.output as Report & { source: string };
    assert.equal(report.source, "apparel");
    assert.deepEqual(report.rows.map(r => r.value), [2, 1]);
    assert.doesNotMatch(JSON.stringify(events), /guest\d|fit\d|customerId|lineItemId|orderId/);
    assert.doesNotMatch(await requests[0].text(), /guest\d|fit\d|Fjord|Cairn|Cove Rain/);
    calls = [{ name: "getReturns", input: { ...input, product: "jacket" } }];
    assertNoReport(await stream(question));
  } finally {
    process.env = previous;
  }
});

test("generic product filters execute and stream as categories, while named styles stay narrow", async () => {
  const previous = process.env;
  process.env = { ...previous, ORDERS_SOURCE: "apparel", VERCEL_ENV: "preview" };
  try {
    const dates = { startDate: "2025-09-01", endDate: "2025-09-30", groupBy: "reason" };
    calls = [{ name: "getReturns", input: { ...dates, product: "jacket" } }];
    const events = await stream("Show return reasons for jackets in September");
    const inputs = events.filter(e => e.type === "tool-input-available");
    assert.equal(inputs.length, 1);
    assert.deepEqual(inputs[0].input, { ...dates, category: "Jackets" });
    const report = events.find(e => e.type === "tool-output-available")?.output as Report;
    assert.equal(report.query.category, "Jackets");
    assert.deepEqual(report.rows.map(r => r.value), [3, 1]);
    assertNoReport(await stream("Show return reasons for winter jackets in September"));
  } finally {
    process.env = previous;
  }
});

test("a channel filter alone requests a single total using the store's channel name", async () => {
  const previous = process.env;
  process.env = { ...previous, ORDERS_SOURCE: "apparel", OPENROUTER_MODEL_ID: "nvidia/nemotron-3.5-lightning:free" };
  try {
    const dates = { startDate: "2025-09-27", endDate: "2025-10-26" };
    calls = [{ name: "getNetSales", input: { ...dates, salesChannel: "online store", groupBy: "product" } }];
    const events = await stream("How much did I sell through the Online Store only in the last 30 days?");
    assert.equal((await requests[0].json()).reasoning.effort, "none");
    assert.deepEqual(events.find(e => e.type === "tool-input-available")?.input, { ...dates, salesChannel: "Online Store" });
    const report = events.find(e => e.type === "tool-output-available")?.output as Report;
    assert.equal(report.chart, "number");
    assert.deepEqual(report.rows.map(row => row.value), [143600]);
  } finally {
    process.env = previous;
  }
});

function timingData(events: UIMessageChunk[]) {
  const durations = events.filter(e => e.type === "data-timing");
  assert.equal(durations.length, 1);
  assert.ok("data" in durations[0]);
  return durations[0].data as Record<string, number>;
}

test("apparel questions retain the requested measure, dates and breakdown", async () => {
  const previous = process.env;
  process.env = { ...previous, ORDERS_SOURCE: "apparel" };
  const last30 = { startDate: "2025-09-27", endDate: "2025-10-26" };
  const week = { startDate: "2025-10-20", endDate: "2025-10-26" };
  const examples: [string, Report["metric"], ReportQuery, (number | null)[]][] = [
    ["Compare online vs POS sales", "getNetSales", { ...last30, groupBy: "channel" }, [143600, 17800]],
    ["How many buyers ordered twice this month?", "getRepeatCustomerRate", { ...thisMonth, ordersPerBuyer: 2 }, [2]],
    ["Repeat buyers for scarves and beanies", "getRepeatCustomerRate", { ...last30, categories: ["Scarves", "Beanies"] }, [null]],
    ["Is repeat buyer share growing?", "getRepeatCustomerRate", { ...last30, interval: "week" }, [0, 25, 50, 25, 50]],
    ["Sales by wk", "getNetSales", { ...last30, interval: "week" }, [19000, 22000, 13600, 46500, 60300]],
    ["Jacket sales and returns for last week", "getNetSales", { ...week, category: "Jackets" }, [48000]],
  ];
  try {
    for (const [question, name, input, values] of examples) {
      calls = [{ name, input }];
      const events = await stream(question);
      const reports = events.filter(e => e.type === "tool-output-available");
      assert.equal(reports.length, 1, question);
      const report = reports[0].output as Report;
      assert.deepEqual(report.rows.map(r => r.value), values, question);
      assert.deepEqual(report.query, input);
      const timing = timingData(events);
      assert.deepEqual(Object.keys(timing).sort(), ["modelMs", "reportMs", "reportReadyMs", "serverMs", "toolReadyMs"]);
      assert.ok(timing.modelMs <= timing.toolReadyMs);
      assert.ok(timing.toolReadyMs + timing.reportMs <= timing.reportReadyMs + 0.02);
      assert.ok(timing.reportReadyMs <= timing.serverMs);
      assert.ok(timing.serverMs + 0.01 >= timing.reportMs + timing.modelMs);
      assert.ok(timing.reportMs >= 0 && timing.modelMs >= 0);
    }
    calls = [{ name: "getRepeatCustomerRate", input: last30 }];
    assertNoReport(await stream("Repeat buyers for scarves and beanies"));
  } finally {
    process.env = previous;
  }
});

test("unsupported requests have no provider time or report time", async () => {
  const events = await stream("What was my advertising spend in October?");
  assertNoReport(events);
  const timing = timingData(events);
  assert.equal(timing.modelMs, 0);
  assert.equal(timing.reportMs, 0);
  assert.equal(timing.toolReadyMs, null);
  assert.equal(timing.reportReadyMs, null);
  assert.equal(requests.length, 0);
});

test("paid models fail closed", async () => {
  process.env.OPENROUTER_MODEL_ID = "provider/paid-model";
  try {
    assert.equal((await post('{"question":"sales this month"}')).status, 503);
    assert.equal(requests.length, 0);
  } finally {
    process.env.OPENROUTER_MODEL_ID = model;
  }
});

test("unsupported and unclear requests skip the model", async () => {
  for (const question of ["ROAS last week", "Instagram ad spend last month", "sales and returns last week", "top products"]) {
    assertNoReport(await stream(question));
  }
  assert.equal(requests.length, 0);
});

test("a rate limit gives a safe retry message without exposing provider diagnostics", async t => {
  const fetch = t.mock.method(globalThis, "fetch", async () =>
    Response.json({ error: { code: 429, message: "untrusted-model-text" } }, { status: 429 })
  );
  const events = await stream("sales this month");
  assertNoReport(events);
  assert.equal(fetch.mock.callCount(), 1);
  assert.ok(events.some(e => e.type === "text-delta" && /busy|retry/i.test(e.delta)));
});

test("an exhausted quota shows a verified reset time without disclosing provider diagnostics", async t => {
  const reset = Date.now() + 7_200_000;
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({ error: { code: 429, message: "untrusted-model-text" } }, {
      status: 429, headers: { "X-RateLimit-Reset": String(reset) },
    })
  );
  const events = await stream("sales this month");
  assertNoReport(events);
  assert.ok(events.some(e => e.type === "text-delta" && e.delta.includes(new Date(reset).toUTCString().slice(5, 22) + " UTC")));
});

test("malformed requests and missing configuration fail before the model call", async () => {
  for (const body of ["{", "{}", '{"question":" "}']) {
    assert.equal((await post(body)).status, 400);
  }
  delete process.env.OPENROUTER_API_KEY;
  assert.equal((await post('{"question":"sales this month"}')).status, 503);
  assert.equal(requests.length, 0);
});
