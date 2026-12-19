"use client";

import { useState } from "react";
import { formatValue } from "@/lib/display";
import type { Report } from "@/lib/report";
import { dateLabel, rowDate } from "../plots";

const style = `
.period-bars {
  container-type: inline-size;
  padding: 46px 4px 27px 0;
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  color: #48655b;
}
.period-bars .pb-plot { position: relative; height: 166px; margin-left: 44px; isolation: isolate; }
.period-bars .pb-rule {
  position: absolute; inset-inline: 0; border-top: 1px dashed #12483427;
}
.period-bars .pb-origin { border-top: 1px solid #1248344d; }
.period-bars .pb-rule span {
  position: absolute; right: calc(100% + 7px); top: 0; transform: translateY(-50%);
  white-space: nowrap;
}
.period-bars .pb-columns { position: absolute; inset: 0; display: flex; }
.period-bars .pb-column {
  display: block; position: relative; flex: 1; min-width: 0; height: 100%;
  padding: 0; border: none; border-radius: 9px; background: transparent; color: inherit;
}
.period-bars .pb-column:focus-visible { outline: 2px solid #00684d; outline-offset: -1px; }
.period-bars .pb-column i {
  position: absolute; left: 50%; translate: -50% 0;
  width: min(64%, 31px); border-radius: 50px; transform-origin: center bottom;
  background: repeating-linear-gradient(-45deg,#87ceae 0 2px,#d7f2e4 2px 5px);
}
.period-bars .pb-column .pb-loss { transform-origin: center top; background: repeating-linear-gradient(-45deg,#d78e69 0 2px,#ffe4d6 2px 5px); }
.period-bars .pb-column[data-active=true] i { background: #008060; }
.period-bars .pb-column[data-active=true] i.pb-loss { background: #aa421b; }
.period-bars .pb-column[data-active=true] i::before {
  content: ""; position: absolute; width: min(50%,9px); aspect-ratio: 1;
  left: 50%; top: min(7px,20%); translate: -50% 0; border-radius: 50%;
  background: white; box-shadow: 0 0 0 3px #ffffff36;
}
.period-bars .pb-column[data-active=true] i.pb-loss::before { top: auto; bottom: min(7px,20%); }
.period-bars .pb-column i { overflow: hidden; }
.period-bars .pb-column .pb-empty {
  position: absolute; left: 50%; translate: -50% 50%; width: min(60%, 9px);
  background: #688c7e; height: 2px; border-radius: 3px;
}
.period-bars .pb-column .pb-gap { background: white; height: 6px; width: min(60%,6px); border: 1px solid #60786f; }
.period-bars .pb-marker {
  position: absolute; bottom: -4px; left: 0; top: -3px; border-radius: 9px;
  background: #0080600e; pointer-events: none;
}
.period-bars .pb-date {
  position: absolute; bottom: -25px; left: 50%; translate: -50% 0;
  white-space: nowrap; line-height: 16px;
}
.period-bars .pb-column:last-child .pb-date { left: auto; right: 0; translate: 0; }
.period-bars .pb-column:first-child .pb-date { left: 0; translate: 0; }
.period-bars .pb-column[data-active=true] .pb-date { color: #004c3f; font-weight: 700; }
.period-bars .pb-narrow { display: none; }
.period-bars .pb-value {
  --box: min(143px,100%);
  position: absolute; pointer-events: none; z-index: 1; text-align: center;
  left: clamp(0px,calc(var(--anchor) - var(--box) / 2),calc(100% - var(--box)));
  width: var(--box); padding: 6px 5px; border-radius: 11px;
  background: #003f33; color: white; box-shadow: 0 6px 12px #003f331a;
  display: grid; gap: 2px; line-height: 1.2;
}
.period-bars .pb-value small { color: #e0f5e9; font-size: 10.5px; }
.period-bars .pb-value strong { font-size: 13px; font-weight: 650; }
@container (max-width: 490px) {
  .period-bars .pb-wide { display: none; }
  .period-bars .pb-narrow { display: block; }
  .period-bars .pb-plot { margin-left: 39px; }
}
@media (prefers-reduced-motion: no-preference) {
  .period-bars .pb-column i { animation: period-rise .76s cubic-bezier(.19,.85,.25,1) backwards; }
  .period-bars .pb-marker { transition: transform .32s cubic-bezier(.22,.85,.26,1); }
  .period-bars .pb-value { transition: left .28s ease-out, bottom .28s ease-out; animation: period-in .38s ease-out .3s backwards; }
}
@keyframes period-rise { from { transform: scaleY(0); } }
@keyframes period-in { from { opacity: 0; transform: translateY(6px); } }`;

