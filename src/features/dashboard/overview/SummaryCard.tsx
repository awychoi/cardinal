import { brandMarkFor } from "../../../brand/logos";
import { formatMoney } from "../../../lib/formatting";
import { estimatedCardBodyHeight } from "../overviewLayout";
import type { OverviewCardViewProps } from "./types";
import { useFittedList, useMeasuredContentHeight } from "./useMeasuredHeight";

/**
 * The plain-language summary. Its height sets how many observations fit;
 * the top-category signal drops away only when the card cannot hold it.
 */
export function SummaryCard({ context, size }: OverviewCardViewProps) {
  const { mode, readItems, topSignal, onEditOverview } = context;
  const fallbackContent = estimatedCardBodyHeight(size.rows) - 44;
  const [rootRef, contentHeight] = useMeasuredContentHeight<HTMLElement>(fallbackContent);
  // The read list is the one section that always stays. Supporting sections
  // drop away at measured heights where they would push the foot or signal
  // outside the card.
  const showSignal = contentHeight >= 230;
  const showFoot = contentHeight >= 330;
  const fallbackListHeight = Math.max(
    0,
    fallbackContent -
      47 -
      (showSignal ? 81 : 0) -
      (showFoot ? 61 : 0) -
      12 * (1 + (showSignal ? 1 : 0) + (showFoot ? 1 : 0)),
  );
  const [listRef, itemCount] = useFittedList<HTMLOListElement>({
    count: readItems.length,
    fallbackListHeight,
    fallbackRowHeight: 52,
  });
  const visibleItems = readItems.slice(0, itemCount);
  const hiddenCount = readItems.length - visibleItems.length;

  return (
    <section className="quick-read" aria-labelledby="quick-read-title" ref={rootRef}>
      <div className="quick-read-head">
        <span className="quick-read-mark" aria-hidden="true">
          <img src={brandMarkFor(mode)} alt="" draggable={false} />
        </span>
        <div>
          <h2 id="quick-read-title">Summary</h2>
          <p>Based on balances and posted activity</p>
        </div>
      </div>
      <ol className="quick-read-list" ref={listRef}>
        {visibleItems.map((item, index) => (
          <li key={`${index}-${item.slice(0, 12)}`}>
            <span className="quick-read-number" aria-hidden="true">
              {String(index + 1).padStart(2, "0")}
            </span>
            <span>{item}</span>
          </li>
        ))}
      </ol>
      {hiddenCount > 0 ? (
        <p className="fine-print quick-read-more">
          +{hiddenCount} more observation{hiddenCount === 1 ? "" : "s"} — make this card taller to
          see {hiddenCount === 1 ? "it" : "them"}.
        </p>
      ) : null}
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
    </section>
  );
}
