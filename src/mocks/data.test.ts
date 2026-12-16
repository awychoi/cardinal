import { afterEach, describe, expect, it } from "vitest";
import {
  createMockAccount,
  mockAccounts,
  mockCardCycles,
  mockCategoriesList,
  mockDashboard,
  mockLedger,
  mockLedgerSearch,
  mockMergeCategories,
  mockSetOverride,
  mockSpendHistory,
  mockTransactionDetail,
  resetMockData,
  updateMockAccount,
} from "./data";

const OCTOBER = { startDate: "2026-10-01", endDateExclusive: "2026-11-01" };
const EUR_ACCOUNT = "aaaaaaaa-0000-4000-8000-000000000007";

afterEach(() => {
  resetMockData();
});

describe("mock ledger subtotals", () => {
  it("keeps currencies separate and puts USD first", () => {
    const page = mockLedger({ ...OCTOBER, pageSize: 200 });
    expect(page.subtotals.map((item) => item.currency)).toEqual(["USD", "EUR"]);

    const eur = page.subtotals.find((item) => item.currency === "EUR");
    expect(eur).toMatchObject({
      eligibleMinor: 13_800,
      pendingMinor: 0,
      eligibleCount: 4,
      pendingCount: 0,
    });
    expect(page.rowCount).toBeGreaterThan(0);
  });

  it("keeps a foreign-currency account's subtotal when filtered", () => {
    const page = mockLedger({
      ...OCTOBER,
      accountIds: [EUR_ACCOUNT],
      pageSize: 200,
    });
    expect(page.subtotals).toHaveLength(1);
    expect(page.subtotals[0]).toMatchObject({
      currency: "EUR",
      eligibleMinor: 13_800,
      eligibleCount: 4,
    });
  });
});

describe("mock palette search", () => {
  it("searches across seeded months and returns stable newest-first pages", () => {
    const result = mockLedgerSearch("coffee");
    expect(result.total).toBeGreaterThan(0);
    expect(result.rows.length).toBeGreaterThan(0);
    for (const row of result.rows) {
      expect(
        row.merchant.toLowerCase().includes("coffee") ||
          row.rawDescription.toLowerCase().includes("coffee"),
      ).toBe(true);
    }
    for (const [index, row] of result.rows.entries()) {
      const next = result.rows[index + 1];
      if (!next) continue;
      expect(
        row.reportingDate > next.reportingDate ||
          (row.reportingDate === next.reportingDate && row.id > next.id),
      ).toBe(true);
    }

    const limited = mockLedgerSearch("COFFEE", 2);
    expect(limited.total).toBe(result.total);
    expect(limited.rows).toHaveLength(2);
    expect(limited.rows.map((row) => row.id)).toEqual(result.rows.slice(0, 2).map((row) => row.id));

    expect(() => mockLedgerSearch("   ")).toThrowError(/search/i);
    expect(() => mockLedgerSearch("x".repeat(121))).toThrowError(/search/i);
    expect(() => mockLedgerSearch("coffee", 0)).toThrowError(/search/i);
    expect(() => mockLedgerSearch("coffee", 51)).toThrowError(/search/i);
  });
});

describe("mock category merge", () => {
  it("maps existing and later categories through one alias", () => {
    const before = mockCategoriesList().categories;
    const dining = before.find((category) => category.name === "Dining");
    if (!dining) throw new Error("Dining fixture missing");
    const foodBefore = before.find((category) => category.name === "Food")?.count ?? 0;

    mockMergeCategories("Dining", "Food");

    const after = mockCategoriesList().categories;
    expect(after.some((category) => category.name === "Dining")).toBe(false);
    expect(after.find((category) => category.name === "Food")?.count).toBe(
      dining.count + foodBefore,
    );
    const page = mockLedger({ ...OCTOBER, category: "Food", pageSize: 200 });
    expect(page.rows.length).toBeGreaterThan(0);
    expect(page.rows.every((row) => row.category === "Food")).toBe(true);

    const groceriesRow = mockLedger({
      ...OCTOBER,
      search: "Whole Foods",
      pageSize: 50,
    }).rows[0];
    if (!groceriesRow) throw new Error("Groceries fixture missing");
    mockSetOverride(groceriesRow.id, {
      merchantAlias: null,
      category: "Dining",
      typeCorrection: null,
      excluded: null,
      notes: null,
    });
    const detail = mockTransactionDetail(groceriesRow.id);
    expect(detail.category).toBe("Food");
    expect(detail.sourceCategory).toBe("Groceries");

    expect(() => mockMergeCategories("Food", "Food")).toThrowError(/category/i);
  });
});

