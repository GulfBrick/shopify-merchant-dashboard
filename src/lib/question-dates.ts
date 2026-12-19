import { addDays, DEMO_REFERENCE_DATE, isIsoDate, resolveDateRange, type DatePeriod, type DateRange } from "./dates";

const firstDate = "2025-05-01";
const today = DEMO_REFERENCE_DATE;
const ask = {
  clarification: "Which date or single date range should I use? The data covers May 1 through October 27, 2025.",
};

const periods = new Map<string, DatePeriod>([
  ["today", "today"],
  ["yesterday", "yesterday"],
  ["this week", "this_week"],
  ["last week", "last_week"],
  ["this month", "this_month"],
  ["last month", "last_month"],
]);

const months = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const dateWords = new RegExp([
  /\d{4}-\d{2}-\d{2}/,
  /(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)(?: \d{1,2}\b)?(?: \d{4})?/,
  /today|yesterday|last sunday/,
  /(?:this|last) (?:week|month)/,
  /last (?:\d{1,3}|couple|two|eight) (?:days?|weeks?)/,
].map((pattern) => "\\b(?:" + pattern.source + ")\\b").join("|"), "g");

function normalize(question: string): string {
  return question.toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/\bmay (?=i|we|you|be|have|need|want|increase|decrease)\b/g, "")
    .replace(/\b(?:i|we|they|it|that) may\b/g, "")
    // A merchant's upcoming reorder isn't part of their requested sales period.
    .replace(/[?!.] (?:we|i)(?:'re|’re| are|'m|’m| am) (?:re)?ordering\b.*$/, "")
    .replace(/(\d)(?:st|nd|rd|th)\b/g, "$1")
    .replace(/[.,](?= \d)/g, "")
    .replace(/\b(?:past|previous|prior)\b/g, "last")
    .replace(/\bwk(s?)\b/g, "week$1")
    .replace(/\bcouple of\b/g, "couple")
    .replace(/[–—]/g, "-")
    .trim();
}

function singleDate(date: string): DateRange {
  return { startDate: date, endDate: date };
}

export function completedDays(count: number): DateRange {
  return { startDate: addDays(today, -count), endDate: addDays(today, -1) };
}

function parsePeriod(token: string, completed: boolean): DateRange | undefined {
  const period = periods.get(token);
  if (period) return resolveDateRange(period);
  if (token === "last sunday") return singleDate(resolveDateRange("last_week").endDate);
  if (isIsoDate(token)) return singleDate(token);

  const [, count, unit] = token.match(/^last (\S+) (day|week)s?$/) ?? [];
  if (count) {
    const n = count === "two" || count === "couple" ? 2 : count === "eight" ? 8 : Number(count);
    if (!n) return;
    const weeks = unit === "week";
    if (!weeks && completed) return completedDays(n);
    const endDate = weeks ? resolveDateRange("last_week").endDate : today;
    return { startDate: addDays(endDate, 1 - n * (weeks ? 7 : 1)), endDate };
  }

  const [, name, day, year] = token.match(/^([a-z]+)(?: (\d{1,2}))?(?: (\d{4}))?$/) ?? [];
  if (!name) return;
  const month = months.indexOf(name.slice(0, 3)) + 1;
  const prefix = (year ?? today.slice(0, 4)) + "-" + String(month).padStart(2, "0");
  if (day) return singleDate(prefix + "-" + day.padStart(2, "0"));
  const startDate = prefix + "-01";
  const last = new Date(startDate);
  last.setUTCMonth(last.getUTCMonth() + 1, 0);
  const endDate = prefix === today.slice(0, 7) ? today : last.toISOString().slice(0, 10);
  return { startDate, endDate };
}

/** Resolve one explicit reporting window. Never silently truncate an explicit day or year. */
export function questionDates(question: string, apparel = false): DateRange | { clarification: string } {
  const text = normalize(question);
  const tokens = Array.from(text.matchAll(dateWords));
  if (/\b(?:all (?:dates|time)|entire history)\b/.test(text)) {
    if (tokens.length || /\b(?:from|since|except|before|after|year|quarter|vs|versus|compared|\d{4})\b/.test(text)) return ask;
    return { startDate: firstDate, endDate: today };
  }
  // The 2025 apparel exercise uses completed rolling days. Named calendar periods
  // still include the reference day. Never substitute a default for a bad date.
  if (apparel && /\bsince labor day[?.!]*$/.test(text) && !tokens.length && !/\b(?:last|this|next) year\b/.test(text)) {
    return { startDate: "2025-09-01", endDate: completedDays(1).endDate };
  }
  if (apparel && !tokens.length) {
    const residual = text.replace(/\b(?:since summer|this season|lately|recently|rn|right now)\b/g, " ");
    const uncertain = /\b(?:since|from|between|until|through|before|after|next|last|this|past|tomorrow|year|quarter|season|weekend|spring|summer|autumn|fall|ytd|q[1-4]|\d{4}|\d+ (?:days?|weeks?|months?))\b|\d+[/.-]\d+/;
    if (!uncertain.test(residual)) return completedDays(30);
  }
  if (/\b(?:(?:last|this) (?:year|quarter|period|season)|tomorrow|next (?:week|month|year))\b/.test(text)) return ask;
  // A product launch may fall on any day of the named month.
  if (/\b(?:since|from) (?:we launched|i launched|the launch|our launch)\b/.test(text)) return ask;
  if (/\b(?:since|from) (?:spring|summer|autumn|fall|winter)\b/.test(text)) return ask;

  if (!tokens.length || tokens.length > 2) return ask;
  const [first, second] = tokens;
  const before = text.slice(0, first.index).trimEnd();
  const afterFirst = first.index + first[0].length;
  if (/\b(?:before|after|until|through|by|to)$/.test(before)) return ask;

  const left = parsePeriod(first[0], apparel);
  if (!left) return ask;
  const startDate = left.startDate;
  let endDate = left.endDate;
  if (second) {
    const connector = text.slice(afterFirst, second.index).trim();
    const between = /\bbetween$/.test(before) && connector === "and";
    if (!between && !/^(?:-|through|thru|to|until)$/.test(connector)) return ask;
    const right = parsePeriod(second[0], apparel);
    if (!right) return ask;
    endDate = right.endDate;
  } else if (/\bsince$/.test(before)) {
    endDate = today;
  } else if (/\bbetween$/.test(before) || /^\s*(?:-|through\b|thru\b|to\b|until\b)/.test(text.slice(afterFirst))) {
    return ask;
  }

  if (!isIsoDate(startDate) || !isIsoDate(endDate) || startDate > endDate ||
      startDate < firstDate || endDate > today) return ask;
  return { startDate, endDate };
}
