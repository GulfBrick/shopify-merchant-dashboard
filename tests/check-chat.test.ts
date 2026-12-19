import assert from "node:assert/strict";
import test from "node:test";
import { options, scoreStream } from "../scripts/check-chat";
import recorded from "../docs/live-2.json";

test("apparel expectations reproduce the recorded inputs, chart types and values", () => {
  const { origin, checks } = options(["--include-jacket"]);
  assert.equal(origin, recorded.origin);
  for (const c of checks) {
    const row = recorded.rows.find(r => r.case === c.id);
    assert.ok(row);
    assert.equal(c.tool, row.tool);
    assert.deepEqual(c.args, row.arguments);
    assert.equal(c.chart, row.chart);
    assert.deepEqual(c.values, row.values);
  }
});

test("the default preview checks only the five recorded apparel questions", () => {
  const { origin, source, browser, checks } = options([]);
  assert.match(origin, /^https:\/\/[a-z0-9-]+\.vercel\.app$/);
  assert.equal(source, "apparel");
  assert.equal(browser, false);
  assert.deepEqual(checks.map(c => c.id), ["AQ-01", "AQ-06", "AQ-12", "AQ-16", "AQ-18"]);
  const focused = options(["--browser", "--only", "AQ-06", "jacket"]);
  assert.equal(focused.browser, true);
  assert.deepEqual(focused.checks.map(c => c.id), ["AQ-06", "jacket"]);
});

test("the check accepts a custom origin and source and rejects unrelated cases and private sources", () => {
  const local = options(["--base-url", "http://127.0.0.1:3100/", "--source", "sample"]);
  assert.equal(local.origin, "http://127.0.0.1:3100");
  assert.equal(local.checks[0].tool, "getNetSales");
  assert.equal(local.checks.length, 5);
  assert.throws(() => options(["--source", "private"]));
  assert.throws(() => options(["--base-url", "https://example.org/api/chat"]));
  assert.throws(() => options(["--base-url", "https://user@example.org"]));
  assert.throws(() => options(["--only", "AQ-99"]));
});

test("the checker accepts default product ranking and validates matched results and stage timings", () => {
  const check = options(["--only", "AQ-06"]).checks[0];
  const input = { ...check.args };
  delete input.groupBy;
  delete input.rankBy;
  const output = {
    metric: check.tool, source: "apparel", chart: "bar", query: input,
    rows: [3, 2, 1].map(value => ({ value })),
  };
  const data = { modelMs: 1000, reportMs: 2, toolReadyMs: 1010, reportReadyMs: 1013, serverMs: 1014 };
  const call = { type: "tool-input-available", toolName: check.tool, input, toolCallId: "one" };
  const result = { type: "tool-output-available", output, toolCallId: "one" };
  const timing = { type: "data-timing", data };
  function stream(...events: object[]) {
    return events.map(e => "data: " + JSON.stringify(e) + "\n\n").join("") + "data: [DONE]\n\n";
  }
  const valid = stream(call, result, timing);
  assert.equal(scoreStream(valid, check, "apparel").reportMs, 2);
  assert.throws(() => scoreStream(valid, check, "sample"), /dataset/);
  assert.throws(() => scoreStream(valid.replace("[DONE]", ""), check, "apparel"), /incomplete/);
  assert.throws(() => scoreStream(stream(call, result), check, "apparel"), /timings/);
  assert.throws(() => scoreStream(stream(call, call, result, timing), check, "apparel"), /one validated/);
  assert.throws(() => scoreStream(stream(call, result, timing, timing), check, "apparel"), /timings/);
  assert.throws(() => scoreStream(valid.replace("1013", "1011"), check, "apparel"), /timings/);
  assert.throws(() => scoreStream(valid.replace("Hoodies", "Boots"), check, "apparel"), /filters/);
  assert.throws(() => scoreStream(valid.replace('"value":3', '"value":9'), check, "apparel"), /values/);
});
