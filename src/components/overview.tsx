import { CalendarDays, ChevronDown } from "lucide-react";
import type { OverviewPeriod } from "@/lib/overview";
import type { Report } from "@/lib/report";
import { formatValue } from "@/lib/display";

export const titles = ["Net sales", "Units ordered", "Returns", "Return rate", "Repeat buyers"];
export function DatePicker({ periods, index, choose }: {
  periods: OverviewPeriod[]; index: number; choose: (i:number)=>void;
}) {
  return <label className="date-picker">
    <CalendarDays />{periods[index].label}<ChevronDown />
    <select aria-label="Overview date range" value={index} onChange={e => choose(Number(e.target.value))}>
      {periods.map((p,i) => <option key={p.label} value={i}>{p.label}</option>)}
    </select>
  </label>;
}

// Miniatures use the same observations as the main chart. No sample targets or extrapolation.
function MiniTrend({ trend, index, rate }: { trend: Report; index: number; rate: number | null }) {
  const values = trend.rows.map(r => r.value ?? 0);
  const min = Math.min(0, ...values);
  const max = Math.max(1, ...values);
  const y = (v: number) => 40 - 35 * (v - min) / (max - min);
  const step = 80 / values.length;
  if (index === 4 && rate === null) return null;
  return <svg aria-hidden="true" className="mini" viewBox="0 0 84 44">
    {index === 4 ? <g transform="rotate(-90 60 22)" fill="none" strokeWidth="6">
        <circle cx="60" cy="22" r="17" stroke="currentColor" opacity=".14" />
        <circle className="arc" cx="60" cy="22" r="17" stroke="currentColor" pathLength="100"
          strokeDasharray={rate + " 100"} />
      </g> : index === 0 ? <polyline className="trace" fill="none" strokeWidth="2.7" stroke="currentColor"
        strokeLinejoin="round" strokeLinecap="round" points={values.map((v,i) => (2+80*i/Math.max(1,values.length-1))+","+y(v)).join(" ")} />
      : values.map((v,i) => <rect key={i} x={2+i*step} y={y(v)} width={step * .7} height={Math.max(0,40-y(v))}
          rx={step * .22} fill="currentColor" style={{ animationDelay: i*18+"ms" }} />)}
  </svg>;
}

export function Figures({ period, selected, choose }: {
  period: OverviewPeriod; selected: number; choose: (index: number) => void;
}) {
  const notes = period.metrics.map(({total}, i) => {
    const row = total.rows[0];
    if (i === 0) return "After discounts and refunds";
    if (i === 1) return "All order statuses";
    if (i === 2) return formatValue(row.refundCents ?? 0,"cents") + " refunded";
    return row.totalCustomers ? row.repeatCustomers + " of " + row.totalCustomers + " buyers" : "No buyers";
  });
  return <div className="metrics" role="group" aria-label="Choose a metric to explore">
    {[0, 1, 2, 4].map((i, slot) => {
      const {total,trend} = period.metrics[i];
      const value = total.rows[0]?.value ?? null;
      return <button key={i} type="button" className="kpi" aria-pressed={selected === i}
        aria-controls="metric-trend" onClick={() => choose(i)} style={{animationDelay: slot*60+"ms"}}>
        <span>{titles[i]}</span>
        <span className="figure-main">
          <strong key={period.label + value}>{formatValue(value,total.unit)}</strong>
          <MiniTrend key={JSON.stringify(trend.rows.map(r=>r.value))} index={i} trend={trend} rate={value} />
        </span>
        <small>{notes[i]}</small>
      </button>;
    })}
  </div>;
}

const colors = ["#004c3f","#008060","#6b9f32","#8b6736","#56787c","#695a90"];
export function ReturnReasons({report}: {report: Report}) {
  const total = report.rows.reduce((n,r) => n + (r.unitsReturned ?? 0),0);
  return <section className="reasons">
    <h2>Why items came back</h2>
    <p>Returns received during this period</p>
    {!total ? <p className="no-data">No returns received.</p> : <>
      <div className="donut">
        <svg viewBox="0 0 120 120" aria-hidden="true">
          {report.rows.map((r,i) => {
            const units = r.unitsReturned ?? 0;
            const start = report.rows.slice(0,i).reduce((s,row)=>s+(row.unitsReturned ?? 0),0);
            return <circle key={r.label} cx="60" cy="60" r="51" pathLength="100" fill="none" strokeWidth="14"
              transform="rotate(-90 60 60)" stroke={colors[i % colors.length]}
              strokeDasharray={100 * units / total + " 100"} strokeDashoffset={-100*start/total} />;
          })}
        </svg>
        <div><strong>{total}</strong>{total === 1 ? "unit" : "units"}</div>
      </div>
      <ul>{report.rows.map((r,i) =>
        <li key={r.label}><i style={{background:colors[i % colors.length]}} /><span>{r.label}</span>
          <strong>{r.unitsReturned}</strong><span>{formatValue(r.unitsReturned! * 100 / total,"percent")}</span></li>)}</ul>
    </>}
  </section>;
}