describe("mock card cycles", () => {
  it("reports statement progress for active cards and nulls unknown cycles", () => {
    const view = mockCardCycles();
    expect(view.asOfDate).toBe("2026-10-23");
    expect(view.cycles.length).toBeGreaterThan(0);

    const card = view.cycles.find(
      (cycle) => cycle.accountId === "aaaaaaaa-0000-4000-8000-000000000001",
    );
    expect(card).toMatchObject({
      statementIssueDate: "2026-10-05",
      nextClosingDate: "2026-11-05",
    });
    expect(card?.spendSinceStatementMinor).not.toBeNull();
    expect(card?.rowCount).toBeGreaterThan(0);

    const manual = view.cycles.find(
      (cycle) => cycle.accountId === "aaaaaaaa-0000-4000-8000-000000000006",
    );
    expect(manual).toMatchObject({
      statementIssueDate: null,
      spendSinceStatementMinor: null,
      rowCount: 0,
    });
    expect(
      view.cycles.some((cycle) => cycle.accountId === "aaaaaaaa-0000-4000-8000-000000000009"),
    ).toBe(false);
  });
});

describe("mock demo balances", () => {
  it("keeps available credit consistent with each card's limit and balance", () => {
    const dashboard = mockDashboard("demo", "2026-10");
    const cards = dashboard.overview.accounts.filter(
      (account) => account.availableCreditMinor !== null,
    );
    expect(cards.length).toBeGreaterThan(0);
    for (const card of cards) {
      expect(card.availableCreditMinor).toBe(
        (card.creditLimitMinor ?? 0) - (card.currentBalanceMinor ?? 0),
      );
    }
    const usdCards = cards.filter(
      (card) => card.currency === "USD" && card.currentBalanceMinor !== null,
    );
    expect(usdCards.reduce((sum, card) => sum + (card.availableCreditMinor ?? 0), 0)).toBe(
      5_050_200,
    );
  });
});

describe("mock spend history", () => {
  it("ends at the current month and reconciles with the dashboard", () => {
    const history = mockSpendHistory();
    expect(history.currency).toBe("USD");
    expect(history.startMonth).toBe("2025-11");
    expect(history.endMonth).toBe("2026-10");
    expect(history.months).toHaveLength(12);

    const last = history.months[11];
    expect(last.month).toBe("2026-10");
    expect(last.complete).toBe(false);
    expect(last.netMinor).toBe(mockDashboard("demo", "2026-10").summary.netSpendingMinor);
    expect(last.grossMinor - last.refundsMinor).toBe(last.netMinor);

    expect(history.months[0]).toMatchObject({
      month: "2025-11",
      grossMinor: 0,
      refundsMinor: 0,
      netMinor: 0,
      count: 0,
      complete: true,
    });
  });

  it("moves the window with the selected end month", () => {
    const history = mockSpendHistory(6, "2026-09");
    expect(history.startMonth).toBe("2026-04");
    expect(history.endMonth).toBe("2026-09");
    expect(history.months).toHaveLength(6);
    expect(history.months[5].netMinor).toBe(
      mockDashboard("demo", "2026-09").summary.netSpendingMinor,
    );
    expect(history.months[5].complete).toBe(true);
  });

  it("rejects an out-of-range window", () => {
    expect(() => mockSpendHistory(0)).toThrowError(/invalid|months/i);
    expect(() => mockSpendHistory(25)).toThrowError(/invalid|months/i);
  });
});

describe("mock month row counts", () => {
  it("counts all visible rows while keeping other currencies as a subset", () => {
    const dashboard = mockDashboard("demo", "2026-10");
    const page = mockLedger({ ...OCTOBER, pageSize: 200 });

    expect(dashboard.summary.rowCount).toBe(30);
    expect(dashboard.summary.otherCurrencyRowCount).toBe(4);
    // rowCount is the whole month, not USD + other currency added twice.
    expect(page.rowCount).toBe(dashboard.summary.rowCount);
    expect(dashboard.summary.rowCount).toBeGreaterThan(dashboard.summary.otherCurrencyRowCount);
    // Pending rows are all currencies, matching the Rust summary query.
    expect(dashboard.summary.pendingCount).toBe(2);
  });
});

