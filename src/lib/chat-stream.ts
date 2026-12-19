import { z } from "zod/mini";
import type { Report } from "./report";
import type { StoreSource } from "./store-source";

export type ChartReport = Report & { source: StoreSource };
export type ChatUpdate =
  | { type: "status"; startDate: string; endDate: string }
  | { type: "report"; report: ChartReport }
  | { type: "text"; text: string };

// Validate at the browser boundary. Only recognized fields reach the chart.
const dates = { startDate: z.iso.date(), endDate: z.iso.date() };
const ordered = ({ startDate, endDate }: Report["query"]) => startDate <= endDate;
const status = z.object(dates).check(z.refine(ordered));
const optionalText = z.optional(z.string());
const optionalCount = z.optional(z.int());
const reportSchema = z.object({
  source: z.enum(["sample", "apparel", "private"]),
  metric: z.enum(["getNetSales", "getProductSales", "getReturns", "getReturnRate", "getRepeatCustomerRate"]),
  chart: z.enum(["line", "bar", "number"]),
  unit: z.enum(["cents", "units", "percent", "buyers"]),
  query: z.object({
    ...dates, productId: optionalText, category: optionalText, salesChannel: optionalText,
    categories: z.optional(z.array(z.string())),
    ordersPerBuyer: z.optional(z.int().check(z.positive())),
    interval: z.optional(z.enum(["day", "week", "month"])),
    groupBy: z.optional(z.enum(["product", "category", "reason", "channel"])),
    rankBy: z.optional(z.enum(["unitsOrdered", "netUnitsSold", "netSalesCents"])),
    limit: optionalCount,
  }).check(z.refine(ordered)),
  rows: z.array(z.object({
    label: z.string(), value: z.nullable(z.number()), series: optionalText, productId: optionalText,
    startDate: z.optional(dates.startDate), endDate: z.optional(dates.endDate),
    unitsOrdered: optionalCount, unitsFulfilled: optionalCount, netUnitsSold: optionalCount,
    netSalesCents: optionalCount, unitsReturned: optionalCount, refundCents: optionalCount,
    repeatCustomers: optionalCount, totalCustomers: optionalCount, ratePct: z.nullish(z.number()),
  })),
});

const cancelled = () => new DOMException("Request cancelled.", "AbortError");
const incomplete = "The report response was incomplete. Please try again.";

/** Read the AI SDK's SSE frames as they arrive, including text-only clarifications. */
export async function streamQuestion(
  question: string, signal: AbortSignal, onUpdate: (update: ChatUpdate) => void,
): Promise<void> {
  if (signal.aborted) throw cancelled();
  const response = await fetch("/api/chat", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ question }), signal,
  }).catch(() => {
    if (signal.aborted) throw cancelled();
    throw new Error("Could not reach the chat service. Check your connection and try again.");
  });
  if (signal.aborted) throw cancelled();
  if (!response.ok) {
    if (response.status === 400) throw new Error("Enter a question of 1 to 1,000 characters.");
    if (response.status === 429) throw new Error("Too many questions. Please wait a minute and try again.");
    if (response.status === 503) throw new Error("Chat is not configured. Check the server settings.");
    throw new Error("The chat service is unavailable. Please try again.");
  }
  if (!response.body || !response.headers.get("content-type")?.includes("text/event-stream")) {
    throw new Error(incomplete);
  }

  const reader = response.body.getReader();
  const cancel = () => { void reader.cancel().catch(() => {}); };
  signal.addEventListener("abort", cancel, { once: true });
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let buffer = "";
  let text = "";
  let reported = false;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) throw new Error(incomplete);
      // A network chunk can split a UTF-8 character or contain multiple SSE events.
      buffer += decoder.decode(value, { stream: true });
      const frames = buffer.split(/\r?\n\r?\n/);
      buffer = frames.pop()!;
      for (const frame of frames) {
        if (signal.aborted) throw cancelled();
        const data = frame.split(/\r?\n/).filter(line => line.startsWith("data:"))
          .map(line => line.slice(5).trimStart()).join("\n");
        if (!data) continue;
        if (data === "[DONE]") {
          if (!reported && !text.trim()) throw new Error(incomplete);
          return;
        }
        const event = JSON.parse(data);
        switch (event.type) {
          case "data-status":
            onUpdate({ type: "status", ...status.parse(event.data) });
            break;
          case "tool-output-available":
            if (reported) throw new Error(incomplete);
            onUpdate({ type: "report", report: reportSchema.parse(event.output) });
            reported = true;
            break;
          case "text-delta":
            text += z.string().parse(event.delta);
            onUpdate({ type: "text", text });
            break;
          case "error":
          case "abort":
            throw new Error(incomplete);
        }
      }
    }
  } catch {
    // Never surface provider diagnostics, raw response data or parsing details.
    if (signal.aborted) throw cancelled();
    throw new Error(incomplete);
  } finally {
    signal.removeEventListener("abort", cancel);
    cancel();
    reader.releaseLock();
  }
}
