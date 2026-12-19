import type { Report } from "@/lib/report";
import { formatValue, productOutcomes } from "@/lib/display";

type Outcome = ReturnType<typeof productOutcomes>["rows"][number];

function Units({ row, scale }: { row: Outcome; scale: number }) {
  const pieces = [row.kept, row.returned, row.other];
  // One mark per unit on small orders. Keep a common linear scale on larger exports.
  const marks = scale <= 16;
  return <div className={marks ? "unit-strip" : "unit-strip continuous"} aria-hidden="true">
    {pieces.map((n, i) => n > 0 && <div key={i} className={["kept", "sent-back", "other"][i]}
      style={{ width: n / scale * 100 + "%" }}>
      {Array.from({ length: marks ? n : 1 }, (_, k) => <i key={k}
        style={{ animationDelay: (marks ? k + (i > 0 ? row.kept : 0) + (i > 1 ? row.returned : 0) : i) * 32 + "ms" }} />)}
    </div>)}
  </div>;
}

export function ProductOutcomes({ report }: { report: Report }) {
  const { rows, pair, scale } = productOutcomes(report);
  const hasOther = rows.some(row => row.other > 0);
  return <section className="outcomes" aria-label="Top products by revenue">
    <h2>What shoppers kept</h2>
    {rows.length === 0 ? <p className="no-data">No products ordered in this period.</p> : <>
      {pair && <p className="finding">Shoppers kept <strong>{pair.more.kept} of {pair.more.ordered}</strong> units of <strong>{pair.more.label}</strong> and <strong>{pair.less.kept} of {pair.less.ordered}</strong> units of <strong>{pair.less.label}</strong>.</p>}
      <div className="ledger-heading">
        <h3>{report.query.limit && rows.length === report.query.limit ? "Top " + rows.length + " by net sales" : "Products by net sales"}</h3>
        <div className="units-key"><span>Kept</span><span>Returned</span>{hasOther && <span>Other</span>}</div>
      </div>
      <ol className={hasOther ? "product-list has-other" : "product-list"}>
        {rows.map((row, index) => <li key={row.label} style={{ animationDelay: index * 55 + "ms" }}>
          <div className="product-title"><strong>{row.label}</strong><b>{formatValue(row.sales, "cents")}</b></div>
          <div className="product-tally">
            <Units row={row} scale={scale} />
            <p>{row.ordered} ordered <span>·</span> {row.kept} kept <span>·</span> {row.returned} returned{row.other > 0 && " · " + row.other + " other"}</p>
          </div>
        </li>)}
      </ol>
      <p className="basis">These counts follow the order date and include returns received later.{hasOther && " Other units are on lines that weren’t fully fulfilled."}</p>
    </>}
  </section>;
}
