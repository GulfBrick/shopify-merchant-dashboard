import { loadOrders } from "../src/lib/orders";
import { resolveDateRange } from "../src/lib/dates";
import {
  getNetSales,
  getProductSales,
  getReturns,
  getReturnRate,
  getRepeatCustomerRate,
} from "../src/lib/metrics";

const args = process.argv.slice(2);
const usePrivateFile = args[0] === "--private";
if (usePrivateFile) args.shift();
if (args.length !== 0 && args.length !== 2) {
  throw new Error("Usage: npm run demo -- [--private] [YYYY-MM-DD YYYY-MM-DD]");
}
const query = resolveDateRange(
  args.length === 2 ? { startDate: args[0], endDate: args[1] } : "this_month"
);
const file = usePrivateFile ? "data/private/orders.csv" : "data/sample.csv";
const rows = loadOrders(file);

const summary = {
  source: usePrivateFile ? "Private CSV" : "Fictional sample",
  ...query,
  netSales: getNetSales(rows, query),
  products: getProductSales(rows, query),
  returns: getReturns(rows, { ...query, groupBy: "reason" }),
  returnRate: getReturnRate(rows, query),
  repeatCustomerRate: getRepeatCustomerRate(rows, query),
};

console.log(JSON.stringify(summary, null, 2));
