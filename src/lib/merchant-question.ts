import type { MetricName, ReportQuery } from "./report";
import type { OrderLine } from "./orders";
import { questionDates } from "./question-dates";

const pairedMeasures = /\b(?:sales|revenue)\s+(?:and|&|plus)\s+(?:returns?|refunds?)\b/i;
const twice = /\b(?:ordered|purchased|bought|shopped)\s+(?:exactly\s+)?(?:twice|(?:two|2) times)\b|\bexactly (?:two|2) orders\b/i;
const channels = /\b(?:pos|point of sale)\b.*\bonline\b|\bonline\b.*\b(?:pos|point of sale)\b|\bby (?:sales )?channel\b/i;
const growth = /\b(?:growing|growth|declining|increasing|decreasing)\b/i;
const weekly = /\b(?:weekly|(?:per|by|each|every) (?:week|wk))\b/i;

// Decline questions for which the file has no measure, before the model sees them.
export function screenQuestion(question: string, apparel = false) {
  const text = question.toLowerCase().replace(/\s+/g, " ");
  if (/\b(roas|ads?|advertising|campaign|ad spend|profit|margin|conversion rate|stock on hand|inventory levels?|in stock|stock remaining|traffic|visitors?|forecast sales)\b/.test(text)) {
    return { clarification: "This order history covers sales, returns and repeat buyers. It has no advertising spend, costs, web traffic or stock levels." };
  }
  if (/\b(sales|revenue)\b.*\b(returns?|refunds?)\b|\b(returns?|refunds?)\b.*\b(sales|revenue)\b/.test(text)
      && !(apparel && pairedMeasures.test(text))
      && !/\b(after|net of|excluding|minus|before)\s+(?:returns?|refunds?)\b/.test(text)) {
    return { clarification: "I can show one metric per chart. Would you like sales or returns first?" };
  }
  if (/\b(gross sales|gross revenue|before refunds|before returns|order value|order count|how many orders|average order|came back twice|2nd time|second time)\b/.test(text)
      || /(?:%|share|percent(?:age)?)\s+(?:of\s+)?orders\b/.test(text)) {
    return { clarification: "I can show net sales, units by product, returns, return rate or the share of distinct buyers who were repeat customers. Which would you like?" };
  }
  if (!channels.test(text) && !twice.test(text) &&
      !/\b(sales?|sell(?:er)?s?|selling|how much did (?:i|we) make|top \d+|sold|best[- ]?sellers?|revenue|money|products?|units?|items?|returns?|returned|returnd|refunds?|came back|coming back|repeat|returning|buyers?|bought|customers?|sent back|bestselling|turnover|send back)\b/.test(text)) {
    return { clarification: "Ask for sales, top products, returns, return rates or repeat buyers, and include a date range." };
  }
  return questionDates(question, apparel);
}

export type ToolInput = ReportQuery & { product?: string };

function words(value: string) {
  return value.toLowerCase().replace(/\bjaket/g, "jacket").replace(/\bppl\b/g, "people").replace(/\bscarves\b/g, "scarf")
    .replace(/[^a-z0-9]+/g, " ").trim().split(" ").map(w => w.replace(/s$/, ""));
}

