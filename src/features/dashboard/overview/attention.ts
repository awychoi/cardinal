import type { Dashboard } from "../../../lib/bridge";
import type { WealthModel } from "../wealthModel";

export interface AttentionItem {
  id: string;
  title: string;
  detail: string;
  actionLabel?: string;
  onAction?: () => void;
}

/**
 * The single list used by both the compact attention strip and the full
 * "Needs attention" card. Keeping it here means the two never disagree about
 * how many items there are or what needs review.
 */
export function buildAttentionItems({
  dashboard,
  model,
  dismissedMissingBalance,
  onOpenSettings,
  onOpenAccounts,
  onOpenSettingsAccounts,
}: {
  dashboard: Dashboard;
  model: WealthModel;
  dismissedMissingBalance: boolean;
  onOpenSettings: () => void;
  onOpenAccounts: () => void;
  /** Settings → Accounts, where a manual bank balance can be edited. */
  onOpenSettingsAccounts: () => void;
}): AttentionItem[] {
  const { summary, overview } = dashboard;
  const includedAccounts = overview.accounts.filter((account) => account.included);
  const staleCount = includedAccounts.filter((account) => account.balanceStale).length;
  const errorConnections = includedAccounts.filter(
    (account) =>
      account.connectionStatus === "error" || account.connectionStatus === "reconnect_required",
  ).length;
  const pendingOnly = summary.netSpendingMinor === 0 && summary.pendingSubtotalMinor !== 0;

  const attention: AttentionItem[] = [];
  if (errorConnections > 0) {
    attention.push({
      id: "connections",
      title: `${errorConnections} account${errorConnections === 1 ? "" : "s"} need attention`,
      detail: "Balances may be stale until the connection is repaired.",
      actionLabel: "Open connections",
      onAction: onOpenSettings,
    });
  }
  if (staleCount > 0) {
    attention.push({
      id: "stale",
      title: `${staleCount} balance${staleCount === 1 ? " is" : "s are"} stale`,
      detail: "Last-known values are preserved and labeled, never treated as current.",
      actionLabel: "Review balances",
      onAction: onOpenAccounts,
    });
  }
  if (model.missingBalances > 0 && !dismissedMissingBalance) {
    attention.push({
      id: "missing",
      title: `${model.missingBalances} account${model.missingBalances === 1 ? " is" : "s are"} missing a balance`,
      detail:
        "Edit a manual bank account in Settings → Accounts, or connect its bank. A missing balance is not $0.00.",
      actionLabel: "Review balances",
      onAction: onOpenSettingsAccounts,
    });
  }
  if (overview.upcoming.unknownAmountCount > 0) {
    attention.push({
      id: "unknown-due",
      title: `${overview.upcoming.unknownAmountCount} payment amount${
        overview.upcoming.unknownAmountCount === 1 ? " is" : "s are"
      } not reported`,
      detail: "The due date is known; the amount is not.",
      actionLabel: "Review balances",
      onAction: onOpenAccounts,
    });
  }
  if (pendingOnly) {
    attention.push({
      id: "pending-only",
      title: "Pending activity only",
      detail: "Nothing is counted as posted spending yet.",
    });
  }
  return attention;
}
