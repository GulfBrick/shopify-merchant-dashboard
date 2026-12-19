import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual, parseArgs } from "node:util";
import { z } from "zod";
import baseline from "../docs/live-2.json";
import { displayKind } from "../src/lib/display";
import type { Report } from "../src/lib/report";
import { sampleCases } from "./check-sample";

type Source = "apparel" | "sample";
type Check = {
  id: string; question: string; tool: string; args: Record<string, unknown>;
  values: number[]; chart?: string;
};

// Use the public equivalents of the five original scenarios. --workbook uses the local wording.
const prompts: Record<string, string> = {
  "AQ-01": "How much did the online store sell in the last 30 days?",
  "AQ-06": "Show me the top 5 hoodies for August",
  "AQ-12": "What is the return rate for boots recently?",
  "AQ-16": "September return reasons for jakets, ranked",
  "AQ-18": "What percentage of customers are repeat buyers?",
  jacket: "Which winter jackets came back last week?",
};

const apparel: Check[] = baseline.rows.map(row => ({
  id: row.case, question: prompts[row.case], tool: row.tool,
  args: row.arguments, values: row.values, chart: row.chart,
}));
const sample: Check[] = sampleCases.map(([question, tool, args, values], i) =>
  ({ id: "sample-" + (i + 1), question, tool, args, values }));

export function options(argv: string[]) {
  const { values: flags, positionals } = parseArgs({ args: argv, allowPositionals: true, options: {
    "base-url": { type: "string" }, url: { type: "string" }, source: { type: "string" },
    only: { type: "string", multiple: true }, "include-jacket": { type: "boolean" },
    browser: { type: "boolean" }, workbook: { type: "string" }, out: { type: "string" },
  } });
  const source = flags.source ?? "apparel";
  if (source !== "apparel" && source !== "sample") throw Error("Choose --source apparel or --source sample.");
  const port = source === "sample" && /^\d+$/.test(positionals[0]) ? positionals.shift() : "3000";
  const base = flags["base-url"] ?? flags.url ?? (source === "apparel" ? baseline.origin : "http://127.0.0.1:" + port);
  const url = new URL(base);
  const local = url.hostname === "127.0.0.1" || url.hostname === "localhost";
  if (url.username || url.password || url.pathname !== "/" || url.search || url.hash ||
      !(url.protocol === "https:" || (local && url.protocol === "http:"))) {
    throw Error("Use an HTTPS origin or a local HTTP server without paths, credentials or query parameters.");
  }
  const browser = Boolean(flags.browser || flags.workbook);
  if (browser && source !== "apparel") throw Error("Browser checks require the apparel dashboard.");
  const available = source === "apparel" ? apparel : sample;
  if (positionals.length && !flags.only) throw Error("Use --base-url, --source and --only to select checks.");
  const ids = flags.only ? [...flags.only, ...positionals] : available.filter(c => c.id !== "jacket").map(c => c.id);
  if (flags["include-jacket"]) ids.push("jacket");
  const checks = [...new Set(ids)].map(id => {
    const check = available.find(c => c.id === id);
    if (!check?.question) throw Error("Unknown case. Choose " + available.map(c => c.id).join(", "));
    return check;
  });
  const origin = url.origin === "https://shopify-merchant-dashboard.vercel.app" ? baseline.origin : url.origin;
  return { origin, source, browser, checks, out: flags.out, workbook: flags.workbook } as const;
}

const ms = z.number().finite().nonnegative();
const timing = z.object({ modelMs: ms, reportMs: ms, serverMs: ms, toolReadyMs: ms, reportReadyMs: ms })
  .refine(t => t.modelMs <= t.toolReadyMs && t.toolReadyMs + t.reportMs <= t.reportReadyMs + 0.02
    && t.reportReadyMs <= t.serverMs);

function canonical(tool: string, args: Record<string, unknown>) {
  return tool === "getProductSales" ? { groupBy: "product", rankBy: "unitsOrdered", ...args } : args;
}

