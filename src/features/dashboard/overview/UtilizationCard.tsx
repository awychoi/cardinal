import { UtilizationPanel } from "../UtilizationPanel";
import type { OverviewCardViewProps } from "./types";

/** Per-card utilization; the measured list area decides how many rows fit. */
export function UtilizationCard({ context }: OverviewCardViewProps) {
  return (
    <UtilizationPanel
      accounts={context.dashboard.overview.accounts}
      className="wealth-panel overview-utilization"
    />
  );
}
