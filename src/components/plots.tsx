"use client";

import {
  CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import type { Report, ReportRow } from "@/lib/report";
import { barScale, formatRange, formatValue, groupLabel } from "@/lib/display";

const colors = ["#08795d", "#4167bb", "#b85417", "#8c4b92", "#457680", "#b33760", "#776613"];
const short = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const month = new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "UTC" });
const units = { units: "Units", cents: "USD", percent: "Percent", buyers: "Buyers" };

export function dateLabel(value: string) {
  if (/^\d{4}-\d\d$/.test(value)) return month.format(new Date(value + "-01"));
  if (/^\d{4}-\d\d-\d\d$/.test(value)) return short.format(new Date(value));
  return value;
}

export function rowDate(row: ReportRow) {
  return row.startDate && row.endDate ? formatRange({ startDate: row.startDate, endDate: row.endDate }) : row.label;
}

function tick(n: number, unit: Report["unit"]) {
  if (unit !== "cents") return formatValue(n, unit);
  return (n / 100).toLocaleString("en-US", {
    style: "currency", currency: "USD", minimumFractionDigits: 0, maximumFractionDigits: 2,
  });
}

export function Trend({ report }: { report: Report }) {
  const labels = [...new Set(report.rows.map(row => row.label))];
  const series = [...new Set(report.rows.map(row => row.series ?? ""))];
  const data = labels.map(label => {
    const rows = report.rows.filter(r => r.label === label);
    const values = series.map(name => rows.find(r => (r.series ?? "") === name)?.value ?? null);
    return { label, period: rowDate(rows[0]), values };
  });
  const single = series.length === 1;
  const asPercent = report.unit === "percent";
  const hasGaps = report.rows.some(r => r.value === null);
  return <div className="trend" data-chart="line">
    {series[0] && <div className="series-key">{series.map((name, i) =>
      <span key={name}><i style={{ background: colors[i % colors.length] }} />{name}</span>)}</div>}
    <div className="plot" role="group" aria-label={`Time series in ${units[report.unit]}. Use the arrow keys to inspect values.`}>
      <ResponsiveContainer width="100%" height="100%" minWidth={0} initialDimension={{ width: 700, height: 252 }}>
        <ComposedChart data={data} margin={{ top: 10, right: 16, bottom: 4, left: 0 }} accessibilityLayer>
          <CartesianGrid vertical={false} stroke="var(--rule)" strokeDasharray="4 4" />
          <XAxis dataKey="label" tickFormatter={dateLabel} tickLine={false} axisLine={false}
            tickMargin={12} tick={{ fill: "var(--muted)", fontSize: 12 }} minTickGap={18} height={34}
            interval="preserveStartEnd" padding={{ left: 12, right: 14 }} />
          <YAxis width="auto" tickLine={false} axisLine={false} tickMargin={10}
            tick={{ fill: "var(--muted)", fontSize: 12 }} tickCount={5}
            domain={asPercent ? [0, 100] : [0, "auto"]} allowDecimals={false}
            tickFormatter={n => tick(n, report.unit)} />
          <Tooltip cursor={{ stroke: "#498373", strokeDasharray: "4 3" }} filterNull={false}
            isAnimationActive={false} content={({active, label}) => {
              const point = data.find(d => d.label === label);
              if (!active || !point) return null;
              return <div className="chart-tip">
                <strong>{point.period}</strong>
                {series.map((name, i) => <div key={name}>
                  {name || units[report.unit]} <b>{formatValue(point.values[i], report.unit)}</b>
                </div>)}
              </div>;
            }} />
          {series.map((name, i) => <Line key={name} dataKey={`values[${i}]`} type="linear"
            stroke={single ? "var(--line, #08795d)" : colors[i % colors.length]} name={name || units[report.unit]} strokeWidth={single ? 3 : 2.15}
            isAnimationActive={false} connectNulls={false} strokeLinejoin="round"
            dot={labels.length <= 14 || hasGaps ? { r: 3.6, strokeWidth: 2, fill: "var(--point, white)" } : false}
            activeDot={{ r: 5, stroke: "white", strokeWidth: 2 }} />)}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
    {hasGaps && <p className="quiet">Gaps indicate periods without qualifying purchases.</p>}
  </div>;
}

export function Comparison({ report }: { report: Report }) {
  const scale = barScale(report);
  return <div className="comparison" data-chart="bar">
    <div className="bar-legend"><span>{groupLabel(report.query.groupBy)}</span><span>{units[report.unit]}</span></div>
    <ol>
      {report.rows.map((row, i) => {
        const { left, width } = scale.position(row.value);
        const tip = row.refundCents !== undefined ? formatValue(row.refundCents, "cents") + " refunded"
          : row.unitsOrdered !== undefined ? row.unitsOrdered + " ordered · " + row.netUnitsSold + " kept"
          : row.unitsFulfilled !== undefined ? row.unitsReturned + " of " + row.unitsFulfilled + " units"
          : row.totalCustomers !== undefined ? (row.repeatCustomers ?? row.value) + " of " + row.totalCustomers + " buyers"
          : formatValue(row.value, report.unit);
        return <li key={i} tabIndex={0} aria-label={row.label + ", " + formatValue(row.value, report.unit) + ", " + tip}>
          <span>{row.label}{report.metric === "getReturns" && row.refundCents != null && <small className="refund">{tip}</small>}</span>
          <div className="bar-track">
            <div className={(row.value ?? 0) < 0 ? "negative" : ""} style={{left: left + "%", width: width + "%", animationDelay: Math.min(i, 6) * 60 + "ms"}} />
            {scale.zero > 0 && <i style={{left: scale.zero + "%"}} />}
          </div>
          <b>{formatValue(row.value, report.unit)}</b>
          {report.metric !== "getReturns" && <span className="bar-tip" role="tooltip">{tip}</span>}
        </li>;
      })}
    </ol>
  </div>;
}