// Resolve product terms locally. Never send a catalogue or the order file to the model.
export function selectFilters(rows: OrderLine[], input: ToolInput, question: string) {
  const { product, ...query } = input;
  const terms = words(question);
  // A seasonal product qualifier must survive even if the model drops it.
  if (/\bwinter\s+(?:jacket|jaket)s?\b/i.test(question) &&
      !words(product ?? "").includes("winter")) return;
  if (query.groupBy !== "channel") {
    if (/\bonline store\b/i.test(question) && query.salesChannel?.toLowerCase() !== "online store") return;
    if (/\bpoint of sale\b/i.test(question) && query.salesChannel?.toLowerCase() !== "point of sale") return;
  }
  const matches = (value: string) => words(value).every(word => terms.includes(word));
  if (query.categories) {
    if (product || query.category || !query.categories.every(matches)) return;
    // Preserve a valid filter even when none of the requested categories has sales.
    // That yields an undefined rate instead of the entire store's rate.
    const names = query.categories.map(value => words(value).join(" "));
    if (new Set(names).size !== names.length) return;
    query.categories = names.map((name, index) =>
      rows.find(row => words(row.productCategory).join(" ") === name)?.productCategory ?? query.categories![index]);
  }
  for (const field of ["category", "salesChannel"] as const) {
    const value = query[field];
    if (!value) continue;
    const column = field === "category" ? "productCategory" : "salesChannel";
    const actual = rows.find(r => r[column].toLowerCase() === value.toLowerCase()) ??
      rows.find(r => words(r[column]).join(" ") === words(value).join(" "));
    if (!actual || !matches(value)) return;
    query[field] = actual[column];
  }
  // Never turn a request for a particular item into a store-wide result.
  const merchandise = terms.filter(word =>
    /^(jacket|hoodie|parka|puffer|sneaker|boot|coat|belt|bag|flask|sweater|jean|shirt|cardigan|glove|beanie|scarf)$/.test(word)
  );
  const filteredWords = words(product ?? query.category ?? query.categories?.join(" ") ?? "");
  if (merchandise.some(term => !filteredWords.includes(term))) return;
  // A category or partial product name cannot widen a named style to all variants.
  // Match contiguous phrases ending in a product noun so "sales per day" stays unfiltered.
  const phrase = " " + terms.join(" ") + " ";
  for (const row of rows) {
    const title = words(row.productTitle);
    if (!merchandise.includes(title[title.length - 1])) continue;
    for (let i = 0; i < title.length - 1; i++) {
      const named = title.slice(i);
      if (phrase.includes(" " + named.join(" ") + " ") &&
          named.some(term => !filteredWords.includes(term))) return;
    }
  }
  if (!product) return { rows, query };
  if (!matches(product)) return;
  const tokens = words(product);
  const filtered = rows.filter(line => {
    const title = words(line.productTitle);
    return tokens.every(word => title.includes(word));
  });
  if (!filtered.length) return;
  const ids = new Set(filtered.map(row => row.productId));
  if (ids.size === 1) query.productId = filtered[0].productId;
  return { rows: filtered, query };
}

// A request covering "this month" is one total unless the merchant asks for a breakdown.
export function requestedInput(input: ToolInput, question: string, rows: OrderLine[] = [], metric?: MetricName): ToolInput {
  const params = { ...input };
  // A generic product noun can be a category even if some titles omit it.
  // Match the entire phrase so "winter jacket" never expands to all jackets.
  if (input.product) {
    const noun = words(input.product).join(" ");
    const category = rows.find(row => words(row.productCategory).join(" ") === noun)?.productCategory;
    if (category && (!input.category || words(input.category).join(" ") === noun)) {
      params.category = category;
      delete params.product;
    }
  }
  if (weekly.test(question)) params.interval = "week";
  else if (growth.test(question) && !/\b(daily|monthly|(?:per|by|each) (?:day|month))\b/i.test(question)) {
    params.interval = "week";
  } else if (!/\b(daily|weekly|monthly|trend|over time|(?:by|per|each|every|a)\s+(day|week|month))\b/i.test(question)) {
    delete params.interval;
  }
  // A channel or category filter alone still calls for one total or rate.
  const total = metric === "getNetSales" || metric === "getReturnRate" || metric === "getRepeatCustomerRate";
  const breakdown = /\b(products?|categor(?:y|ies)|styles?|items?|skus?|each|which|what .+ (?:have|had)|breakdown|split|compare|rank|top|highest|lowest|most|least|best|worst)\b/i;
  if (metric === "getNetSales" && channels.test(question)) {
    params.groupBy = "channel";
    delete params.salesChannel;
  } else if (total && !breakdown.test(question)) delete params.groupBy;
  if (metric === "getRepeatCustomerRate") {
    if (twice.test(question)) params.ordersPerBuyer = 2;
    else delete params.ordersPerBuyer;
  }
  // An arbitrary model limit would hide products and change a comparison into a top-N table.
  const ranked = /\b(?:top|first|limit(?:ed)?(?: to)?)[ -]+(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten)\b|\b\d+ (?:best|most|highest|leading)\b/i;
  const single = params.limit === 1 && /\b(?:best|most|highest|top|leading)\b/i.test(question)
    && !/\b(?:products|items|jackets|reasons|categories|hoodies|sellers)\b/i.test(question);
  if (!single && !ranked.test(question)) delete params.limit;
  return params;
}

