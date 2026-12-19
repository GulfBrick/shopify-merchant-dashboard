import type { Report } from "@/lib/report";
import { formatValue } from "@/lib/display";
import { Comparison } from "./plots";

// Only call for a single grouped return count. Rate rows have different denominators.
export function ReturnsBreakdown({ report }: { report: Report }) {
  const count = report.rows.reduce((sum, row) => sum + (row.unitsReturned ?? row.value ?? 0), 0);
  const complete = report.rows.every(row => row.refundCents != null);
  const refunds = report.rows.reduce((sum, row) => sum + (row.refundCents ?? 0), 0);
  return <div className="returns-breakdown">
    <div className="return-totals">
      <div><strong>{formatValue(count, "units")}</strong>
        <span>{count === 1 ? "unit returned" : "units returned"}{report.query.limit ? " in this ranking" : ""}</span>
      </div>
      {complete && <p>{formatValue(refunds, "cents")} refunded</p>}
    </div>
    <Comparison report={report} />
  </div>;
}
