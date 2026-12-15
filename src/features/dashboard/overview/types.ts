import type { Dashboard, SpendHistory } from "../../../lib/bridge";
import type { Theme, ThemeMode } from "../../../theme/schema";
import type { ChartDatum } from "../charts";
import type { OverviewCardSize } from "../overviewLayout";
import type { TopCategorySignal, WealthModel } from "../wealthModel";
import type { AttentionItem } from "./attention";

export type UpcomingEntry = Dashboard["overview"]["upcoming"]["entries"][number];

/**
 * Everything the overview cards read. The view computes the shared arithmetic
 * once; cards only decide how much of it fits at their current size.
 */
export interface OverviewCardContext {
  dashboard: Dashboard;
  theme: Theme;
  mode: ThemeMode;
  model: WealthModel;
  history: SpendHistory | null;
  historyLoading: boolean;
  historyError: string | null;
  composition: ChartDatum[];
  readItems: string[];
  topSignal: TopCategorySignal | null;
  attention: AttentionItem[];
  dismissedMissingBalance: boolean;
  /** Demo ledgers are read-only, so add-account links are hidden. */
  readOnly: boolean;
  onAddAccount: () => void;
  onOpenAccounts: () => void;
  onOpenSettings: () => void;
  onOpenTransactions: () => void;
  onOpenAccount?: (accountId: string) => void;
  onDismissMissingBalance?: () => void;
  onRestoreMissingBalance?: () => void;
  onEditOverview: () => void;
}

export interface OverviewCardViewProps {
  context: OverviewCardContext;
  size: OverviewCardSize;
  editing: boolean;
}
