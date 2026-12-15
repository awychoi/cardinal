import { brandMarkFor } from "../../../brand/logos";
import { formatMoney } from "../../../lib/formatting";
import { estimatedCardBodyHeight, heightRowCapacity } from "../overviewLayout";
import type { OverviewCardViewProps } from "./types";
import { useMeasuredHeight } from "./useMeasuredHeight";

/**
 * The plain-language summary. Its height sets how many observations fit;
 * the top-category signal drops away only when the card cannot hold it.
 */
export function SummaryCard({ context, size }: OverviewCardViewProps) {
  const { mode, readItems, topSignal, onEditOverview } = context;
  const [rootRef, height] = useMeasuredHeight<HTMLElement>(estimatedCardBodyHeight(size.rows));
  const itemCount = Math.min(readItems.length, heightRowCapacity(height, 200, 58, 1));
  const visibleItems = readItems.slice(0, itemCount);
  const short = size.heightClass === "short";
  const showSignal = !short;
  const showFoot = !short;

  return (
    <aside className="quick-read" aria-labelledby="quick-read-title" ref={rootRef}>
      <div className="quick-read-head">
        <span className="quick-read-mark" aria-hidden="true">
          <img src={brandMarkFor(mode)} alt="" draggable={false} />
        </span>
        <div>
          <h2 id="quick-read-title">Summary</h2>
          <p>Based on balances and posted activity</p>
        </div>
      </div>
      <ol className="quick-read-list">
        {visibleItems.map((item, index) => (
          <li key={`${index}-${item.slice(0, 12)}`}>
            <span className="quick-read-number" aria-hidden="true">
              {String(index + 1).padStart(2, "0")}
            </span>
            <span>{item}</span>
          </li>
        ))}
      </ol>
      {showSignal ? (
        <div className="quick-read-signal">
          <div className="quick-read-signal-head">
            <span>{topSignal ? "Top category" : "Month signal"}</span>
            <span>
              {topSignal ? `${topSignal.share}% of gross spending` : "No posted spending"}
            </span>
          </div>
          {topSignal ? (
            <>
              <strong>{topSignal.key}</strong>
              <span className="quick-read-signal-amount">{formatMoney(topSignal.grossMinor)}</span>
              <span className="quick-read-meter" aria-hidden="true">
                <span style={{ width: `${topSignal.share}%` }} />
              </span>
            </>
          ) : (
            <span className="quick-read-signal-quiet">No transactions this month yet.</span>
          )}
        </div>
      ) : null}
      {!topSignal ? (
        <img
          className="quick-read-watermark"
          src={brandMarkFor(mode)}
          alt=""
          aria-hidden="true"
          draggable={false}
        />
      ) : null}
      {showFoot ? (
        <div className="quick-read-foot">
          <p className="fine-print">Estimates use posted activity only. Not financial advice.</p>
          <div className="quick-read-foot-actions">
            <button type="button" className="link-button" onClick={onEditOverview}>
              Manage cards →
            </button>
            {context.attention.length === 0 &&
            context.model.usdReportedCount > 0 &&
            !context.dismissedMissingBalance ? (
              <span className="quiet-status">
                <span className="dot dot-success" aria-hidden="true" /> All reported balances are up
                to date
              </span>
            ) : null}
          </div>
        </div>
      ) : null}
    </aside>
  );
}
