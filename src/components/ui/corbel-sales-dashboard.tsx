"use client";

import { useRef, useState } from "react";
import { ChartColumn, ChartLine, Download, Table2 } from "lucide-react";
import type { OverviewPeriod } from "@/lib/overview";
import { formatRange, formatValue } from "@/lib/display";
import { DatePicker, Figures, ReturnReasons, titles } from "../overview";
import { Trend } from "../plots";
import { DataTable } from "../report-view";
import { ProductOutcomes } from "./product-outcomes";
import { KeptGauge } from "./kept-gauge";
import { PeriodBars } from "./period-bars";

const scopes = { all: "All channels", online: "Online Store", store: "Point of Sale" };
const modes = { bars: ChartColumn, line: ChartLine, table: Table2 };
const labels = { bars: "Bar chart", line: "Line chart", table: "Table view" };
const cadence = { day: "Daily", week: "Weekly", month: "Monthly" };
export type DashboardView = { date: number; scope: keyof typeof scopes; index: number; mode: keyof typeof modes };

function ExportSummary({ period, scope }: {period: OverviewPeriod; scope: DashboardView["scope"]}) {
  const [error, setError] = useState(false);
  function download() {
    setError(false);
    // The CSV contains only fixed labels, ISO dates and five numeric aggregates.
    const rows = period.metrics.map(({total}, i) => [
      scopes[scope], period.range.startDate, period.range.endDate, titles[i],
      total.unit === "cents" ? "USD" : total.unit,
      total.rows[0].value === null ? "N/A" : total.unit === "cents" ? (total.rows[0].value/100).toFixed(2) : total.rows[0].value,
    ].join(","));
    try {
      const body = ["Channel,Start,End,Metric,Unit,Value", ...rows].join("\r\n");
      const url = URL.createObjectURL(new Blob([body], { type: "text/csv;charset=utf-8" }));
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "sales-" + scope + "-" + period.range.startDate + "-" + period.range.endDate + ".csv";
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch { setError(true); }
  }
  return <>
    <button className="export" title="Download the five totals as CSV" onClick={download}><Download />Export</button>
    {error && <span role="alert">Couldn’t prepare the CSV.</span>}
  </>;
}

export function SalesDashboard({ periods, view, onChange }: {
  periods: OverviewPeriod[]; view: DashboardView; onChange: (next: DashboardView) => void;
}) {
  const {date, scope, index, mode} = view;
  const parent = periods[date];
  const period = scope === "all" ? parent : parent.channels![scope];
  const {trend, total} = period.metrics[index];
  const rate = period.metrics[3].total.rows[0];
  const fulfilled = rate.unitsFulfilled ?? 0;
  const returned = rate.unitsReturned ?? 0;
  const kept = fulfilled - returned;
  const key = scope + period.label;
  const panel = useRef<HTMLElement>(null);
  function choose(i: number) {
    onChange({ ...view, index: i });
    if (window.matchMedia("(max-width: 840px)").matches) {
      panel.current?.scrollIntoView({ block: "nearest", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
    }
  }

  return <section className="overview" aria-label="Store overview">
    <div className="overview-toolbar">
      <div className="scope-tabs" role="group" aria-label="Sales channel">
        {(Object.keys(scopes) as DashboardView["scope"][]).map(id =>
          <button key={id} aria-pressed={scope === id} onClick={() => onChange({...view, scope:id})}>{scopes[id]}</button>)}
      </div>
      <span className="chosen-range">{formatRange(period.range)}</span>
      <div className="period-actions">
        <DatePicker periods={periods} index={date} choose={d => onChange({...view,date:d})} />
        <ExportSummary period={period} scope={scope} />
      </div>
    </div>
    <Figures period={period} selected={index} choose={choose} />
    <div className="report-grid">
      <section className="gauge-panel">
        <h2>Share of units kept</h2>
        <div className="dial"><KeptGauge key={key} kept={kept} fulfilled={fulfilled} /></div>
        <p>{fulfilled ? <><b>{kept} of {fulfilled}</b> fulfilled units ordered in this period stayed with buyers.</> : "No fulfilled units in this period."}</p>
        <button className="rate-control" aria-pressed={index===3} aria-controls="metric-trend" onClick={() => choose(3)}>
          <span>Return rate</span><strong>{formatValue(rate.value,"percent")}</strong><ChartLine />
        </button>
      </section>
      <section ref={panel} className="overview-detail" id="metric-trend" aria-label="Metric trend">
        <div className="report-heading">
          <div className="trend-title">
            <h2>{titles[index]}</h2>
            <p>{cadence[trend.query.interval!]} · {index===2 ? "Return dates" : "Order dates"}</p>
          </div>
          <div className="trend-switch" role="group" aria-label="Trend display">
            {(Object.keys(modes) as DashboardView["mode"][]).map(id => {
              const Icon = modes[id];
              return <button key={id} title={labels[id]} aria-label={labels[id]} aria-pressed={mode===id}
                onClick={() => onChange({...view, mode:id})}><Icon /></button>;
            })}
          </div>
        </div>
        {mode === "table" ? <DataTable report={trend} /> : total.rows[0].value === null
          ? <p className="no-data">No qualifying purchases in this period.</p>
          : mode === "line" ? <Trend key={key + index} report={trend} />
          : <PeriodBars key={key + index} report={trend} />}
      </section>
      <ProductOutcomes key={key} report={period.products} />
      <ReturnReasons key={"reasons"+key} report={period.reasons} />
    </div>
  </section>;
}
