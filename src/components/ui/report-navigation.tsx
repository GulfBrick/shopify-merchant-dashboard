import {
  Bookmark, ChartLine, CircleHelp, LayoutDashboard, ListOrdered, RotateCcw, UsersRound,
} from "lucide-react";

function Brand() {
  return <div className="brand">
    <svg width="32" height="34" viewBox="0 0 32 34" fill="none" aria-hidden="true">
      <path d="M9 12V9a7 7 0 0 1 14 0v3" stroke="currentColor" strokeWidth="3" />
      <path d="M3 10a2 2 0 0 1 2-2h22a2 2 0 0 1 2 2l2 18c.2 2-1 4-4 4H5c-3 0-4.2-2-4-4z" fill="currentColor"/>
      <path d="M8 24l5-6 5 3 6-8" stroke="#f1f7f0" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round"/>
    </svg>Merchant
  </div>;
}

const prompts = [
  { label: "Weekly sales", period: "Last 8 weeks", icon: ChartLine, ask: "Sales by week last 8 weeks" },
  { label: "Top 10 by revenue", period: "This month", icon: ListOrdered, ask: "Top 10 products by revenue this month" },
  { label: "Repeat buyers", period: "Monthly since May", icon: UsersRound, ask: "Repeat customer share by month since May" },
];

function QuickReports({ apparel, ask }: { apparel: boolean; ask: (q: string) => void }) {
  const returns = apparel
    ? { label: "Winter jacket returns", period: "Last week", ask: "Which winter jackets came back last week?", icon: RotateCcw }
    : { label: "Returns by product", period: "Last 30 days", ask: "Returns by product last 30 days", icon: RotateCcw };
  return <div className="starters" role="group" aria-label="Quick reports">
    {[returns, ...prompts].map((p,i) =>
      <button key={p.label} type="button" onClick={() => ask(p.ask)} aria-label={p.label + ", " + p.period}>
        <p.icon aria-hidden="true" /><span className="dock-name">{[apparel ? "Jackets" : "Returns","Sales","Top 10","Repeat"][i]}</span>
        <span className="dock-tip">{p.label}<small>{p.period}</small></span>
      </button>)}
  </div>;
}

type NavigationProps = {
  savedView: boolean;
  count: number;
  sourceLabel: string;
  change: (saved: boolean) => void;
  openHelp: () => void;
  apparel: boolean;
  ask: (q: string) => void;
};

export function ReportNavigation({ savedView, count, sourceLabel, change, openHelp, apparel, ask }: NavigationProps) {
  return <header className="masthead">
    <div className="bar-inner">
      <div className="identity"><Brand /><span>{sourceLabel}</span></div>
      <nav aria-label="Reports" data-saved={savedView}>
        <button aria-pressed={!savedView} onClick={() => change(false)}><LayoutDashboard />Dashboard</button>
        <button aria-pressed={savedView} onClick={() => change(true)}><Bookmark />Saved{count > 0 && <span key={count}>{count}</span>}</button>
      </nav>
      <div className="header-tools"><time dateTime="2025-10-27">Oct 27, 2025</time><button className="help" aria-label="About this dashboard" onClick={openHelp}><CircleHelp /></button></div>
    </div>
    <QuickReports apparel={apparel} ask={ask} />
  </header>;
}
