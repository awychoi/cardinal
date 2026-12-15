import { UtilizationPanel } from "../UtilizationPanel";
import { cardRowCapacity } from "../overviewLayout";
import type { OverviewCardViewProps } from "./types";

/** Per-card utilization; taller cards show more cards before summarizing. */
export function UtilizationCard({ context, size }: OverviewCardViewProps) {
  const maxRows = cardRowCapacity(size.rows, 100, 28, 1);
  return (
    <UtilizationPanel
      accounts={context.dashboard.overview.accounts}
      className="wealth-panel overview-utilization"
      maxRows={maxRows}
    />
  );
}
