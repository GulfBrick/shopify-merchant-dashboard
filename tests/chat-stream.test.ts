import assert from "node:assert/strict";
import { test } from "node:test";
import { streamQuestion, type ChartReport, type ChatUpdate } from "../src/lib/chat-stream";

const query = { startDate: "2025-10-01", endDate: "2025-10-27" };
const report: ChartReport = {
  source: "sample", metric: "getReturnRate", chart: "bar", unit: "percent",
  query: { ...query, groupBy: "category" },
  rows: [{ label: "Café", value: 0 }, { label: "Shoes", value: null }],
};
const event = (part: object) => `data: ${JSON.stringify(part)}\r\n\r\n`;
const end = "data: [DONE]\n\n";
const sse = (body: BodyInit) => new Response(body, {
  headers: { "Content-Type": "text/event-stream; charset=utf-8" },
});
const nextTurn = () => new Promise<void>(resolve => setImmediate(resolve));

test("a report arrives before the trailing text, even with byte-by-byte SSE delivery", async t => {
  let feed!: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream<Uint8Array>({ start(controller) { feed = controller; } });
  const mock = t.mock.method(globalThis, "fetch", async () => sse(body));
  const signal = new AbortController().signal;
  const updates: ChatUpdate[] = [];
  const pending = streamQuestion("return rate by category this month", signal, u => updates.push(u));
  const first = ": heartbeat\n\n" + event({ type: "start" })
    + event({ type: "data-status", data: { stage: "selecting", ...query } })
    + event({ type: "tool-input-available", toolName: "getReturnRate", toolCallId: "one" })
    + event({ type: "tool-output-available", toolCallId: "one", output: report });
  for (const byte of new TextEncoder().encode(first)) feed.enqueue(Uint8Array.of(byte));
  await nextTurn();
  assert.deepEqual(updates, [{ type: "status", ...query }, { type: "report", report }]);
  const rest = event({ type: "text-delta", delta: "Results " })
    + event({ type: "text-delta", delta: "ready." }) + event({ type: "finish" }) + end;
  feed.enqueue(new TextEncoder().encode(rest));
  feed.close();
  await pending;
  assert.deepEqual(updates.slice(2), [
    { type: "text", text: "Results " }, { type: "text", text: "Results ready." },
  ]);
  assert.equal(mock.mock.callCount(), 1);
  const [url, init] = mock.mock.calls[0].arguments;
  assert.equal(url, "/api/chat");
  assert.equal(init?.method, "POST");
  assert.equal(init?.signal, signal);
  assert.deepEqual(JSON.parse(String(init?.body)), { question: "return rate by category this month" });
});

test("a text-only clarification needs no tool or chart", async t => {
  const text = "Which dates should I use?";
  t.mock.method(globalThis, "fetch", async () => sse(event({ type: "text-delta", delta: text }) + end));
  const updates: ChatUpdate[] = [];
  await streamQuestion("top products", new AbortController().signal, u => updates.push(u));
  assert.deepEqual(updates, [{ type: "text", text }]);
});

test("malformed and truncated responses never become charts or expose diagnostics", async t => {
  const invalid = [
    new Response("internal details"),
    sse("data: {broken\n\n"),
    sse(event({ type: "start" })),
    sse(event({ type: "error", errorText: "internal details" }) + end),
    sse(event({ type: "tool-output-available", output: { ...report, rows: [{ label: "A", value: "oops" }] } }) + end),
    sse(event({ type: "data-status", data: { ...query, endDate: "2025-02-30" } }) + end),
    sse(end),
  ];
  let index = 0;
  t.mock.method(globalThis, "fetch", async () => invalid[index]);
  const updates: ChatUpdate[] = [];
  for (; index < invalid.length; index++) {
    await assert.rejects(streamQuestion("sales", new AbortController().signal, u => updates.push(u)),
      { message: "The report response was incomplete. Please try again." });
  }
  assert.deepEqual(updates, []);
});

test("HTTP and network failures show safe messages", async t => {
  const replies = [400, 429, 503, 500];
  const update = t.mock.fn();
  t.mock.method(globalThis, "fetch", async () => {
    const status = replies.shift();
    if (status) return new Response("internal details", { status });
    throw new TypeError("internal details");
  });
  for (const expected of [/1,000/, /wait a minute/, /configured/, /unavailable/, /connection/]) {
    await assert.rejects(streamQuestion("sales", new AbortController().signal, update), expected);
  }
  assert.equal(update.mock.callCount(), 0);
});

test("aborting a pending read cancels the stream and prevents later updates", async t => {
  const abort = new AbortController();
  const cancel = t.mock.fn();
  const update = t.mock.fn();
  const mock = t.mock.method(globalThis, "fetch", async () => sse(new ReadableStream({ cancel })));
  const pending = streamQuestion("sales", abort.signal, update);
  await nextTurn();
  abort.abort();
  await assert.rejects(pending, { name: "AbortError" });
  assert.equal(cancel.mock.callCount(), 1);
  await assert.rejects(streamQuestion("sales", abort.signal, update), { name: "AbortError" });
  assert.equal(mock.mock.callCount(), 1);
  assert.equal(update.mock.callCount(), 0);
});
