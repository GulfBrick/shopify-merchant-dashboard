import { useId } from "react";

const arc = "M30 123 A95 95 0 0 1 220 123";
const ticks = Array.from({ length: 41 }, (_, i) => i);
const motion = `
  @media (prefers-reduced-motion: no-preference) {
    @keyframes kept-arc-in { from { stroke-dashoffset: 100; } }
    @keyframes kept-marker-in { from { transform: rotate(0deg); } }
    .kept-gauge .progress-arc { animation: kept-arc-in 1.12s cubic-bezier(.44,0,.16,1) both; }
    .kept-gauge .progress-tip { animation: kept-marker-in 1.12s cubic-bezier(.44,0,.16,1) both; }
  }
`;

export function KeptGauge({ kept, fulfilled }: { kept: number; fulfilled: number }) {
  const gradient = "kept-" + useId().replace(/[^a-z0-9]/gi, "");
  const available = fulfilled > 0 && kept >= 0 && kept <= fulfilled;
  const fraction = available ? kept / fulfilled : 0;
  const label = available ? Math.round(kept * 10000 / fulfilled) / 100 + "%" : "N/A";

  return (
    <svg className="kept-gauge" viewBox="0 0 250 136" width="100%" style={{ display: "block", height: "auto" }}
      role="img" aria-label={available ? label + " kept, " + kept + " of " + fulfilled + " fulfilled units" : "Share kept unavailable"}>
      <style>{motion}</style>
      <defs>
        <linearGradient id={gradient} gradientUnits="userSpaceOnUse" x1="30" x2="220" y1="0" y2="0">
          <stop stopColor="#68dfb0" />
          <stop offset=".52" stopColor="#a7f098" />
          <stop offset="1" stopColor="#d9fd72" />
        </linearGradient>
      </defs>
      <g stroke="#dcffef" strokeLinecap="round">
        {ticks.map(i => (
          <line key={i} x1="16" x2={i % 4 === 0 ? 6 : 11} y1="123" y2="123"
            transform={`rotate(${i * 4.5} 125 123)`} strokeWidth={i % 4 === 0 ? 2 : 1.25}
            opacity={fraction > 0 && i <= fraction * 40 ? .91 : .31} />
        ))}
      </g>
      <path d={arc} fill="none" stroke="#fff" strokeOpacity=".14" strokeWidth="14" strokeLinecap="round" />
      {available && (
        <g key={fraction}>
          {fraction > 0 && <path d={arc} className="progress-arc" pathLength="100" fill="none"
            stroke={`url(#${gradient})`} strokeWidth="14" strokeLinecap="round" strokeDasharray="100"
            style={{ strokeDashoffset: 100 * (1 - fraction) }} />}
          <g className="progress-tip" style={{ transformOrigin: "125px 123px", transform: `rotate(${180 * fraction}deg)` }}>
            <circle cx="30" cy="123" r="10" fill="#f8fff3" stroke="#004c3f" strokeWidth="2" />
            <circle cx="30" cy="123" r="4.5" fill="#075541" />
          </g>
        </g>
      )}
      <text x="125" y="118" fill="#fff" textAnchor="middle" fontWeight="620"
        fontSize={label.length > 5 ? 36 : 43} letterSpacing="-0.04em">{label}</text>
    </svg>
  );
}
