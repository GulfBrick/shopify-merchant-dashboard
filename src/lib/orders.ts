import { readFileSync } from "node:fs";
import { parse } from "csv-parse/sync";
import { isIsoDate } from "./dates";

const columns = [
  "order_id", "line_item_id", "order_date", "customer_id", "is_repeat_customer",
  "product_id", "product_title", "product_category", "variant", "quantity",
  "unit_price", "discount_amount", "line_total", "sales_channel",
  "fulfillment_status", "returned", "return_date", "return_reason", "refund_amount",
] as const;

type Column = (typeof columns)[number];
type FieldMap = Record<Column, string>;

export type OrderLine = {
  orderId: string;
  lineItemId: string;
  orderDate: string;
  customerId: string;
  isRepeatCustomer: boolean;
  productId: string;
  productTitle: string;
  productCategory: string;
  variant: string;
  quantity: number;
  unitPriceCents: number;
  discountCents: number;
  lineTotalCents: number;
  salesChannel: string;
  fulfillmentStatus: "fulfilled" | "partially_fulfilled" | "unfulfilled";
  returned: boolean;
  returnDate: string | null;
  returnReason: string | null;
  refundCents: number;
};

function flag(value: string, column: Column) {
  if (value === "true" || value === "false") return value === "true";
  throw new Error(`${column} must be true or false`);
}

function cents(value: string, column: Column) {
  // Split the decimal string before converting so no floating-point product is rounded.
  if (!/^\d+(?:\.\d{1,2})?$/.test(value)) throw new Error(`Invalid amount in ${column}`);
  const [whole, fraction = ""] = value.split(".");
  const amount = Number(whole + fraction.padEnd(2, "0"));
  if (!Number.isSafeInteger(amount)) throw new Error(`Amount too large in ${column}`);
  return amount;
}

function toLine(row: FieldMap): OrderLine {
  for (const key of columns) {
    if (!row[key] && !["variant", "return_date", "return_reason", "refund_amount"].includes(key)) {
      throw new Error(`${key} is required`);
    }
  }
  const status = row.fulfillment_status;
  if (status !== "fulfilled" && status !== "partially_fulfilled" && status !== "unfulfilled") {
    throw new Error("Unknown fulfillment_status");
  }

  const quantity = Number(row.quantity);
  if (!/^\d+$/.test(row.quantity) || !Number.isSafeInteger(quantity) || quantity < 1) {
    throw new Error("quantity must be a positive integer");
  }
  const unitPriceCents = cents(row.unit_price, "unit_price");
  const discountCents = cents(row.discount_amount, "discount_amount");
  const lineTotalCents = cents(row.line_total, "line_total");
  if (!Number.isSafeInteger(unitPriceCents * quantity) ||
      unitPriceCents * quantity - discountCents !== lineTotalCents) {
    throw new Error("line_total does not match quantity, unit_price and discount_amount");
  }

  if (!isIsoDate(row.order_date)) throw new Error("Invalid order_date");
  const returned = flag(row.returned, "returned");
  const refundCents = cents(row.refund_amount || "0", "refund_amount");
  if (returned && (!isIsoDate(row.return_date) || row.return_date < row.order_date)) {
    throw new Error("A return needs a valid return_date on or after the order date");
  }
  if (!returned && (row.return_date || row.return_reason)) {
    throw new Error("Return details conflict with returned=false");
  }

  return {
    orderId: row.order_id, lineItemId: row.line_item_id, orderDate: row.order_date,
    customerId: row.customer_id,
    isRepeatCustomer: flag(row.is_repeat_customer, "is_repeat_customer"),
    productId: row.product_id, productTitle: row.product_title,
    productCategory: row.product_category, variant: row.variant,
    quantity, unitPriceCents, discountCents, lineTotalCents,
    salesChannel: row.sales_channel, fulfillmentStatus: status, returned,
    returnDate: row.return_date || null,
    returnReason: row.return_reason || null,
    refundCents,
  };
}

/** Validate the header separately so a missing column cannot silently produce zeroes. */
export function parseOrders(csv: string): OrderLine[] {
  const [header, ...records] = parse(csv, { bom: true, skip_empty_lines: true, trim: true });
  if (!header || new Set(header).size !== header.length) {
    throw new Error("Missing or duplicate CSV headers");
  }
  const indexes = columns.map((name) => {
    const i = header.indexOf(name);
    if (i === -1) throw new Error(`Missing column ${name}`);
    return i;
  });

  const lineIds = new Set<string>();
  return records.map((record, index) => {
    const row = {} as FieldMap;
    columns.forEach((name, i) => { row[name] = record[indexes[i]].trim(); });
    try {
      const line = toLine(row);
      if (lineIds.has(line.lineItemId)) throw new Error("Duplicate line_item_id");
      lineIds.add(line.lineItemId);
      return line;
    } catch (error) {
      const reason = error instanceof Error ? error.message : "Invalid record";
      throw new Error(`CSV record ${index + 2}: ${reason}`);
    }
  });
}

// Run in Node.js only. Callers choose a trusted local file, never a browser-supplied path.
export function loadOrders(filePath: string): OrderLine[] {
  return parseOrders(readFileSync(filePath, "utf8"));
}