describe("mock account edits", () => {
  it("keeps a non-USD account in its currency and preserves USD totals", () => {
    const before = mockDashboard("demo", "2026-10");
    const eur = mockAccounts().find((account) => account.id === EUR_ACCOUNT);
    if (!eur) throw new Error("EUR fixture missing");
    const availableBefore = before.overview.accounts.reduce(
      (sum, account) => sum + (account.availableCreditMinor ?? 0),
      0,
    );

    const updated = updateMockAccount(eur.id, {
      issuer: eur.issuer,
      displayName: eur.displayName,
      lastFour: eur.lastFour,
      accountType: eur.accountType,
      currency: eur.currency,
      creditLimit: eur.creditLimitMinor !== null ? (eur.creditLimitMinor / 100).toFixed(2) : null,
      currentBalance: null,
      includeInOverview: eur.includeInOverview,
    });
    expect(updated.currency).toBe("EUR");

    const after = mockDashboard("demo", "2026-10");
    expect(after.overview.balances.cardKnownTotalMinor).toBe(
      before.overview.balances.cardKnownTotalMinor,
    );
    expect(after.overview.balances.netPositionMinor).toBe(
      before.overview.balances.netPositionMinor,
    );
    expect(after.overview.balances.otherCurrency).toEqual(before.overview.balances.otherCurrency);
    expect(
      after.overview.accounts.reduce(
        (sum, account) => sum + (account.availableCreditMinor ?? 0),
        0,
      ),
    ).toBe(availableBefore);
  });

  it("shows a manual card limit and derives available credit from it", () => {
    const created = createMockAccount({
      issuer: "Local Credit Union",
      displayName: "Travel Card",
      lastFour: "9999",
      accountType: "credit_card",
      currency: "USD",
      creditLimit: "7,500.00",
      currentBalance: null,
      includeInOverview: true,
    });
    expect(created.creditLimitMinor).toBe(750_000);

    const card = mockDashboard("demo", "2026-10").overview.accounts.find(
      (account) => account.accountId === created.id,
    );
    expect(card?.creditLimitMinor).toBe(750_000);
    // No balance snapshot: available credit stays unknown rather than zero.
    expect(card?.availableCreditMinor).toBeNull();

    updateMockAccount(created.id, {
      issuer: created.issuer,
      displayName: created.displayName,
      lastFour: created.lastFour,
      accountType: created.accountType,
      currency: created.currency,
      creditLimit: "9000.00",
      currentBalance: null,
      includeInOverview: true,
    });
    const edited = mockDashboard("demo", "2026-10").overview.accounts.find(
      (account) => account.accountId === created.id,
    );
    expect(edited?.creditLimitMinor).toBe(900_000);
  });

  it("shows a manual card's typed current balance", () => {
    const created = createMockAccount({
      issuer: "Local Credit Union",
      displayName: "Manual Balance Card",
      lastFour: "9998",
      accountType: "credit_card",
      currency: "USD",
      creditLimit: "5,000.00",
      currentBalance: "1,234.50",
      includeInOverview: true,
    });
    const card = mockDashboard("demo", "2026-10").overview.accounts.find(
      (account) => account.accountId === created.id,
    );
    expect(card?.currentBalanceMinor).toBe(123_450);
    expect(card?.availableCreditMinor).toBe(376_550);
  });

  it("rejects a typed balance on a sync-owned account", () => {
    const providerCard = mockAccounts().find((account) => account.id === EUR_ACCOUNT);
    if (!providerCard) throw new Error("EUR fixture missing");
    expect(() =>
      updateMockAccount(providerCard.id, {
        issuer: providerCard.issuer,
        displayName: providerCard.displayName,
        lastFour: providerCard.lastFour,
        accountType: providerCard.accountType,
        currency: providerCard.currency,
        creditLimit: "1000.00",
        currentBalance: "250.00",
        includeInOverview: providerCard.includeInOverview,
      }),
    ).toThrowError(/balance/i);
  });

  it("rejects malformed amounts instead of storing NaN", () => {
    const payload = {
      issuer: "Chase",
      displayName: "Bad Amount",
      lastFour: null,
      accountType: "credit_card" as const,
      currency: "USD",
      creditLimit: "1,2,3",
      currentBalance: null,
      includeInOverview: true,
    };
    expect(() => createMockAccount(payload)).toThrowError(/invalid amount/i);
    expect(() =>
      createMockAccount({ ...payload, creditLimit: "1000", currentBalance: "NaN" }),
    ).toThrowError(/invalid amount/i);
    expect(() =>
      createMockAccount({ ...payload, creditLimit: "0", currentBalance: null }),
    ).toThrowError(/invalid credit limit/i);
  });
});
