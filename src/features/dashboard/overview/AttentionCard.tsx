import { Button } from "../../../components/Button";
import { formatDateOnly } from "../../../lib/formatting";
import type { OverviewCardViewProps } from "./types";
import { useFittedList } from "./useMeasuredHeight";

/**
 * The full attention list. A short card keeps just titles; taller cards bring
 * back detail lines, actions, and the dismissal state.
 */
export function AttentionCard({ context, size }: OverviewCardViewProps) {
  const {
    dashboard,
    attention,
    dismissedMissingBalance,
    onDismissMissingBalance,
    onRestoreMissingBalance,
  } = context;
  const asOf = formatDateOnly(dashboard.overview.upcoming.asOfDate);
  const showDetails = size.heightClass !== "short";
  const [listRef, capacity] = useFittedList<HTMLUListElement>({
    count: attention.length,
    fallbackListHeight: Number.POSITIVE_INFINITY,
    fallbackRowHeight: 46,
  });
  const visibleItems = attention.slice(0, capacity);
  const hiddenCount = attention.length - visibleItems.length;

  return (
    <section className="overview-attention" aria-labelledby="attention-title">
      <header className="attention-head">
        <h2 id="attention-title">Needs attention</h2>
        <span className="fine-print">Last checked {asOf}</span>
      </header>
      {attention.length > 0 ? (
        <ul className="attention-list" ref={listRef}>
          {visibleItems.map((item) => (
            <li className="attention-item" key={item.id}>
              <div>
                <span className="attention-title">{item.title}</span>
                {showDetails ? <span className="attention-detail">{item.detail}</span> : null}
              </div>
              {showDetails ? (
                <div className="attention-actions">
                  {item.actionLabel && item.onAction ? (
                    <Button variant="ghost" className="btn-small" onClick={item.onAction}>
                      {item.actionLabel}
                    </Button>
                  ) : null}
                  {item.id === "missing" && onDismissMissingBalance ? (
                    <button
                      type="button"
                      className="attention-dismiss"
                      aria-label="Dismiss missing-balance warning"
                      title="Dismiss this warning"
                      onClick={onDismissMissingBalance}
                    >
                      ×
                    </button>
                  ) : null}
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="quiet-status">
          <span className="dot dot-success" aria-hidden="true" />{" "}
          {dismissedMissingBalance ? "Nothing else needs attention." : "Nothing needs attention."}
        </p>
      )}
      {hiddenCount > 0 ? (
        <p className="fine-print attention-more">
          +{hiddenCount} more item{hiddenCount === 1 ? "" : "s"} — make this card taller to see{" "}
          {hiddenCount === 1 ? "it" : "them"}.
        </p>
      ) : null}
      {dismissedMissingBalance && showDetails ? (
        <p className="attention-dismissed">
          Missing-balance warning dismissed.
          {onRestoreMissingBalance ? (
            <button type="button" className="link-button" onClick={onRestoreMissingBalance}>
              Restore
            </button>
          ) : null}
        </p>
      ) : null}
    </section>
  );
}