export function scoreStream(text: string, check: Check, source: Source) {
  if (!text.trimEnd().endsWith("data: [DONE]")) throw Error("incomplete stream");
  const events = text.split(/\r?\n/).filter(line => line.startsWith("data: {"))
    .map(line => JSON.parse(line.slice(6)));
  const find = (type: string) => events.filter(e => e.type === type);
  if (find("error").length || find("abort").length) throw Error("stream error");
  const calls = find("tool-input-available");
  const results = find("tool-output-available");
  const timings = find("data-timing");
  if (calls.length !== 1 || results.length !== 1) {
    const message = find("text-delta").map(e => e.delta).join("");
    if (/free question limit|free model is busy/i.test(message)) throw Error("provider quota or rate limit");
    throw Error("expected one validated call and one result");
  }
  const [call] = calls;
  const [result] = results;
  if (!call.toolCallId || call.toolCallId !== result.toolCallId || events.indexOf(call) >= events.indexOf(result)) {
    throw Error("unpaired tool result");
  }
  const report = result.output as Report & { source: string };
  if (report.source !== source) throw Error("unexpected dataset");
  if (call.toolName !== check.tool || report.metric !== check.tool) throw Error("unexpected metric");
  if (!isDeepStrictEqual(canonical(check.tool, call.input), canonical(check.tool, check.args))) {
    throw Error("unexpected dates, filters or grouping");
  }
  if (!isDeepStrictEqual(report.rows.map(row => row.value), check.values)) throw Error("unexpected values");
  if (check.chart && displayKind(report) !== check.chart) throw Error("unexpected chart type");
  if (check.id === "jacket" && !isDeepStrictEqual(report.rows.map(row => row.refundCents), [32000, 13500])) {
    throw Error("unexpected refunds");
  }
  const parsed = timing.safeParse(timings[0]?.data);
  if (timings.length !== 1 || !parsed.success) throw Error("missing or inconsistent server timings");
  return { tool: check.tool, args: call.input, values: check.values, chart: displayKind(report), ...parsed.data };
}

async function main() {
  if (process.argv.includes("--help")) {
    console.log("npm run check:live -- [--base-url ORIGIN] [--source apparel|sample] [--only AQ-06 jacket] [--browser] [--workbook FILE] [--out DIR]");
    return;
  }
  const { origin, source, checks, browser, workbook, out } = options(process.argv.slice(2));
  if (browser) {
    const url = new URL(origin);
    const target = url.protocol === "http:" ? ["--local-port", url.port || "80"] : ["--base-url", origin];
    const child = spawnSync(process.execPath, ["scripts/check-live.mjs", ...target,
      ...(workbook ? ["--workbook", workbook] : []), ...(out ? ["--out", out] : []),
      "--only", ...checks.map(c => c.id)], { stdio: "inherit" });
    process.exitCode = child.status ?? 2;
    return;
  }

  const started = new Date().toISOString();
  const folder = out ?? join("live-results", started.replaceAll(":", "-"));
  mkdirSync(folder, { recursive: true });
  const file = join(folder, "results.json");
  const rows: ({ id: string; passed: true; roundTripMs: number } & ReturnType<typeof scoreStream>
    | { id: string; passed: false; error: string })[] = [];
  const save = (flag: string) => writeFileSync(file, JSON.stringify({
    origin, source, started_utc: started, mode: "HTTP stream", rows,
  }, null, 2) + "\n", { flag });
  save("wx");
  console.log(origin, source, checks.length, "questions");
  for (const check of checks) {
    const start = performance.now();
    try {
      const response = await fetch(origin + "/api/chat", {
        method: "POST", body: JSON.stringify({ question: check.question }),
        headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(55_000),
        credentials: "omit", redirect: "error",
      });
      if (!response.ok) throw Error("HTTP " + response.status);
      if (!response.headers.get("content-type")?.includes("text/event-stream")) throw Error("expected event stream");
      const text = await response.text();
      const roundTripMs = Math.round(performance.now() - start);
      const result = scoreStream(text, check, source);
      rows.push({ id: check.id, passed: true, roundTripMs, ...result });
      console.log("PASS", check.id, result.tool, "model", result.modelMs, "ms, report", result.reportMs,
        "ms, server", result.serverMs, "ms, HTTP", roundTripMs, "ms");
    } catch (error) {
      // Never write the provider response, raw prompt or arbitrary returned fields to disk.
      const reason = error instanceof Error && error.constructor === Error ? error.message : "request or stream failed";
      rows.push({ id: check.id, passed: false, error: reason });
      console.error("FAIL", check.id, reason);
      process.exitCode = 1;
      if (/quota|dataset|HTTP (429|503)/.test(reason)) break;
    } finally {
      save("w");
    }
  }
  console.log(rows.filter(r => r.passed).length + "/" + checks.length, "passed.", file);
}

if (require.main === module) void main().catch(() => {
  console.error("Check the URL, source, question IDs and output directory. See README.md for examples.");
  process.exitCode = 2;
});