function axis(rows: Report["rows"], unit: Report["unit"]) {
  const values = rows.map(r => r.value ?? 0);
  const low = Math.min(0, ...values);
  const high = unit === "percent" ? 100 : Math.max(0, ...values);
  const rough = Math.max(1, (high - low) / 4);
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map(n => n * magnitude)
    .find(n => n >= rough && Number.isInteger(n)) ?? magnitude * 10;
  const first = Math.floor(low / step);
  const last = Math.ceil(high / step) || (low === 0 ? 1 : 0);
  const ticks = Array.from({ length: last - first + 1 }, (_, i) => (first + i) * step);
  const position = (n: number) => 100 * (n / step - first) / (last - first);
  return { ticks, position };
}

const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
function tick(value: number, unit: Report["unit"]) {
  if (unit === "percent") return value + "%";
  if (unit === "units") return compact.format(value);
  return "$" + (Math.abs(value) >= 100000 ? compact.format(value / 100) : value / 100);
}

function labels(count: number, max: number) {
  const length = Math.min(max, count);
  return new Set(Array.from({ length }, (_, i) => Math.round(i * (count - 1) / Math.max(1, length - 1))));
}

export function PeriodBars({ report }: { report: Report }) {
  const { rows, unit } = report;
  const [pin, setPin] = useState<number>();
  const [hover, setHover] = useState<number>();
  if (!rows.length) return <p className="no-data">No periods available.</p>;

  const end = rows.length - 1;
  const selected = Math.min(pin ?? end, end);
  const active = Math.min(hover ?? selected, end);
  const { ticks, position } = axis(rows, unit);
  const baseline = position(0);
  const narrow = labels(rows.length, 4);
  const wide = labels(rows.length, 8);
  const current = rows[active];
  const value = (n: number | null) => formatValue(n, unit) +
    (unit === "units" && n !== null ? n === 1 ? " unit" : " units" : "");

  return <div className="period-bars" data-chart="bar">
    <style>{style}</style>
    <div className="pb-plot">
      {ticks.map(n => <div key={n} className={n ? "pb-rule" : "pb-rule pb-origin"}
        style={{ bottom: position(n) + "%" }} aria-hidden="true"><span>{tick(n, unit)}</span></div>)}
      <div className="pb-marker" style={{ width: 100 / rows.length + "%", transform: "translateX(" + active * 100 + "%)" }} />
      <div className="pb-columns" role="group" aria-label="Select a period. Use the left and right arrow keys to compare."
        onPointerLeave={() => setHover(undefined)}>
        {rows.map((row, i) => {
          const n = row.value ?? 0;
          const coord = position(n);
          return <button type="button" className="pb-column" key={row.label}
            aria-label={rowDate(row) + ", " + value(row.value)} aria-pressed={selected === i}
            data-active={i === active} tabIndex={i === selected ? 0 : -1}
            onPointerEnter={event => { if (event.pointerType === "mouse") setHover(i); }}
            onClick={() => { setPin(i); setHover(undefined); }}
            onKeyDown={event => {
              const next = event.key === "ArrowRight" ? i + 1 : event.key === "ArrowLeft" ? i - 1
                : event.key === "Home" ? 0 : event.key === "End" ? end : undefined;
              if (next === undefined) return;
              event.preventDefault();
              if (next < 0 || next > end) return;
              setHover(undefined);
              setPin(next);
              const target = event.currentTarget.parentElement?.children[next];
              if (target instanceof HTMLElement) target.focus();
            }}>
            {n !== 0 ? <i className={n < 0 ? "pb-loss" : ""} style={{
              height: Math.abs(coord - baseline) + "%", bottom: Math.min(coord, baseline) + "%",
              animationDelay: i * Math.min(52, 450 / rows.length) + "ms",
            }} /> : <span className={row.value === null ? "pb-empty pb-gap" : "pb-empty"} style={{ bottom: baseline + "%" }} />}
            {wide.has(i) && <span className="pb-date pb-wide">{dateLabel(row.label)}</span>}
            {narrow.has(i) && <span className="pb-date pb-narrow">{dateLabel(row.label)}</span>}
          </button>;
        })}
      </div>
      <div className="pb-value" aria-hidden="true" style={{
        "--anchor": ((active + .5) * 100 / rows.length) + "%",
        bottom: "calc(" + Math.min(94, Math.max(baseline, position(current.value ?? 0))) + "% + 9px)",
      } as React.CSSProperties}>
        <small>{rowDate(current)}</small><strong>{value(current.value)}</strong>
      </div>
    </div>
  </div>;
}
