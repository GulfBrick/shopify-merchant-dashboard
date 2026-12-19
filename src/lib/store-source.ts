import { loadOrders } from "./orders";

export type StoreSource = "sample" | "apparel" | "private";
type Settings = {
  ORDERS_SOURCE?: string;
  NODE_ENV?: string;
  VERCEL?: string;
  VERCEL_ENV?: string;
};

// Share a single gate across the server-rendered page and POST route. Fail closed
// on a private production configuration, even if the file was copied by mistake.
export function storeSource(env: Settings = process.env): StoreSource | null {
  const source = env.ORDERS_SOURCE ?? "sample";
  if (source === "sample" || source === "apparel") return source;
  if (source === "private" && env.NODE_ENV === "development" &&
      !env.VERCEL && !env.VERCEL_ENV) return source;
  return null;
}

export function storeOrders(source: StoreSource) {
  if (source !== storeSource()) throw new Error("Order source is unavailable.");
  switch (source) {
    case "sample": return loadOrders("data/sample.csv");
    case "apparel": return loadOrders("data/apparel-demo.csv");
    case "private": return loadOrders("data/private/orders.csv");
  }
}