// Reject conflicting interpretations instead of displaying a plausible wrong chart.
export function consistent(question: string, metric: MetricName, input: ToolInput): boolean {
  const text = question.toLowerCase();
  if (/\breturn reasons?\b/.test(text) &&
      (metric !== "getReturns" || input.groupBy !== "reason")) return false;
  if (/\bwhich (?:winter )?ja(?:c)?kets? came back\b/.test(text) &&
      (metric !== "getReturns" || input.groupBy !== "product")) return false;
  if (/\btop \d+ (?:hoodies?|jackets?|boots?|sweaters?|beanies?|shirts?|coats?)\b/.test(text)
      && !/\b(returns?|returned|rate|refunds?)\b/.test(text)) {
    if (metric !== "getProductSales" || input.groupBy === "category") return false;
    if (!/\b(revenue|sales|kept|net units)\b/.test(text) && input.rankBy && input.rankBy !== "unitsOrdered") return false;
  }
  if (/\bsales\b/.test(text) && /\b(?:online store|point of sale) only\b/.test(text) &&
      !/\b(?:top|by product|best)\b/.test(text) && metric !== "getNetSales") return false;
  if (pairedMeasures.test(text)) {
    if (metric !== "getNetSales" && metric !== "getReturns") return false;
  } else if (channels.test(text)) {
    if (metric !== "getNetSales") return false;
  } else if (twice.test(text) || /\b(repeat|returning) (customers?|buyers?|shoppers?)\b|\b(customers?|buyers?|shoppers?)\b.*\b(came back|returning|return customers)\b/.test(text)) {
    if (metric !== "getRepeatCustomerRate") return false;
  } else if (/\breturn rates?\b|(?:percent(?:age)?|share|proportion|%).*\b(returned|returns?|came back)\b/.test(text)) {
    if (metric !== "getReturnRate") return false;
  } else if (/\b(returns|returnd|returned|refunds?|coming back|came back)\b/.test(text)
             && !/\b(after|net of|minus|excluding)\b/.test(text)) {
    if (metric !== "getReturns") return false;
  } else if (/\b(top \d+ products?|best sellers?|top products?|sold best|sell best|top sellers?|revenue by product|what(?:'s|s| is) selling)\b/.test(text)) {
    if (metric !== "getProductSales") return false;
  } else if (/\b(revenue|sales)\b/.test(text) && metric !== "getNetSales" && metric !== "getProductSales") {
    return false;
  }
  if (/\b(how much did (?:we|i) sell|revenue last month|total sales)\b/.test(text) &&
      !/\b(by product|top|most|best)\b/.test(text) && metric !== "getNetSales") return false;
  if (metric === "getProductSales" && /\brevenue\b/.test(text) && input.rankBy !== "netSalesCents") return false;
  if (/\b(by category|most returned category)\b/.test(text) && input.groupBy !== "category") return false;
  if (/\bby product\b/.test(text) && metric !== "getProductSales" && input.groupBy !== "product") return false;
  if (/\b(daily|(?:per|by) day)\b/.test(text) && input.interval !== "day") return false;
  if (/\b(weekly|(?:per|by|each) week)\b/.test(text) && input.interval !== "week") return false;
  if (/\b(monthly|(?:per|by|each) month)\b/.test(text) && input.interval !== "month") return false;
  const n = text.match(/\btop\s+(\d+)\b/);
  return !n || Number(n[1]) === input.limit;
}
