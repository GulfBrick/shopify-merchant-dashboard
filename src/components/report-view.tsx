"use client";

import { useState } from "react";
import { Bookmark, ChartNoAxesCombined, Table2, ChartNoAxesColumn, CircleAlert } from "lucide-react";
import { displayKind, formatRange, formatValue, groupLabel, reportTitle } from "@/lib/display";
import type { Report } from "@/lib/report";
import { Comparison, rowDate, Trend } from "./plots";
import { ReturnsBreakdown } from "./returns-breakdown";

export function DataTable({ report }: { report: Report }) {
  const ranking = report.metric === "getProductSales" && !report.query.interval;
  const split = report.rows.some(row => row.series);
  const first = report.query.interval ? "Period" : groupLabel(report.query.groupBy);
  const label = report.metric === "getReturns" ? "Returned units"
    : report.unit === "buyers" ? "Buyers"
    : report.unit === "percent" ? "Rate" : report.unit === "cents" ? "Net sales" : "Units";
  return <div className="table-wrap" data-chart="table" role="region" aria-label={reportTitle(report)} tabIndex={0}>
    <table className={ranking ? "ranking" : "details"}>
      <thead><tr>
        {ranking && <th scope="col">Rank</th>}
        <th scope="col">{first[0].toUpperCase() + first.slice(1)}</th>
        {split && <th scope="col">Series</th>}
        {ranking ? <><th scope="col">Units ordered</th><th scope="col">Units kept</th><th scope="col">Net sales</th></>
          : <><th scope="col">{label}</th>
              {report.metric === "getReturns" && <th scope="col">Refunds</th>}
              {report.unit === "percent" && <th scope="col">Count</th>}</>}
      </tr></thead>
      <tbody>{report.rows.map((r, i) => <tr key={i}>
        {ranking && <td className="rank">{i + 1}</td>}
        <th scope="row">{rowDate(r)}</th>
        {split && <td>{r.series}</td>}
        {ranking ? <><td><span aria-hidden="true">Ordered</span>{r.unitsOrdered}</td>
              <td><span aria-hidden="true">Kept</span>{r.netUnitsSold}</td>
              <td><span aria-hidden="true">Net sales</span>{formatValue(r.netSalesCents ?? null,"cents")}</td></>
          : <><td>{formatValue(r.value, report.unit)}</td>
              {report.metric === "getReturns" && <td>{formatValue(r.refundCents ?? null,"cents")}</td>}
              {report.unit === "percent" && <td>{r.unitsReturned ?? r.repeatCustomers} / {r.unitsFulfilled ?? r.totalCustomers}</td>}</>}
      </tr>)}</tbody>
    </table>
  </div>;
}

export function NumberCard({ report }: { report: Report }) {
  const [row] = report.rows;
  let note = "";
  if (row.totalCustomers === 0 && row.value === null) note = "0 buyers matched these filters. A repeat rate is unavailable.";
  else if (row.value === null) note = "No qualifying purchases in this period.";
  else if (report.unit === "buyers") note = `Based on distinct orders from ${row.totalCustomers} ${row.totalCustomers === 1 ? "buyer" : "buyers"} in this period.`;
  else if (row.totalCustomers !== undefined) note = `${row.repeatCustomers} of ${row.totalCustomers} buyers were repeat customers.`;
  else if (row.unitsFulfilled !== undefined) note = `${row.unitsReturned} of ${row.unitsFulfilled} fulfilled units came back.`;
  else if (row.refundCents !== undefined) note = `${formatValue(row.refundCents, "cents")} in refunds.`;
  else if (row.netSalesCents !== undefined) note = "After discounts and recorded refunds.";
  return <div className="number-result" data-chart="number">
    <strong>{formatValue(row.value,report.unit)}</strong><p>{note}</p>
  </div>;
}

export function ViewSwitch({ table, onChange }: { table: boolean; onChange: (v: boolean) => void }) {
  return <div className="view-switch" data-table={table} role="group" aria-label="Report display">
    <button type="button" aria-label="Chart view" title="Chart view" aria-pressed={!table} onClick={() => onChange(false)}><ChartNoAxesCombined /><span>Chart</span></button>
    <button type="button" aria-label="Table view" title="Table view" aria-pressed={table} onClick={() => onChange(true)}><Table2 /><span>Table</span></button>
  </div>;
}

export function AnswerReport({ report, saved, toggle }: { report: Report; saved: boolean; toggle: () => void }) {
  const [table, setTable] = useState(false);
  const kind = displayKind(report);
  const empty = kind === "empty";
  const { category, categories, salesChannel } = report.query;
  const context = [category, categories?.join(" or "), salesChannel, report.metric === "getReturns" ? "Return dates" : "Order dates"]
    .filter(Boolean).join(" · ");
  const noRates = report.unit === "percent" && report.rows.every(r => r.value === null);
  return <>
    <div className="report-heading">
      <div><h3>{reportTitle(report)}</h3><p>{context} · <span className="report-period">{formatRange(report.query)}</span></p></div>
      <div className="report-actions">
        {(kind === "bar" || kind === "line") && !noRates && <ViewSwitch table={table} onChange={setTable} />}
        {!empty && <button className="icon-button" aria-pressed={saved} aria-label={saved ? "Unsave report" : "Save report"}
          title={saved ? "Unsave report" : "Save for this session"} onClick={toggle}>
          <Bookmark fill={saved ? "currentColor" : "none"} />
        </button>}
      </div>
    </div>
    {empty || (noRates && kind !== "number") ?
      <div className="no-data" data-chart="empty"><ChartNoAxesColumn />{empty ? "No matching records. Try another date range or product." : "No qualifying purchases for this rate."}</div>
      : table || kind === "table" ? <DataTable report={report} />
      : kind === "line" ? <Trend report={report} />
      : kind === "bar" && report.metric === "getReturns" ? <ReturnsBreakdown report={report} />
      : kind === "bar" ? <Comparison report={report} />
      : <NumberCard report={report} />}
  </>;
}

export function PendingChart({ period, cancel }: { period?: string; cancel: () => void }) {
  return <div className="pending" data-testid="chart-skeleton" aria-busy="true">
    <div className="waiting"><span role="status"><span className="status-dot" />Preparing chart{period && " · " + period}</span>
      <button className="text-action" onClick={cancel}>Cancel</button></div>
    <div aria-hidden="true" className="skeleton-plot">
      {[42, 65, 37, 53, 87, 66, 49, 73, 62, 93, 78, 58].map((height, i) => <span key={i} style={{height: height + "%"}} />)}
    </div>
  </div>;
}

export function StatusMessage({ message, error, retry }: { message: string; error: boolean; retry: (canRetry: boolean) => void }) {
  const canRetry = error || message === "Request cancelled." || /retry|try again/i.test(message);
  return <div className="stream-message" role={error ? "alert" : "status"}>
    <CircleAlert /><p>{message}</p><button className="text-action" onClick={() => retry(canRetry)}>{canRetry ? "Try again" : "Edit question"}</button>
  </div>;
}
