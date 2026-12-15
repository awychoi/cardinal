import { Button } from "../../../components/Button";
import { isDepositoryAccount } from "../../../lib/bridge";
import { formatMoney, formatSignedMoney } from "../../../lib/formatting";
import { estimatedCardBodyHeight } from "../overviewLayout";
import { totalReported } from "../wealthModel";
import type { OverviewCardViewProps } from "./types";
import { useMeasuredContentHeight } from "./useMeasuredHeight";

/**
 * The net-position hero. At its largest it keeps the full story, split beam,
 * mini stats, and actions; a shorter card drops supporting blocks in a fixed
 * order rather than clipping them, and a wider card can show one more stat.
 */
export function NetPositionCard({ context, size }: OverviewCardViewProps) {
  const { dashboard, model, onOpenAccounts, onOpenTransactions } = context;
  const { overview } = dashboard;

  const net = overview.balances.netPositionMinor;
  const hasKnownBalance = model.usdReportedCount > 0;
  const usdScope = model.usdScope;
  const cashScope = model.cashScope;
  const cardScope = model.cardScope;
  const cashKnown = totalReported(model.cashStatus);
  const cardKnown = totalReported(model.cardStatus);
  const cashEmpty = model.cashStatus === "empty";
  const cardEmpty = model.cardStatus === "empty";
  // A side covered only by excluded or other-currency accounts is not a known
  // USD zero: show a dash and a scope note instead.
  const cashCountable =
    usdScope === "usd" &&
    cashKnown &&
    cashScope !== "all_excluded" &&
    cashScope !== "other_currency_only";
  const cardCountable =
    usdScope === "usd" &&
    cardKnown &&
    cardScope !== "all_excluded" &&
    cardScope !== "other_currency_only";
  const cashText =
    cashScope === "all_excluded" || cashScope === "other_currency_only"
      ? "—"
      : cashEmpty
        ? "No cash accounts"
        : cashKnown
          ? formatMoney(overview.balances.cashKnownTotalMinor)
          : "Not reported";
  const cardText =
    cardScope === "all_excluded" || cardScope === "other_currency_only"
      ? "—"
      : cardEmpty
        ? "No cards tracked"
        : cardKnown
          ? formatMoney(overview.balances.cardKnownTotalMinor)
          : "Not reported";
  const creditText =
    model.availableCreditMinor === null ? "Not reported" : formatMoney(model.availableCreditMinor);
  const usdAccountCount = model.usdCashCount + model.usdCardCount;
  const completeness =
    usdScope === "all_excluded"
      ? "All accounts are excluded from totals"
      : usdScope === "other_currency_only"
        ? "No USD accounts in your net position"
        : model.netStatus === "complete"
          ? `Complete · all ${usdAccountCount} balance${usdAccountCount === 1 ? "" : "s"} reported`
          : model.netStatus === "partial"
            ? `Partial · ${model.usdMissingBalances} of ${usdAccountCount} balances not reported`
            : `Not reported · ${usdAccountCount} of ${usdAccountCount} balances missing`;
  const cashShare = model.cashShare;
  const debtShare = cashShare === null ? null : 100 - cashShare;
  const beamAria = [
    cashCountable
      ? `Known cash ${formatMoney(overview.balances.cashKnownTotalMinor)}${
          cashShare === null ? "" : `, ${cashShare}% of known balances`
        }`
      : cashScope === "other_currency_only"
        ? "Cash in other currencies, outside USD totals"
        : cashScope === "all_excluded"
          ? "Cash excluded from totals"
          : "Cash not reported",
    cardCountable
      ? `card balances ${formatMoney(overview.balances.cardKnownTotalMinor)}${
          debtShare === null ? "" : `, ${debtShare}% of known balances`
        }`
      : cardScope === "other_currency_only"
        ? "card balances in other currencies, outside USD totals"
        : cardScope === "all_excluded"
          ? "card balances excluded from totals"
          : "card balances not reported",
  ].join(" and ");
  const beamNote =
    usdScope === "all_excluded"
      ? "All accounts are excluded from totals"
      : usdScope === "other_currency_only"
        ? "Only other-currency accounts"
        : model.cashStatus === "not_reported" && model.cardStatus === "not_reported"
          ? "Split needs reported balances"
          : model.cashStatus === "not_reported"
            ? "Split needs a cash balance"
            : "Split needs card balances";
  const beamTotalKnownZero =
    usdScope === "usd" &&
    cashCountable &&
    cardCountable &&
    overview.balances.cashKnownTotalMinor + overview.balances.cardKnownTotalMinor === 0;
  const excludedCashCount = overview.accounts.filter(
    (account) => !account.included && isDepositoryAccount(account.accountType),
  ).length;
  const excludedCardCount = overview.accounts.filter(
    (account) => !account.included && !isDepositoryAccount(account.accountType),
  ).length;
  const nonUsdCashCount = model.cashAccounts.filter((account) => account.currency !== "USD").length;
  const nonUsdCardCount = model.cardAccounts.filter((account) => account.currency !== "USD").length;

  // Decide from the measured content box, not a saved row tier: the card's
  // minimum height already sits above the old "short" tier, and edit mode
  // takes away 34px of chrome. Each optional block is only rendered when the
  // whole stack (header, value, actions) has room for it.
  const [rootRef, contentHeight] = useMeasuredContentHeight<HTMLElement>(
    estimatedCardBodyHeight(size.rows) - 44,
  );
  const wide = size.widthClass === "wide";
  const showStory = contentHeight >= 240;
  const showBeam = showStory && contentHeight >= 348;
  const showMiniStats = wide && contentHeight >= 380;
  const showMiniNotes = showMiniStats && contentHeight >= 410;
  const showActions = true;
  const showExtraMini =
    showMiniStats &&
    size.columns >= 9 &&
    contentHeight >= 430 &&
    model.cashAfterUpcomingMinor !== null;

  return (
    <section className="wealth-hero" aria-labelledby="hero-title" ref={rootRef}>
      <div className="wealth-hero-top">
        <div>
          <h2 id="hero-title" className="eyebrow">
            Net position
          </h2>
          <p className="hero-asof">
            Cash minus card balances · <span className="hero-asof-status">{completeness}</span>
          </p>
        </div>
        <span className="hero-spark" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.3">
            <path d="M12 2.8v18.4M6.4 7.2c1.3-2 3.1-3 5.6-3s4.3 1 5.6 3" strokeLinecap="round" />
            <path d="M4.2 19.2h15.6" strokeLinecap="round" />
            <circle cx="12" cy="12" r="2.4" />
          </svg>
        </span>
      </div>
      <p
        className={`hero-value${
          !hasKnownBalance ? " hero-value-unknown" : net < 0 ? " hero-value-negative" : ""
        }`}
      >
        {hasKnownBalance ? formatSignedMoney(net) : "Not reported"}
      </p>
      {showStory ? (
        <p className="hero-story">
          {!hasKnownBalance
            ? usdScope === "all_excluded"
              ? "All accounts are excluded from totals. Include an account to see a net position."
              : usdScope === "other_currency_only"
                ? "Only other-currency accounts are included. USD totals need an account in USD."
                : "No USD balances reported yet. Add an account or sync a bank to see your net position."
            : model.cashStatus === "not_reported"
              ? `${formatMoney(
                  overview.balances.cardKnownTotalMinor,
                )} in known card balances; cash is not reported yet.`
              : model.cardStatus === "not_reported"
                ? `${formatMoney(
                    overview.balances.cashKnownTotalMinor,
                  )} of known cash; card balances are not reported yet.`
                : net < 0
                  ? `${formatMoney(overview.balances.cardKnownTotalMinor)} in card balances against ${formatMoney(
                      overview.balances.cashKnownTotalMinor,
                    )} of cash.`
                  : `${formatMoney(overview.balances.cashKnownTotalMinor)} of cash against ${formatMoney(
                      overview.balances.cardKnownTotalMinor,
                    )} in card balances.`}
        </p>
      ) : null}

      {showBeam ? (
        <div className="wealth-beam">
          <div className="wealth-beam-labels">
            <span
              className="beam-label beam-label-cash"
              title={
                cashCountable
                  ? undefined
                  : cashScope === "all_excluded"
                    ? "Cash accounts are excluded from totals"
                    : cashScope === "other_currency_only"
                      ? "Cash is outside the USD totals"
                      : "Cash balance not reported"
              }
            >
              <span className="beam-dot" aria-hidden="true" />
              Cash <strong>{cashText}</strong>
            </span>
            <span
              className="beam-label beam-label-debt"
              title={
                cardCountable
                  ? undefined
                  : cardScope === "all_excluded"
                    ? "Card balances are excluded from totals"
                    : cardScope === "other_currency_only"
                      ? "Card balances are outside the USD totals"
                      : "Card balances not reported"
              }
            >
              Card balances <strong>{cardText}</strong>
              <span className="beam-dot" aria-hidden="true" />
            </span>
          </div>
          <div
            className={`wealth-beam-track${cashShare === null ? " wealth-beam-unknown" : ""}`}
            role="img"
            aria-label={beamAria}
          >
            {cashShare === null || debtShare === null || usdScope !== "usd" ? (
              <span className="wealth-beam-note">{beamNote}</span>
            ) : beamTotalKnownZero ? (
              <span className="wealth-beam-note">Known balances total $0.00</span>
            ) : (
              <>
                <span className="wealth-beam-cash" style={{ width: `${cashShare}%` }} />
                <span className="wealth-beam-debt" style={{ width: `${debtShare}%` }} />
              </>
            )}
          </div>
          <div className="wealth-beam-legend">
            <span>
              {model.usdCashCount} cash account{model.usdCashCount === 1 ? "" : "s"}
              {model.usdCashCount === 0 ? " · add a bank account" : ""}
            </span>
            <span>
              {model.usdCardCount} USD card{model.usdCardCount === 1 ? "" : "s"}
              {model.utilizationPercent === null
                ? ""
                : ` · ${model.utilizationPercent}% of limit used`}
            </span>
          </div>
        </div>
      ) : null}

      {showMiniStats ? (
        <div className={`hero-mini-stats${showExtraMini ? " hero-mini-stats-four" : ""}`}>
          <div className="hero-mini">
            <span className="hero-mini-label">Cash on hand</span>
            <strong className={cashEmpty || !cashKnown ? "is-unknown" : undefined}>
              {cashText}
            </strong>
            {showMiniNotes ? (
              <span className="hero-mini-note">
                {cashScope === "all_excluded"
                  ? "All cash accounts excluded from totals"
                  : cashScope === "other_currency_only"
                    ? "Only other-currency cash accounts"
                    : cashEmpty
                      ? "Add a bank account"
                      : `${model.usdCashReportedCount} of ${model.usdCashCount} reported${
                          excludedCashCount > 0 ? ` · ${excludedCashCount} not in totals` : ""
                        }${nonUsdCashCount > 0 ? ` · ${nonUsdCashCount} other currency` : ""}`}
              </span>
            ) : null}
          </div>
          <div className="hero-mini">
            <span className="hero-mini-label">Card balances</span>
            <strong className={cardEmpty || !cardKnown ? "is-unknown" : undefined}>
              {cardText}
            </strong>
            {showMiniNotes ? (
              <span className="hero-mini-note">
                {cardScope === "all_excluded"
                  ? "All cards excluded from totals"
                  : cardScope === "other_currency_only"
                    ? "Only other-currency cards"
                    : cardEmpty
                      ? "Add a card to track borrowing"
                      : `${model.usdCardReportedCount} of ${model.usdCardCount} USD cards reported${
                          excludedCardCount > 0 ? ` · ${excludedCardCount} not in totals` : ""
                        }${nonUsdCardCount > 0 ? ` · ${nonUsdCardCount} other currency` : ""}`}
              </span>
            ) : null}
          </div>
          <div className="hero-mini">
            <span className="hero-mini-label">Available credit · USD</span>
            <strong className={model.availableCreditMinor === null ? "is-unknown" : undefined}>
              {creditText}
            </strong>
            {showMiniNotes ? (
              <span className="hero-mini-note">
                {model.availableCreditMinor === null
                  ? model.usdCardCount === 0
                    ? "No USD cards"
                    : model.usdCardReportedCount === 0 && model.usdCardCount > 0
                      ? "No card balances reported"
                      : "No reported limits"
                  : `${model.utilizationPercent ?? 0}% used${
                      model.availableCreditPartial ? " · reported limits only" : ""
                    }`}
              </span>
            ) : null}
          </div>
          {showExtraMini && model.cashAfterUpcomingMinor !== null ? (
            <div className="hero-mini">
              <span className="hero-mini-label">Cash after payments</span>
              <strong>{formatMoney(model.cashAfterUpcomingMinor)}</strong>
              <span className="hero-mini-note">After upcoming USD known minimums</span>
            </div>
          ) : null}
        </div>
      ) : null}

      {showActions ? (
        <div className="hero-actions">
          <Button variant="primary" onClick={onOpenAccounts}>
            View accounts
          </Button>
          <Button variant="ghost" onClick={onOpenTransactions}>
            View transactions
          </Button>
        </div>
      ) : null}
    </section>
  );
}
