import { describe, expect, it } from "vitest";
import { isDepositoryAccount, type AccountCard, type PaymentInfo } from "../../lib/bridge";
import { mockDashboard } from "../../mocks/data";
import { dashboardWithAccounts } from "../../test/wealthFixtures";
import {
  buildDueRunway,
  CARD_DESK_WINDOW_DAYS,
  cycleElapsedPercent,
  daysBetween,
  nextCardDue,
} from "./cardDeskModel";

const base = mockDashboard("demo", "2026-10");
const checking = base.overview.accounts.find((account) =>
  isDepositoryAccount(account.accountType),
) as AccountCard;
const card = base.overview.accounts.find(
  (account) => !isDepositoryAccount(account.accountType),
) as AccountCard;

function payment(overrides: Partial<PaymentInfo>): PaymentInfo {
  return {
    ...card.payment,
    statementIssueDate: "2026-10-05",
    nextClosingDate: "2026-11-05",
    ...overrides,
  };
}

function cardAccount(
  id: string,
  paymentOverrides: Partial<PaymentInfo>,
  accountOverrides: Partial<AccountCard> = {},
): AccountCard {
  return {
    ...card,
    accountId: id,
    displayName: id,
    payment: payment(paymentOverrides),
    ...accountOverrides,
  };
}

function runwayDashboard() {
  return dashboardWithAccounts([
    { ...checking, accountId: "cash", displayName: "Cash", currentBalanceMinor: 100_000 },
    cardAccount("a", {
      nextDueDate: "2026-10-25",
      estimatedNextDueDate: null,
      dueAmountKind: "minimum_due",
      dueAmountMinor: 20_000,
    }),
    cardAccount("b", {
      nextDueDate: "2026-10-20",
      estimatedNextDueDate: "2026-11-20",
      dueAmountKind: "minimum_due",
      dueAmountMinor: 5_000,
    }),
    cardAccount(
      "c",
      {
        nextDueDate: "2026-10-29",
        estimatedNextDueDate: null,
        dueAmountKind: "minimum_due",
        dueAmountMinor: 1_000,
      },
      { currency: "EUR" },
    ),
    cardAccount(
      "d",
      {
        nextDueDate: "2026-10-27",
        estimatedNextDueDate: null,
        dueAmountKind: "minimum_due",
        dueAmountMinor: 9_000,
      },
      { included: false },
    ),
    cardAccount("e", {
      nextDueDate: "2026-11-30",
      estimatedNextDueDate: null,
      dueAmountKind: "minimum_due",
      dueAmountMinor: 50_000,
    }),
  ]);
}

describe("card desk runway", () => {
  it("counts whole days between calendar dates", () => {
    expect(daysBetween("2026-10-23", "2026-10-25")).toBe(2);
    expect(daysBetween("2026-10-23", "2026-11-20")).toBe(28);
    expect(daysBetween("2026-10-23", "2026-10-20")).toBe(-3);
    expect(daysBetween("not-a-date", "2026-10-25")).toBeNull();
  });

  it("prefers a reported future due date and marks a rolled estimate as amount-unknown", () => {
    const reported = cardAccount("reported", {
      nextDueDate: "2026-10-25",
      estimatedNextDueDate: null,
      dueAmountKind: "minimum_due",
      dueAmountMinor: 20_000,
    });
    expect(nextCardDue(reported, "2026-10-23")).toEqual({
      dueDate: "2026-10-25",
      dateKind: "reported",
      amountMinor: 20_000,
      daysAway: 2,
    });

    const estimated = cardAccount("estimated", {
      nextDueDate: "2026-10-20",
      estimatedNextDueDate: "2026-11-20",
      dueAmountKind: "minimum_due",
      dueAmountMinor: 5_000,
    });
    expect(nextCardDue(estimated, "2026-10-23")).toEqual({
      dueDate: "2026-11-20",
      dateKind: "estimated",
      amountMinor: null,
      daysAway: 28,
    });
    expect(nextCardDue(checking, "2026-10-23")).toBeNull();
  });

  it("builds the 30-day runway and keeps unknown, excluded, and other-currency money separate", () => {
    const runway = buildDueRunway(runwayDashboard());
    const byId = new Map(runway.entries.map((entry) => [entry.accountId, entry]));
    expect(byId.has("e")).toBe(false);
    expect([...byId.keys()].sort()).toEqual(["a", "b", "c", "d"]);
    expect(byId.get("b")).toMatchObject({
      dateKind: "estimated",
      amountMinor: null,
      daysAway: 28,
    });
    expect(byId.get("c")).toMatchObject({ currency: "EUR", amountMinor: 1_000 });
    expect(byId.get("d")).toMatchObject({ included: false, amountMinor: 9_000 });
    expect(runway.windowDays).toBe(CARD_DESK_WINDOW_DAYS);
    expect(runway.knownIncludedUsdMinor).toBe(20_000);
    expect(runway.unknownIncludedUsdCount).toBe(1);
    expect(runway.unknownAmountCount).toBe(1);
    expect(runway.estimatedDateCount).toBe(1);
    expect(runway.otherCurrencyEntryCount).toBe(1);
    expect(runway.excludedEntryCount).toBe(1);
    expect(runway.cashAfterKnownMinor).toBe(80_000);
    expect(runway.usdCashReportedCount).toBe(1);
    expect(runway.usdCashMissingCount).toBe(0);
    expect(new Set(runway.entries.map((entry) => entry.daysAway)).size).toBe(4);
  });

  it("reports unknown cash instead of subtracting from a zero", () => {
    const runway = buildDueRunway(
      dashboardWithAccounts([
        { ...checking, accountId: "cash", currentBalanceMinor: null },
        cardAccount("a", {
          nextDueDate: "2026-10-25",
          estimatedNextDueDate: null,
          dueAmountKind: "minimum_due",
          dueAmountMinor: 20_000,
        }),
      ]),
    );
    expect(runway.cashAfterKnownMinor).toBeNull();
    expect(runway.usdCashMissingCount).toBe(1);
  });
});

describe("statement cycle progress", () => {
  it("clamps elapsed progress inside a cycle and rejects incomplete ranges", () => {
    expect(cycleElapsedPercent("2026-10-05", "2026-11-05", "2026-10-23")).toBe(58);
    expect(cycleElapsedPercent("2026-10-05", "2026-11-05", "2026-10-01")).toBe(0);
    expect(cycleElapsedPercent("2026-10-05", "2026-11-05", "2026-12-01")).toBe(100);
    expect(cycleElapsedPercent(null, "2026-11-05", "2026-10-23")).toBeNull();
    expect(cycleElapsedPercent("2026-10-05", "2026-10-05", "2026-10-23")).toBeNull();
  });
});
