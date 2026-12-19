# Shopify Merchant Dashboard

[Open the dashboard](https://shopify-merchant-dashboard.vercel.app/) · [Direct Vercel preview](https://shopify-merchant-dashboar-git-f5f285-danielswart-4443s-projects.vercel.app/)

Ask a question about [fictional apparel orders](data/apparel-demo.csv) and the dashboard charts the answer. The demo uses **October 27, 2025** as today and displays amounts in USD. The data is invented. No Shopify account or sign-in is required.

### Winter jacket returns

**Which winter jackets came back last week?** Two Fjord jackets and one Cairn came back, for **$455 refunded**. The chart uses return dates from October 20–26 inclusive. It excludes rain jackets and the return on Monday, October 27.

![Live winter jacket returns with two Fjord units refunded for $320 and one Cairn for $135](docs/winter-jacket.png)

The signed-out preview called `getReturns` with `product="winter jacket"` and `groupBy="product"`. The chart appeared in 7.365 seconds on the second run. The first run took 4.519 seconds.

### Five live acceptance checks

On December 19, 2026 UTC, I tested [build 9953e57](https://github.com/GulfBrick/shopify-merchant-dashboard/commit/9953e57284925ec50a6bc1093a10d6d94546c18d) in signed-out Chrome using OpenRouter’s `nvidia/nemotron-3.5-lightning:free`. Each question was submitted once per run. The table shows **the second run**. All five questions returned the expected figures and rendered without a crash. **Three of five** were under five seconds.

| ID and question summary | Validated tool | Inclusive dates in 2025 and other arguments | Visible result | Correct call | Rendered | Seconds to first chart |
| --- | --- | --- | --- | --- | --- | ---: |
| AQ-01 · Online revenue, last 30 days | `getNetSales` | Sep 27–Oct 26 · `salesChannel="Online Store"` | $1,436.00 | Yes | Yes | **5.511** |
| AQ-06 · Top five hoodies in August | `getProductSales` | Aug 1–31 · `category="Hoodies"` · `limit=5` · `rankBy="unitsOrdered"` · `groupBy="product"` | Swell 3, Field 2, Brook 1 | Yes¹ | Yes | **5.732** |
| AQ-12 · Recent boot return rate | `getReturnRate` | Sep 27–Oct 26 · `category="Boots"` | 25% · 1 of 4 fulfilled units | Yes | Yes | 2.731 |
| AQ-16 · September jacket return reasons | `getReturns` | Sep 1–30 · `category="Jackets"` · `groupBy="reason"` | Too small 3, Colour 1 | Yes | Yes | 4.652 |
| AQ-18 · Repeat buyer share | `getRepeatCustomerRate` | Sep 27–Oct 26 · no filter | 30.77% · 4 of 13 buyers | Yes | Yes | 1.962 |

¹ The [exact argument check](docs/live-2.json) matched four of five calls. AQ-06 specified the [default product grouping](src/lib/report.ts) explicitly. I counted it as functionally correct because the category, quantity measure, top-five limit and ranking all matched. The file retains the mismatch.

The [first run](docs/live-1.json) had two filter errors. AQ-06 and AQ-16 searched product titles instead of filtering by category. Both gave the expected figures on this file, but a style without the category in its name could be missed. The [server](src/lib/merchant-question.ts) now checks the full term against the catalogue before applying the filter. A specific phrase such as “winter jacket” stays specific.

Timing starts at form submission and ends at the first visible, populated chart, table or card. The loader and overview do not count. Each test checked the streamed tool input and output, the displayed labels and the numbers in the report against the fictional CSV. The recorded calls reflect the validated arguments used by the server. The browser allowed only the dashboard origin, blocking the optional Vercel toolbar. These five questions do not establish a score for the 20-question set.

### Run the live checks

From a clone with the project dependencies installed, run

```bash
npm run check:live
```

[The TypeScript checker](scripts/check-chat.ts) sends **five questions** to the [apparel preview](https://shopify-merchant-dashboar-git-f5f285-danielswart-4443s-projects.vercel.app/). It needs no local server, personal key or browser. It checks AQ-01, AQ-06, AQ-12, AQ-16 and AQ-18 against [the recorded dates, filters and values](docs/live-2.json). It also checks that the stream ends, the tool call and result match, the source is apparel and the expected chart type is selected. The original workbook stays private, so the default questions use equivalent wording.

To specify the URL and dataset or rerun only the two slower examples, use

```bash
npm run check:live -- --base-url https://shopify-merchant-dashboar-git-f5f285-danielswart-4443s-projects.vercel.app --source apparel --only AQ-06 jacket
```

The source flag selects the expected dataset for validation. It cannot switch the server’s order file. For the original sample on a local server, use `npm run check:live -- --base-url http://127.0.0.1:3000 --source sample`.

#### Measure a visible chart

Add `--browser` for signed-out Chrome. This mode needs Python 3.10+, Python Playwright 1.48+ and Google Chrome. Set `PYTHON` to your interpreter path if needed. To use Erik’s exact wording, supply a local workbook. Only the selected question text is sent. The jacket question is separate.

```bash
npm run check:live -- --browser --workbook "/path/to/acceptance.xlsx" --only AQ-06 jacket
```

Each run saves a JSON log under `live-results/`. Each question gets one attempt and uses the shared free quota. The browser waits between questions to respect the firewall. Its five-second target starts at form submission and excludes the loader. A failed check or a slow browser result produces a nonzero exit code.

#### Read the timing log

| Field | What it measures |
| --- | --- |
| `toolReadyMs` | Time from handler entry until the SDK returns the tool call |
| `reportReadyMs` | Time from handler entry until the server finishes the report |
| `modelMs` | Time waiting for the model through the SDK, including the OpenRouter round trip |
| `reportMs` | Time loading the CSV, checking filters and calculating the report |
| `serverMs` | Total handler time through answer preparation, including both stages |
| `roundTripMs` | HTTP mode only. Time to read the entire response stream |
| `answer_received_ms` | Browser mode only. Submission to the answer event |
| `render_ms` | Browser mode only. Answer event to the first visible populated frame |
| `first_chart_ms` | Browser mode only. Submission to the first populated chart, table or card |

The server sends elapsed times in a single transient `data-timing` event. The server and browser use separate clocks. The gap between browser receipt and server processing includes network travel, routing, buffering and scheduling.

### Preview data and access

The `apparel-preview` branch uses `ORDERS_SOURCE=apparel`. “Last N days” ends yesterday. A missing or vague window defaults to the 30 complete days from September 27 through October 26. “This month” includes October 27. Weeks run Monday through Sunday.

Only the preview branch has the server variables `OPENROUTER_API_KEY` and `OPENROUTER_MODEL_ID`. Production uses `DASHBOARD_PREVIEW_URL` to send visitors to the branch preview. The public preview limits `POST /api/chat` to 12 requests per IP per minute in each region. The free model has a separate shared quota. New questions can temporarily fail if the quota runs out. The overview and export still work.

OpenRouter and the model provider receive the current question, instructions and tool schemas. Keep personal details out of questions. Both fictional CSVs are public. Browser responses include product labels and IDs, filters, dates and aggregate results.

### How the page is built

- The [server page](src/app/page.tsx) and [chat route](src/app/api/chat/route.ts) use the same [order-source check](src/lib/store-source.ts). Private CSV mode requires local development and is blocked on Vercel and in production.
- [Dashboard](src/components/dashboard.tsx) owns the question history, bookmarks and overview selection. [ReportNavigation](src/components/ui/report-navigation.tsx) gives the same four reports a floating side dock on desktop and a labelled bottom dock on phones. Its shortcuts and [QuestionComposer](src/components/question-composer.tsx) use the same streaming route.
- [SalesDashboard](src/components/ui/corbel-sales-dashboard.tsx) pairs the selected channel with the date range. The server recomputes each slice from the matching fictional lines. Only the overview responds to those controls. Export downloads its five totals as CSV. No names, individual orders or questions enter the export.
- The [figures](src/components/overview.tsx) and the return-rate button select one of five trends. Inspect a period with the mouse, arrow keys or a tap in [PeriodBars](src/components/ui/period-bars.tsx). Line and table views show the same data. The [gauge](src/components/ui/kept-gauge.tsx) shows the share of fulfilled units kept by buyers. The reasons chart uses the dates items came back.
- [ProductOutcomes](src/components/ui/product-outcomes.tsx) compares the top five products by net sales. Each small segment represents one unit, with a shared scale across products. Large counts switch to proportional bars. A later return still counts against that purchase. Other units stay separate when a line was not fully fulfilled.
- When two fully fulfilled products have the same order volume, the comparison highlights the largest difference in units kept within the displayed ranking. The report does not assume a stock level or recommend an order quantity.
- Changing the period redraws the gauge, product segments and trend. Numeric labels show the actual report values immediately. The interface respects reduced motion, including while a response is pending.
- [AnswerReport](src/components/report-view.tsx) switches among loading, error, empty, chart and table views. [ReturnsBreakdown](src/components/returns-breakdown.tsx) totals the displayed groups and pairs returned units and refunds with the [comparison bars](src/components/plots.tsx).

## Earlier sample dashboard

[Run the dashboard locally](#run-the-dashboard) to explore orders, sales, returns and repeat purchases. Change the overview period, pick a metric or switch between the chart and its underlying table. The demo treats **October 27, 2025** as today. Include the time window in each question. The calendar and channel selector control the overview only.

![Merchant dashboard showing eight units ordered across eight weeks of fictional sample orders](docs/orders-chart.png)

This earlier view shows **five day bags and three flasks ordered**. The line shows when those eight units were ordered. A single checkout can include several units. This screenshot uses the [fictional sample](data/sample.csv). The source has no currency code, so the dashboard assumes USD and converts integer cents to dollars for display.

Ask “sales by week last 8 weeks” and the [Next.js route](src/app/api/chat/route.ts) streams eight weekly totals. A free OpenRouter model picks one of [five typed tools](src/lib/metric-tools.ts). TypeScript resolves the calendar dates and calculates every value from the order CSV. The response includes the labels, units and values a chart needs.

## Dashboard chart choices

Choose the display that fits the merchant’s question. “How much did I sell last week?” needs one total. “How did sales change over the last eight weeks?” needs eight points on a line. Both use the same net sales tool.

| Metric | Merchant question | Display | Why it fits |
| --- | --- | --- | --- |
| Net sales | How did sales change each week over the last eight weeks? | Line chart | A time axis shows when sales rose or fell. |
| Product sales | Which products sold the most units this month? | Horizontal bar chart | Sorted bars compare quantities and leave room for product names. |
| Product sales | What were my top 10 products by revenue from Oct 1 to Oct 15? | Ranked table | Rank, product name, net sales and units ordered fit side by side. A merchant can check the exact figures before placing a reorder. |
| Returns | Which jackets came back most last week? | Horizontal bar chart | One bar per product shows which jackets accounted for the most returned units. |
| Return rate | What percentage of this month’s fulfilled units came back? | Metric card | Show the percentage with returned and fulfilled counts so the merchant can judge the sample size. |
| Repeat customer rate | What share of buyers were repeat customers last month? | Metric card | Show the percentage with repeat and total buyer counts for a quick read on loyalty. |

### How the page chooses a display

1. For a daily, weekly or monthly series, use a line chart. This includes changes in return rate or repeat customer share over time.
2. For a product ranking with an explicit limit, such as the top 10, use a table. Keep the server’s order and show only the products returned, even if fewer than ten qualify.
3. For other comparisons across products, categories or return reasons, use horizontal bars starting at zero.
4. For a single total or percentage, use a metric card. Keep zero values visible and label an undefined rate as unavailable.

The [report format](src/lib/report.ts) provides `line`, `bar` and `number` hints. The [display rules](src/lib/display.ts) identify a ranked table from `metric = getProductSales`, a `query.limit` and no `query.interval`, even when the hint is `bar`. Use the display for the requested comparison even if only one product matches.

### How answers appear

The [chat page](src/components/dashboard.tsx) gives every question its own answer area. A chart skeleton appears on submission, shows the resolved date range once available and stays until the [stream reader](src/lib/chat-stream.ts) receives a validated tool result. The chart takes its place immediately, even if the final text is still streaming. Each answer keeps its own cancellation and retry state. Earlier answers stay on screen, and bookmarked reports stay in Saved until the page reloads.

Empty results, unsupported questions and service problems replace the placeholder with a message. Missing rates appear as gaps or N/A. Products sharing a title get their IDs added to the label. Negative revenue bars extend left of zero.

## Run the dashboard

Use Node.js 22 or 24 and npm. Run these commands in PowerShell.

```powershell
git clone --single-branch --branch apparel-preview https://github.com/GulfBrick/shopify-merchant-dashboard.git
cd shopify-merchant-dashboard
npm ci
Copy-Item .env.example .env.local
```

On macOS or Linux, use `cp .env.example .env.local` for the last command. Skip the copy if your local settings already exist.

Create a key on the [OpenRouter keys page](https://openrouter.ai/settings/keys). Open `.env.local` in the project root, enter the key after the first equals sign, then save.

```dotenv
OPENROUTER_API_KEY=
OPENROUTER_MODEL_ID=nvidia/nemotron-3.5-lightning:free
ORDERS_SOURCE=sample
```

The examples below use the original sample. To run the jacket checks instead, change `ORDERS_SOURCE` to `apparel`.

Start the server with `npm run dev -- --hostname 127.0.0.1`. Restart after changing environment variables. Keep the key server-side, outside source control and out of browser code. The handler requires a model ID ending in `:free`. If a model is unavailable, choose a [free model with tool support](https://openrouter.ai/models?order=newest&supported_parameters=tools) that supports streaming and required tool calls.

Open [the dashboard](http://127.0.0.1:3000) and choose **Weekly sales**, or type “returns by category this month”. You can explore the sample overview without a key. Questions require a configured model.

### Check the loading state

1. Ask for weekly sales and leave that result open.
2. In the browser’s developer tools, open Network and select a slow 3G profile.
3. Ask “returns by category this month”. Check that the new question shows **Preparing chart** above the previous answer. The returns bar should replace that placeholder in the same panel without refreshing.
4. Ask “ROAS last week” to check the unsupported case. Cancel another request while it is pending, then retry it. Restore normal network speed when finished.

### Send a question directly to the API

In a second PowerShell terminal, run

```powershell
$body = @{ question = 'returns by category this month' } | ConvertTo-Json
$body | curl.exe -N http://127.0.0.1:3000/api/chat -H 'Content-Type: application/json' --data-binary '@-'
```

Or use a POSIX shell

```sh
curl -N http://127.0.0.1:3000/api/chat -H 'Content-Type: application/json' \
  -d '{"question":"returns by category this month"}'
```

The route accepts a JSON `question` of up to 1,000 characters. It also accepts a chat `messages` array whose final user message has one text part. Send one self-contained question per request.

### Read the stream

The Vercel AI SDK sends server-sent events. A supported request starts with a date status, then one validated `tool-input-available` and its matching `tool-output-available`, followed by a short answer. The latter tool event contains the report in `output`. For the question above, the fictional sample produces

```json
{
  "metric": "getReturns",
  "query": { "startDate": "2025-10-01", "endDate": "2025-10-27", "groupBy": "category" },
  "chart": "bar",
  "unit": "units",
  "rows": [{ "label": "Bags", "value": 2, "unitsReturned": 2, "refundCents": 8800 }],
  "source": "sample"
}
```

[Reports](src/lib/report.ts) use `number` for a total, `bar` for ranked groups and `line` for daily, weekly or monthly values. Plot each row's `label` and `value`. A grouped trend adds `series`. Preserve missing rates as gaps. Convert cents to currency units for display.

| Merchant wording | Tool | Expected dates in 2025 |
| --- | --- | --- |
| sales by week last 8 weeks | `getNetSales` | Sep 1 – Oct 26 |
| top 10 products by revenue Oct 1 to Oct 15 | `getProductSales` | Oct 1 – Oct 15 |
| returns by category this month | `getReturns` | Oct 1 – Oct 27 |
| return rate this month | `getReturnRate` | Oct 1 – Oct 27 |
| repeat customer share by month since September | `getRepeatCustomerRate` | Sep 1 – Oct 27 |

### How the route handles uncertainty

- The [date parser](src/lib/question-dates.ts) uses October 27, 2025 as today. It accepts one window within May 1–October 27. Weeks start Monday. “Last 8 weeks” means eight completed weeks. In the original sample and local private modes, “last 14 days” includes today. The apparel demo uses 14 completed days.
- Vague seasons use the default window in the apparel preview. A sales-and-returns question gets one clearly labelled metric. The original sample asks which to show first. Advertising costs and stock levels are unavailable.
- Growth questions default to weekly points. A POS versus online split compares net sales by channel. Buying twice means exactly two distinct checkouts per buyer within the window. The ordinary repeat share still uses the repeat flag. A category union with zero buyers has no defined percentage.
- The model receives the current question, instructions and tool schemas. The server keeps the CSV local. Avoid putting personal information in questions.
- One model step requests a single tool, with parallel calls and retries disabled. Before executing, the server checks the number of calls, argument types, exact dates and key wording. Unknown, extra or invalid calls produce no report. Free-model rate limits produce a retry message. The stream never forwards unverified model text.
- Malformed questions return HTTP 400. Missing server credentials or an invalid model setting return 503. After streaming starts, look for a text response without a tool result on clarification or provider failure.

## Test the dashboard and route

`npm run check` runs all offline tests, ESLint, strict TypeScript and a production build. [Stream tests](tests/chat-stream.test.ts) split responses across network chunks and check that a report arrives before the stream ends. [Display tests](tests/display.test.ts) cover chart selection and formatting. [Overview tests](tests/overview.test.ts) compare the dashboard to the underlying metrics. [Apparel tests](tests/apparel.test.ts) check fixed examples with supplied tool arguments. [Route tests](tests/chat.test.ts) simulate the provider's streaming HTTP responses while exercising the real SDK, handler and CSV calculations. No key is needed for offline tests.

For the original five HTTP checks against a local server with **sample** data, use `npm run check:sample`. To change the port use `npm run check:sample -- 3100`. For the public apparel dashboard use [the live browser checks](#run-the-live-checks). Both commands use free-model quota.

## Run the metrics offline

`npm run demo` reads [six fictional order lines](data/sample.csv) and prints the five results for October 1–27, 2025. For a different period, pass two inclusive dates.

```sh
npm run demo -- 2025-10-20 2025-10-26
```

**Why two returns can mean a 25% return rate**

In the default demo, two bags came back in October. A customer bought one of them in September. Of the four units on fully fulfilled October lines, customers returned one. That gives **two returns received** in October and a **1 in 4 return rate** for October purchases.

## The five functions

Each [metric function](src/lib/metrics.ts) takes parsed order lines and an inclusive date range. All accept optional exact-match filters for `productId`, `category` and `salesChannel`.

| Merchant question | Function | Calculation |
| --- | --- | --- |
| How much did I sell? | `getNetSales` | Sum discounted line totals less actual refunds on fully fulfilled lines ordered in the period. |
| Which products sold the most? | `getProductSales` | Group by product ID and rank by units ordered. Also show fully fulfilled units and units kept after returns. |
| What came back this week? | `getReturns` | Sum quantities and refund amounts by **return date**. Optionally group by product, category or reason. |
| What share of purchases came back? | `getReturnRate` | Divide returned units by fully fulfilled units for the same **order dates**. Count later returns recorded in the file. |
| What share of buyers were repeat customers? | `getRepeatCustomerRate` | Divide distinct buyers with at least one repeat flag by all distinct buyers in the selected orders. |

Amounts use integer cents. For example, the default sample returns `netSalesCents: 8700`, or 87.00 in the store currency. Rates use percentages from 0 to 100, rounded to two decimal places. An empty denominator gives `null`. The counts accompany the rates so small samples are visible.

### Date rules

[Date resolution](src/lib/dates.ts) uses calendar dates, Monday through Sunday, and a default reference date of **October 27, 2025** for reproducible demos. “Last week” means October 20–26. “Last 7 days” includes today and means October 21–27.

Use `today`, `yesterday`, `this_week`, `last_week`, `last_7_days`, `this_month`, `last_month`, `this_year` or a custom `{ startDate, endDate }`. To use a live clock, supply `{ now: new Date(), timeZone: "America/New_York" }` with the store's time zone. A fixed `referenceDate` overrides the clock.

```ts
import { resolveDateRange } from "./src/lib/dates";
import { getReturns } from "./src/lib/metrics";
import { loadOrders } from "./src/lib/orders";

const rows = loadOrders("data/sample.csv");
const returns = getReturns(rows, {
  ...resolveDateRange("last_week"),
  category: "Bags",
  groupBy: "reason",
});
// One bag returned, with 4800 cents refunded.
```

## Use a private CSV

The page and chat route default to fictional data. Only use `ORDERS_SOURCE=private` with `npm run dev -- --hostname 127.0.0.1` on a trusted computer. The production server rejects private mode. Anyone with access can see aggregate reports on the page and request more through the API. Add authentication and request limits before deploying it with real data. Keep the original export outside the repository. Put a local copy at `data/private/orders.csv`, matching the sample headers. Git ignores this directory. The application keeps order files outside the public web directory. Run the following from the project root.

```sh
npm run demo -- --private 2025-05-01 2025-10-31
```

The [CSV loader](src/lib/orders.ts) checks dates, booleans, quantities, amounts, fulfillment status and unique line item IDs. Multiple line items may share an order ID. Blank refunds count as zero. Malformed records fail validation.

- Ordered units by product use quantities across all fulfillment statuses. Repeat customers also include all statuses.
- The file lacks a fulfilled quantity for partial lines, so sales, units kept and the return-rate denominator use only fully fulfilled lines.
- The return flag applies to the whole line. Partial monetary refunds use the recorded amount. A file with partial unit returns would need an additional quantity field.
- Net sales reflect all recorded refunds on orders from the selected period. Recent orders have had less time to come back.

Two optional [history tests](tests/history.test.ts) reconcile monthly figures and cross-month returns against a local export. They run only when explicitly enabled with `RUN_PRIVATE_HISTORY_TESTS=1` and a local file is present. Leave this unset for the fictional demo.
