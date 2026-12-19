import type { MetricName, ReportQuery } from "../src/lib/report";

// Exercise the original five sample reports on a local server.
// The assertions are independent of the implementation and never load the server key.
const october = { startDate: "2025-10-01", endDate: "2025-10-27" };
export const sampleCases: [string, MetricName, ReportQuery, number[]][] = [
  ["sales by week last 8 weeks", "getNetSales",
    { startDate: "2025-09-01", endDate: "2025-10-26", interval: "week" }, [0, 0, 0, 0, 3900, 0, 0, 4800]],
  ["top 10 products by revenue Oct 1 to Oct 15", "getProductSales",
    { ...october, endDate: "2025-10-15", rankBy: "netSalesCents", limit: 10 }, [3600, 300]],
  ["returns by category this month", "getReturns", { ...october, groupBy: "category" }, [2]],
  ["return rate this month", "getReturnRate", october, [25]],
  ["repeat customer share by month since September", "getRepeatCustomerRate",
    { ...october, startDate: "2025-09-01", interval: "month" }, [0, 66.67]],
];
