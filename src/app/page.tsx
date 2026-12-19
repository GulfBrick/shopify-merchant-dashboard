import { Suspense } from "react";
import { connection } from "next/server";
import { storeOrders, storeSource } from "@/lib/store-source";
import { buildOverview } from "@/lib/overview";
import { Dashboard } from "@/components/dashboard";

async function Store() {
  // Only read this server's configured export at request time. Never embed it in the build.
  await connection();
  const source = storeSource();
  if (!source) {
    return <main className="setup">Order source unavailable. Check the server settings.</main>;
  }
  let periods;
  try {
    const orders = storeOrders(source);
    periods = buildOverview(orders, source === "apparel");
  } catch {
    return <main className="setup"><h1>Order history unavailable</h1>
      <p>Check the order file and its column headers, then reload this page.</p></main>;
  }
  return <Dashboard source={source} periods={periods} />;
}

export default function Home() {
  return <Suspense fallback={<main className="setup" role="status">Loading store analytics…</main>}>
    <Store />
  </Suspense>;
}
