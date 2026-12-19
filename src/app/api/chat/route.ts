import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import { APICallError, createUIMessageStream, createUIMessageStreamResponse, isStepCount, streamText } from "ai";
import { z } from "zod";
import { instructions, metricTools } from "../../../lib/metric-tools";
import { consistent, requestedInput, screenQuestion, selectFilters } from "../../../lib/merchant-question";
import { storeOrders, storeSource } from "../../../lib/store-source";
import { buildReport } from "../../../lib/report";

const text = z.string().trim().min(1).max(1000);
const requestBody = z.union([
  z.object({ question: text }),
  // Also accept a standard chat transcript, but send only the current question upstream.
  z.object({ messages: z.array(z.unknown()).min(1).max(50) }).transform(({ messages }) => {
    const turn = z.object({
      role: z.literal("user"),
      parts: z.array(z.object({ type: z.literal("text"), text })).length(1),
    }).safeParse(messages.at(-1));
    return { question: turn.success ? turn.data.parts[0].text : "" };
  }),
]);

const problem = (message: string, status: number) =>
  Response.json({ error: message }, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(request: Request) {
  const started = performance.now();
  if (!request.headers.get("content-type")?.includes("application/json")) {
    return problem("Send a JSON question.", 415);
  }
  if (Number(request.headers.get("content-length")) > 64_000) {
    return problem("Request too large.", 413);
  }
  const body = requestBody.safeParse(await request.json().catch(() => null));
  if (!body.success || !body.data.question) return problem("Send a question of 1 to 1000 characters.", 400);
  const { question } = body.data;
  const source = storeSource();
  if (!source) return problem("Order source unavailable.", 503);
  const dates = screenQuestion(question, source === "apparel");
  const apiKey = process.env.OPENROUTER_API_KEY?.trim();
  const model = process.env.OPENROUTER_MODEL_ID?.trim();
  if (!apiKey || !model || !/^[a-z0-9._-]+\/[a-z0-9._-]+:free$/i.test(model)) {
    return problem("Configure an OpenRouter key and a free tool-calling model on the server.", 503);
  }

  const stream = createUIMessageStream({
    onError: () => "I couldn't prepare the report. Please try again.",
    async execute({ writer }) {
      writer.write({ type: "start" });
      let modelMs = 0;
      let reportMs = 0;
      let toolReadyMs: number | null = null;
      let reportReadyMs: number | null = null;
      const ms = (duration: number) => Math.round(duration * 100) / 100;
      const finish = (delta: string) => {
        const elapsed = performance.now() - started;
        // Both checkpoints use the same monotonic origin as the handler total.
        writer.write({ type: "data-timing", transient: true, data: {
          toolReadyMs, reportReadyMs, modelMs: ms(modelMs), reportMs: ms(reportMs), serverMs: ms(elapsed),
        } });
        writer.write({ type: "text-start", id: "answer" });
        writer.write({ type: "text-delta", id: "answer", delta });
        writer.write({ type: "text-end", id: "answer" });
        writer.write({ type: "finish", finishReason: "stop" });
      };
      if ("clarification" in dates) return finish(dates.clarification);

      writer.write({ type: "data-status", data: { stage: "selecting", ...dates }, transient: true });
      const provider = createOpenRouter({ apiKey });
      const tools = metricTools(dates);
      let failure = "OpenRouter could not complete the request. Check the server configuration or try again.";
      const modelStarted = performance.now();
      const result = streamText({
        model: provider.chat(model, {
          parallelToolCalls: false,
          // This task needs just one structured call. Other models may require reasoning.
          ...(model === "nvidia/nemotron-3.5-lightning:free" ? { reasoning: { effort: "none" as const } } : {}),
        }),
        instructions: instructions(dates),
        prompt: question,
        tools,
        toolChoice: "required",
        stopWhen: isStepCount(1),
        maxRetries: 0,
        abortSignal: AbortSignal.any([request.signal, AbortSignal.timeout(45_000)]),
        // Never forward upstream diagnostics, credentials or free-form model claims.
        onError: ({ error }) => {
          if (!APICallError.isInstance(error) || error.statusCode !== 429) return;
          failure = "The free model is busy. Please retry shortly.";
          const reset = Number(error.responseHeaders?.["x-ratelimit-reset"]);
          const wait = reset - Date.now();
          if (wait > 60_000 && wait <= 86_400_000) {
            const when = new Date(reset).toUTCString().slice(5, 22);
            failure = `This demo has reached its free question limit. Try again after ${when} UTC. You can still explore the dashboard and export a report.`;
          }
        },
      });
      const calls = await Promise.resolve(result.toolCalls).catch(() => null);
      const modelEnded = performance.now();
      modelMs = modelEnded - modelStarted;
      if (calls?.length) toolReadyMs = ms(modelEnded - started);
      if (!calls || request.signal.aborted) {
        return finish(failure);
      }
      const [call] = calls;
      if (calls.length !== 1 || call.dynamic || call.invalid || call.providerExecuted ||
          (await result.finishReason) !== "tool-calls" || !consistent(question, call.toolName, call.input)) {
        return finish("I couldn't confirm one report for that question. Please specify one metric and a date range.");
      }

      // No automatic execute handlers. Even if the provider emits two calls, neither one runs.
      const reportStarted = performance.now();
      let orders;
      try {
        orders = storeOrders(source);
      } catch {
        return finish("The order file is missing or invalid. Check the configured CSV.");
      }
      const input = requestedInput(call.input, question, orders, call.toolName);
      const selection = selectFilters(orders, input, question);
      if (!selection) return finish("I couldn't match that filter. Please use a product, category or channel in this store.");
      // Stream the exact catalogue spelling used by the metric.
      if (selection.query.category) input.category = selection.query.category;
      if (selection.query.categories) input.categories = selection.query.categories;
      if (selection.query.salesChannel) input.salesChannel = selection.query.salesChannel;
      const report = buildReport(selection.rows, call.toolName, selection.query);
      const reportEnded = performance.now();
      reportMs = reportEnded - reportStarted;
      reportReadyMs = ms(reportEnded - started);
      const toolCallId = crypto.randomUUID();
      writer.write({ type: "tool-input-available", toolName: call.toolName, toolCallId, input });
      writer.write({ type: "tool-output-available", toolCallId, output: { ...report, source } });
      const [first] = report.rows;
      if (!first) return finish("No matching records for that report.");
      if (report.chart === "line") {
        const cadence = { day: "Daily", week: "Weekly", month: "Monthly" }[input.interval!];
        return finish(`${cadence} results from ${dates.startDate} through ${dates.endDate}.`);
      }
      if (first.value === null) return finish("There are no qualifying purchases to calculate a rate.");
      const value = report.unit === "cents" ? (first.value / 100).toFixed(2)
        : report.unit === "percent" ? first.value + "%" : String(first.value);
      const period = `${dates.startDate} through ${dates.endDate}`;
      if (report.chart === "bar") {
        const unit = report.unit === "units" ? (first.value === 1 ? " unit" : " units") : "";
        const measure = report.metric === "getReturns" ? "returned units"
          : report.unit === "cents" ? "net sales"
          : report.metric === "getReturnRate" ? "return rate"
          : report.metric === "getRepeatCustomerRate" ? "repeat customer share"
          : input.rankBy === "netUnitsSold" ? "units kept" : "units ordered";
        return finish(`${first.label} ranked first by ${measure} for ${period} (${value}${unit}).`);
      }
      if (report.metric === "getReturnRate") {
        return finish(`Customers returned ${first.unitsReturned} of ${first.unitsFulfilled} fulfilled units ordered ${period} (${value}).`);
      }
      if (report.metric === "getRepeatCustomerRate") {
        if (input.ordersPerBuyer) {
          return finish(`${value} buyers placed exactly ${input.ordersPerBuyer} orders from ${period}.`);
        }
        return finish(`${first.repeatCustomers} of ${first.totalCustomers} buyers were repeat customers for ${period} (${value}).`);
      }
      finish(`${first.label} for ${period} is ${value}.`);
    },
  });
  return createUIMessageStreamResponse({ stream, headers: { "Cache-Control": "no-store" } });
}
