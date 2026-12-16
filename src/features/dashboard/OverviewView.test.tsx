import { useState } from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { __resetMockBridge, __setMockSettings, __setMockVaultState } from "../../mocks/bridge";
import { formatMoney } from "../../lib/formatting";
import { isDepositoryAccount } from "../../lib/bridge";
import { mockDashboard } from "../../mocks/data";
import { dashboardWithAccounts } from "../../test/wealthFixtures";
import { getTheme } from "../../theme";
import { OverviewView } from "./OverviewView";
import { defaultOverviewLayout, type OverviewLayout } from "./overviewLayout";

/** The full arrangement with the deeper cards, used by tests that inspect them. */
const DEEP_LAYOUT: OverviewLayout = {
  version: 2,
  cards: [
    { kind: "net-position", x: 0, y: 0, width: 7, height: 7, collapsed: false },
    { kind: "summary", x: 7, y: 0, width: 5, height: 7, collapsed: false },
    { kind: "accounts", x: 0, y: 7, width: 7, height: 7, collapsed: false },
    { kind: "upcoming", x: 7, y: 7, width: 5, height: 7, collapsed: false },
    { kind: "composition", x: 0, y: 14, width: 5, height: 5, collapsed: false },
    { kind: "trend", x: 5, y: 14, width: 7, height: 5, collapsed: false },
    { kind: "attention", x: 0, y: 19, width: 5, height: 6, collapsed: true },
    { kind: "utilization", x: 5, y: 19, width: 7, height: 6, collapsed: true },
    { kind: "month-totals", x: 0, y: 20, width: 12, height: 4, collapsed: true },
  ],
};

function renderOverview(
  themeId = "ledger",
  dashboard = mockDashboard("demo", "2026-10"),
  options: {
    readOnly?: boolean;
    onOpenAccounts?: () => void;
    onOpenSettingsAccounts?: () => void;
    layout?: OverviewLayout | null;
  } = {},
) {
  const callbacks = {
    onAddAccount: vi.fn(),
    onOpenAccounts: options.onOpenAccounts ?? vi.fn(),
    onOpenSettings: vi.fn(),
    onOpenSettingsAccounts: options.onOpenSettingsAccounts ?? vi.fn(),
    onOpenTransactions: vi.fn(),
  };
  const view = render(
    <OverviewView
      dashboard={dashboard}
      theme={getTheme(themeId)}
      readOnly={options.readOnly}
      overviewLayout={options.layout === null ? undefined : (options.layout ?? DEEP_LAYOUT)}
      onAddAccount={callbacks.onAddAccount}
      onOpenAccounts={callbacks.onOpenAccounts}
      onOpenSettings={callbacks.onOpenSettings}
      onOpenSettingsAccounts={callbacks.onOpenSettingsAccounts}
      onOpenTransactions={callbacks.onOpenTransactions}
    />,
  );
  return { ...callbacks, ...view };
}

beforeEach(() => {
  __resetMockBridge();
  __setMockSettings({ onboardingCompleted: true });
  __setMockVaultState({ vaultExists: true, unlocked: true });
});

describe("OverviewView", () => {
  function DismissHarness() {
    const [dismissed, setDismissed] = useState(false);
    return (
      <OverviewView
        dashboard={mockDashboard("demo", "2026-10")}
        theme={getTheme("ledger")}
        overviewLayout={DEEP_LAYOUT}
        onAddAccount={vi.fn()}
        onOpenAccounts={vi.fn()}
        onOpenSettings={vi.fn()}
        onOpenTransactions={vi.fn()}
        dismissedMissingBalance={dismissed}
        onDismissMissingBalance={() => setDismissed(true)}
        onRestoreMissingBalance={() => setDismissed(false)}
      />
    );
  }

  it("renders the wealth hero, quick read, due rail, charts, and deeper cards", async () => {
    renderOverview();

    expect(screen.getByText("$502.56")).toBeInTheDocument();
    expect(screen.getByText("Cash on hand")).toBeInTheDocument();
    expect(screen.getByText("Available credit · USD")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Coming up" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Summary" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Expand Needs attention" }));
    expect(screen.getByRole("heading", { name: "Needs attention" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: /Gross spending by category/i })).toBeInTheDocument();
    expect(await screen.findByRole("img", { name: /Monthly net spending/i })).toBeInTheDocument();
    expect(screen.getByText(/Balances and upcoming payments as of/i)).toBeInTheDocument();
    expect(screen.getByText(/Other currencies are shown separately/i)).toBeInTheDocument();
  });

  it("leads with net position and gives cash and card balances equal billing", () => {
    const dashboard = mockDashboard("demo", "2026-10");
    renderOverview("ledger", dashboard);

    const hero = screen.getByRole("region", { name: "Net position" });
    const cash = formatMoney(dashboard.overview.balances.cashKnownTotalMinor);
    const cards = formatMoney(dashboard.overview.balances.cardKnownTotalMinor);
    const mini = (label: string) =>
      Array.from(hero.querySelectorAll<HTMLElement>(".hero-mini")).find(
        (element) => element.querySelector(".hero-mini-label")?.textContent === label,
      ) as HTMLElement;
    expect(within(hero).getByText("Net position")).toBeInTheDocument();
    expect(mini("Cash on hand")).toBeInTheDocument();
    expect(mini("Card balances")).toBeInTheDocument();
    expect(mini("Available credit · USD")).toBeInTheDocument();
    expect(within(hero).getAllByText(cash).length).toBeGreaterThan(0);
    expect(within(hero).getAllByText(cards).length).toBeGreaterThan(0);
    // The quick read interprets the month instead of repeating the hero arithmetic.
    // The summary is a labelled section, never a complementary landmark nested
    // inside the Overview's main content.
    expect(screen.queryByRole("complementary", { name: "Summary" })).not.toBeInTheDocument();
    const summary = screen.getByRole("region", { name: "Summary" });
    expect(summary.tagName).toBe("SECTION");
    expect(within(summary).getByText("Top category")).toBeInTheDocument();
  });

  it("puts the bank account beside cards in the account preview", async () => {
    renderOverview();

    expect(screen.getByRole("heading", { name: "Your accounts" })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Open activity for Everyday Checking (demo)" }),
    ).toBeInTheDocument();
    const cashTile = screen.getByRole("button", {
      name: "Open activity for Everyday Checking (demo)",
    });
    expect(cashTile).toHaveAccessibleDescription(/\$5,123\.00 balance/);
    expect(cashTile).toHaveAccessibleDescription(/Connected/);
    expect(cashTile).toHaveAccessibleDescription(/included in totals/);
    const cardTile = screen.getByRole("button", {
      name: "Open activity for Sapphire Reserve (demo)",
    });
    expect(cardTile).toHaveAccessibleDescription(/next payment/);
    expect(await screen.findByText(/Cash covers/)).toBeInTheDocument();
  });

  it("replaces the per-card balance list with a utilization graphic", async () => {
    renderOverview();

    await userEvent.click(screen.getByRole("button", { name: "Expand Credit utilization" }));
    expect(screen.getByRole("heading", { name: "Credit utilization" })).toBeInTheDocument();
    const list = screen.getByRole("list", { name: "Utilization by card" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(6);
    expect(within(list).getAllByText(/%/).length).toBeGreaterThan(0);
    // The aggregate balance moved to the hero; the old per-card list is gone.
    expect(
      screen.queryByRole("region", { name: "Individual card balances" }),
    ).not.toBeInTheDocument();
  });

  it("shows each card's current balance and minimum due in upcoming payments", () => {
    renderOverview();

    const dueList = screen.getByRole("list", { name: "Upcoming payments" });

    const reported = within(dueList)
      .getByText(/Sapphire Reserve \(demo\)/)
      .closest("li");
    expect(reported).not.toBeNull();
    expect(within(reported as HTMLElement).getByText("$4,321.00")).toBeInTheDocument();
    expect(within(reported as HTMLElement).getByText("$350.00")).toBeInTheDocument();

    // A payment with no reported minimum still shows the card's own balance.
    const unreported = within(dueList)
      .getByText(/Amazon Store Card \(demo\)/)
      .closest("li");
    expect(within(unreported as HTMLElement).getByText("$543.00")).toBeInTheDocument();
    expect(within(unreported as HTMLElement).getByText("Not reported")).toBeInTheDocument();
  });

  it("switches composition to ranked bars with the theme", () => {
    const { rerender } = renderOverview();
    rerender(
      <OverviewView
        dashboard={mockDashboard("demo", "2026-10")}
        theme={getTheme("graphite")}
        onAddAccount={vi.fn()}
        onOpenAccounts={vi.fn()}
        onOpenSettings={vi.fn()}
        onOpenTransactions={vi.fn()}
      />,
    );
    expect(screen.getByRole("list", { name: "Spending by category" })).toBeInTheDocument();
    expect(
      screen.getByText("$802.56 gross · $300.00 refunds → $502.56 net", { exact: false }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("img", { name: /Gross spending by category/i }),
    ).not.toBeInTheDocument();
  });

  it("hides the composition when the theme says so", () => {
    const theme = getTheme("ledger");
    const hidden = {
      ...theme,
      options: {
        ...theme.options,
        overview: { ...theme.options.overview, composition: "hidden" as const },
      },
    };
    render(
      <OverviewView
        dashboard={mockDashboard("demo", "2026-10")}
        theme={hidden}
        onAddAccount={vi.fn()}
        onOpenAccounts={vi.fn()}
        onOpenSettings={vi.fn()}
        onOpenTransactions={vi.fn()}
      />,
    );
    expect(
      screen.queryByRole("img", { name: /Gross spending by category/i }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Spending by category" })).not.toBeInTheDocument();
  });

  it("routes hero and attention actions to the shell", async () => {
    const user = userEvent.setup();
    const { onOpenSettings, onOpenTransactions } = renderOverview();
    await user.click(screen.getByRole("button", { name: "Expand Needs attention" }));
    await user.click(screen.getByRole("button", { name: "Expand Month totals" }));
    expect(screen.getByText("Eligible rows · USD")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Open connections" }));
    expect(onOpenSettings).toHaveBeenCalledOnce();
    await user.click(screen.getByRole("button", { name: "View transactions" }));
    expect(onOpenTransactions).toHaveBeenCalledOnce();
  });

  it("renders a missing balance as unknown, not $0.00", () => {
    const existing = mockDashboard("demo", "2026-10").overview.accounts;
    const checking = existing.find(
      (account) => isDepositoryAccount(account.accountType) && account.currency === "USD",
    );
    const card = existing.find(
      (account) => !isDepositoryAccount(account.accountType) && account.currency === "USD",
    );
    if (!checking || !card) throw new Error("fixture accounts missing");
    const dashboard = dashboardWithAccounts([
      {
        ...checking,
        accountId: "blank-cash",
        displayName: "Blank Checking",
        currentBalanceMinor: null,
      },
      { ...card, accountId: "blank-card", displayName: "Blank Card", currentBalanceMinor: null },
    ]);
    renderOverview("ledger", dashboard);

    const hero = screen.getByRole("region", { name: "Net position" });
    expect(hero.querySelector(".hero-value")).toHaveTextContent("Not reported");
    expect(hero.querySelector(".hero-value-unknown")).not.toBeNull();
    const mini = (label: string) =>
      Array.from(hero.querySelectorAll<HTMLElement>(".hero-mini")).find(
        (element) => element.querySelector(".hero-mini-label")?.textContent === label,
      ) as HTMLElement;
    const cashMini = mini("Cash on hand");
    const cardMini = mini("Card balances");
    expect(within(cashMini).getByText("Not reported")).toBeInTheDocument();
    expect(within(cashMini).getByText("0 of 1 reported")).toBeInTheDocument();
    expect(within(cardMini).getByText("Not reported")).toBeInTheDocument();
    expect(within(cardMini).getByText("0 of 1 USD cards reported")).toBeInTheDocument();
    expect(within(hero).queryByText("$0.00")).not.toBeInTheDocument();
    expect(
      screen.getByText("Cash is not reported yet. A missing balance stays unknown, never $0.00."),
    ).toBeInTheDocument();
  });

  it("counts a reported $0.00 as reported", () => {
    const existing = mockDashboard("demo", "2026-10").overview.accounts;
    const checking = existing.find(
      (account) => isDepositoryAccount(account.accountType) && account.currency === "USD",
    );
    if (!checking) throw new Error("fixture checking account missing");
    const dashboard = dashboardWithAccounts([
      { ...checking, accountId: "zero-cash", displayName: "Zero Checking", currentBalanceMinor: 0 },
    ]);
    renderOverview("ledger", dashboard);

    const hero = screen.getByRole("region", { name: "Net position" });
    const cashMini = within(hero).getByText("Cash on hand").closest(".hero-mini") as HTMLElement;
    expect(within(cashMini).getByText("$0.00")).toBeInTheDocument();
    expect(within(cashMini).getByText("1 of 1 reported")).toBeInTheDocument();
    expect(within(hero).getByText(/Complete · all 1 balance reported/)).toBeInTheDocument();
    expect(
      screen.getByText(/not enough posted activity yet to estimate a cushion/),
    ).toBeInTheDocument();
  });

  it("opens layout editing from the quick-read footer", async () => {
    const user = userEvent.setup();
    renderOverview();
    await user.click(screen.getByRole("button", { name: "Manage cards →" }));
    expect(screen.getByRole("heading", { name: "Arrange your overview" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Done" })).toBeInTheDocument();
  });

  it("announces edit mode and moves focus into the panel from both entry points", async () => {
    const user = userEvent.setup();
    renderOverview();
    const toggle = screen.getByRole("button", { name: "Edit layout" });
    toggle.focus();
    await user.keyboard("{Enter}");
    const panel = document.getElementById("overview-edit-panel");
    await waitFor(() => expect(panel).toHaveFocus());
    expect(toggle).toHaveTextContent("Done");
    expect(toggle).toHaveAttribute("aria-pressed", "true");
    expect(toggle).toHaveAttribute("aria-controls", "overview-edit-panel overview-card-grid");
    expect(screen.getByRole("status")).toHaveTextContent(
      "Editing the overview. Arrange your overview opened.",
    );

    await user.keyboard("{Escape}");
    await waitFor(() => expect(toggle).toHaveFocus());
    expect(toggle).toHaveTextContent("Edit layout");
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("status")).toHaveTextContent("Finished editing the overview.");

    await user.click(screen.getByRole("button", { name: "Manage cards →" }));
    await waitFor(() => expect(panel).toHaveFocus());
    expect(screen.getByRole("status")).toHaveTextContent(
      "Editing the overview. Arrange your overview opened.",
    );
    expect(toggle).toHaveAttribute("aria-controls", "overview-edit-panel overview-card-grid");
  });

  it("makes keyboard moves transactional and announces the cards they displace", async () => {
    const user = userEvent.setup();
    renderOverview();
    await user.click(screen.getByRole("button", { name: "Edit layout" }));
    await waitFor(() => expect(document.getElementById("overview-edit-panel")).toHaveFocus());
    const snapshot = () =>
      Object.fromEntries(
        Array.from(document.querySelectorAll<HTMLElement>("[data-card-kind]")).map((element) => [
          element.dataset.cardKind,
          `${element.dataset.cardX},${element.dataset.cardY}`,
        ]),
      );
    const baseline = snapshot();
    const move = screen.getByRole("button", { name: /^Move Summary\./ });
    move.focus();
    await user.keyboard("{ArrowDown}");
    expect(snapshot()).not.toEqual(baseline);
    expect(screen.getByRole("status")).toHaveTextContent(/\d+ other cards moved\./);
    expect(screen.getByRole("button", { name: /^Move Summary\./ })).toHaveAccessibleName(
      /Column 8, row 2\. 5 columns wide by 7 rows tall/,
    );
    await user.keyboard("{ArrowUp}");
    expect(snapshot()).toEqual(baseline);
    await user.keyboard("{ArrowDown}{ArrowDown}{ArrowUp}{ArrowUp}");
    expect(snapshot()).toEqual(baseline);
    expect(screen.getByRole("button", { name: /^Move Summary\./ })).toHaveFocus();
  });

  it("announces a blocked arrow without preventing the key and reports min/max boundaries", async () => {
    const user = userEvent.setup();
    renderOverview();
    await user.click(screen.getByRole("button", { name: "Edit layout" }));
    await waitFor(() => expect(document.getElementById("overview-edit-panel")).toHaveFocus());
    const moveNet = screen.getByRole("button", { name: /^Move Net position\./ });
    moveNet.focus();
    expect(fireEvent.keyDown(moveNet, { key: "ArrowUp" })).toBe(true);
    expect(screen.getByRole("status")).toHaveTextContent("Net position is already in the top row.");

    const resize = screen.getByRole("button", {
      name: /^Resize Summary from the bottom right\./,
    });
    resize.focus();
    await user.keyboard("{ArrowLeft}{ArrowLeft}");
    expect(screen.getByRole("status")).toHaveTextContent(
      "Summary is already at its minimum width of 4 columns.",
    );
    await user.keyboard("{ArrowUp}{ArrowUp}{ArrowUp}{ArrowUp}{ArrowUp}");
    // A repeated identical boundary cycles the live region, so wait for the
    // restored message on the next frame.
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent(
        "Summary is already at its minimum height of 4 rows.",
      ),
    );
  });

  it("gives each card one keyboard resize stop and makes card bodies inert while editing", async () => {
    const user = userEvent.setup();
    renderOverview();
    await user.click(screen.getByRole("button", { name: "Edit layout" }));
    const netCard = document.querySelector<HTMLElement>('[data-card-kind="net-position"]');
    if (!netCard) throw new Error("net position card missing");
    const resizeButtons = within(netCard).getAllByRole("button", {
      name: /^Resize Net position from the /,
    });
    expect(resizeButtons).toHaveLength(4);
    expect(resizeButtons.filter((button) => button.tabIndex === 0)).toHaveLength(1);
    expect(resizeButtons.find((button) => button.dataset.corner === "se")?.tabIndex).toBe(0);
    const bodies = Array.from(document.querySelectorAll<HTMLElement>(".overview-card-body"));
    expect(bodies.length).toBeGreaterThan(0);
    for (const body of bodies) expect(body).toHaveAttribute("inert");

    await user.click(screen.getByRole("button", { name: "Done" }));
    for (const body of bodies) expect(body).not.toHaveAttribute("inert");
    expect(screen.getByRole("button", { name: "Manage cards →" })).toBeInTheDocument();
  });

  it("exposes position and size, and restores displaced cards with focus when collapsing", async () => {
    const user = userEvent.setup();
    renderOverview();
    await user.click(screen.getByRole("button", { name: "Edit layout" }));
    expect(screen.getByRole("button", { name: /^Move Needs attention\./ })).toHaveAccessibleName(
      /Collapsed\. Column 1, row 20\. 5 columns wide by 6 rows tall/,
    );
    expect(screen.getByText("5 columns wide by 6 rows tall")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Done" }));
    await waitFor(() => expect(document.getElementById("overview-edit-toggle")).toHaveFocus());

    const monthY = () =>
      document.querySelector<HTMLElement>('[data-card-kind="month-totals"]')?.dataset.cardY;
    const expand = screen.getByRole("button", { name: "Expand Credit utilization" });
    expand.focus();
    await user.click(expand);
    expect(monthY()).toBe("25");
    const collapse = screen.getByRole("button", { name: "Collapse Credit utilization" });
    expect(collapse).toBe(expand);
    expect(collapse).toHaveFocus();
    expect(collapse).toHaveAttribute("aria-expanded", "true");
    expect(collapse).toHaveAttribute("aria-controls", "overview-card-body-utilization");
    expect(document.getElementById("overview-card-body-utilization")).not.toBeNull();

    await user.click(collapse);
    expect(monthY()).toBe("20");
    expect(screen.getByRole("status")).toHaveTextContent(
      "Collapsed Credit utilization. 1 other card moved.",
    );
    expect(screen.getByRole("button", { name: "Expand Credit utilization" })).toHaveFocus();
  });

  it("keeps focus in the add-card library while cards are added one after another", async () => {
    const user = userEvent.setup();
    renderOverview();
    await user.click(screen.getByRole("button", { name: "Edit layout" }));
    await waitFor(() => expect(document.getElementById("overview-edit-panel")).toHaveFocus());
    await user.click(screen.getByRole("button", { name: "Add Top categories card" }));
    const merchants = screen.getByRole("button", { name: "Add Top merchants card" });
    await waitFor(() => expect(merchants).toHaveFocus());
    expect(screen.getByRole("status")).toHaveTextContent("Added Top categories card.");
    await user.click(merchants);
    const pace = screen.getByRole("button", { name: "Add Spending pace card" });
    await waitFor(() => expect(pace).toHaveFocus());
    await user.click(pace);
    const currencies = screen.getByRole("button", { name: "Add Other currencies card" });
    await waitFor(() => expect(currencies).toHaveFocus());
    await user.click(currencies);
    await waitFor(() => expect(document.getElementById("overview-edit-panel")).toHaveFocus());
    expect(screen.getByRole("status")).toHaveTextContent("Added Other currencies card.");
  });

  it("re-announces repeated blocked boundary keys while successful moves stay single-shot", async () => {
    const user = userEvent.setup();
    renderOverview();
    await user.click(screen.getByRole("button", { name: "Edit layout" }));
    await waitFor(() => expect(document.getElementById("overview-edit-panel")).toHaveFocus());
    const live = document.querySelector<HTMLElement>(".wealth-overview > span.sr-only");
    if (!live) throw new Error("overview live region missing");
    const records: string[] = [];
    const observer = new MutationObserver(() => records.push(live.textContent ?? ""));
    observer.observe(live, { childList: true, characterData: true, subtree: true });
    const boundary = "Net position is already in the top row.";
    const moveNet = screen.getByRole("button", { name: /^Move Net position\./ });
    moveNet.focus();

    await user.keyboard("{ArrowUp}");
    expect(live).toHaveTextContent(boundary);
    await waitFor(() => expect(records.filter((text) => text === boundary)).toHaveLength(1));

    // A newer blocked press clears and restores the same message so screen
    // readers get a fresh live-region mutation even when the text matches.
    await user.keyboard("{ArrowUp}{ArrowUp}{ArrowUp}");
    await waitFor(() => expect(records.filter((text) => text === boundary)).toHaveLength(4));

    await user.keyboard("{ArrowDown}");
    const moved = /Net position moved to column 1, row 2\./;
    await waitFor(() => expect(live.textContent).toMatch(moved));
    await waitFor(() =>
      expect(records.filter((text) => text.startsWith("Net position moved")).length).toBe(1),
    );
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(live.textContent).toMatch(moved);
    observer.disconnect();
  });

  it("cancels a pending boundary re-announcement when a newer layout message arrives", async () => {
    const user = userEvent.setup();
    renderOverview();
    await user.click(screen.getByRole("button", { name: "Edit layout" }));
    const live = document.querySelector<HTMLElement>(".wealth-overview > span.sr-only");
    if (!live) throw new Error("overview live region missing");
    const moveNet = screen.getByRole("button", { name: /^Move Net position\./ });
    moveNet.focus();

    fireEvent.keyDown(moveNet, { key: "ArrowUp" });
    expect(live).toHaveTextContent("Net position is already in the top row.");
    // The repeat clears the region and schedules a restore for the next frame.
    fireEvent.keyDown(moveNet, { key: "ArrowUp" });
    expect(live.textContent).toBe("");
    // A successful move supersedes it; the stale restore must never fire.
    fireEvent.keyDown(moveNet, { key: "ArrowDown" });
    expect(live).toHaveTextContent(/Net position moved to column 1, row 2\./);
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(live).toHaveTextContent(/Net position moved to column 1, row 2\./);
  });

  it("moves focus off the dismissed warning to the next attention action and announces it", async () => {
    const user = userEvent.setup();
    render(<DismissHarness />);
    await user.click(screen.getByRole("button", { name: "Expand Needs attention" }));
    expect(await screen.findByRole("heading", { name: "Needs attention" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Dismiss missing-balance warning" }));
    await waitFor(() => expect(document.activeElement).not.toBe(document.body));
    expect(screen.getByRole("button", { name: "Open connections" })).toHaveFocus();
    expect(screen.getByRole("status")).toHaveTextContent("Missing-balance warning dismissed.");
  });

  it("lets every payment behind the due total be inspected", async () => {
    renderOverview();

    const dueList = screen.getByRole("list", { name: "Upcoming payments" });
    expect(within(dueList).getAllByRole("listitem")).toHaveLength(4);

    await userEvent.click(screen.getByRole("button", { name: "Show all 7 payments" }));
    expect(
      within(screen.getByRole("list", { name: "Upcoming payments" })).getAllByRole("listitem"),
    ).toHaveLength(7);

    await userEvent.click(screen.getByRole("button", { name: "Show fewer" }));
    expect(
      within(screen.getByRole("list", { name: "Upcoming payments" })).getAllByRole("listitem"),
    ).toHaveLength(4);
  });

  it("says No USD cards when there are no USD cards", () => {
    const checking = mockDashboard("demo", "2026-10").overview.accounts.find((account) =>
      isDepositoryAccount(account.accountType),
    );
    if (!checking) throw new Error("fixture checking account missing");
    renderOverview("ledger", dashboardWithAccounts([checking]));

    expect(screen.getByText("No USD cards")).toBeInTheDocument();
    expect(screen.queryByText("No reported limits")).not.toBeInTheDocument();
  });

  it("offers Add account when the ledger has no accounts", () => {
    const dashboard = mockDashboard("demo", "2026-10");
    const empty = { ...dashboard, overview: { ...dashboard.overview, accounts: [] } };
    const { onAddAccount } = renderOverview("ledger", empty);
    expect(screen.getByRole("heading", { name: /Add your first account/ })).toBeInTheDocument();
    screen.getByRole("button", { name: "Add account" }).click();
    expect(onAddAccount).toHaveBeenCalledOnce();
  });

  it("does not call a completed month 'so far'", async () => {
    renderOverview("ledger", mockDashboard("demo", "2026-09"));

    await screen.findByRole("img", { name: /Monthly net spending/i });
    const trendLead = document.querySelector(".trend-summary-lead") as HTMLElement;
    expect(trendLead).toHaveTextContent("September 2026");
    expect(trendLead).not.toHaveTextContent(/so far/i);
    expect(await screen.findByText(/September spending was/)).toBeInTheDocument();
    expect(screen.queryByText(/September spending so far/)).not.toBeInTheDocument();
  });

  it("keeps the current-month so-far label when viewing the current month", () => {
    renderOverview("ledger", mockDashboard("demo", "2026-10"));
    expect(screen.getByText("This month so far")).toBeInTheDocument();
  });

  it("does not turn a EUR-only card into a USD zero position", () => {
    const eurCard = mockDashboard("demo", "2026-10").overview.accounts.find(
      (account) => account.currency === "EUR" && !isDepositoryAccount(account.accountType),
    );
    if (!eurCard) throw new Error("EUR card fixture missing");
    renderOverview("ledger", dashboardWithAccounts([eurCard]));

    const hero = screen.getByRole("region", { name: "Net position" });
    expect(hero.querySelector(".hero-value")).toHaveTextContent("Not reported");
    expect(within(hero).getByText("Only other-currency cards")).toBeInTheDocument();
    expect(
      within(hero).getAllByText("—", { selector: ".hero-mini strong" }).length,
    ).toBeGreaterThan(0);
    expect(screen.getByText("Only other-currency accounts")).toBeInTheDocument();
    expect(screen.getByText("No USD accounts in your net position")).toBeInTheDocument();
    expect(screen.queryByText(/Known balances total \$0\.00/)).not.toBeInTheDocument();
    expect(screen.queryByText("All reported balances are up to date")).not.toBeInTheDocument();
    const cardMini = Array.from(hero.querySelectorAll<HTMLElement>(".hero-mini")).find(
      (element) => element.querySelector(".hero-mini-label")?.textContent === "Card balances",
    );
    expect(cardMini?.querySelector("strong")).toHaveTextContent("—");
  });

  it("does not turn a EUR-only bank into a USD zero cash side", () => {
    const base = mockDashboard("demo", "2026-10").overview.accounts;
    const eurCard = base.find(
      (account) => account.currency === "EUR" && !isDepositoryAccount(account.accountType),
    );
    if (!eurCard) throw new Error("EUR fixture missing");
    const eurBank = {
      ...eurCard,
      accountId: "eur-only-bank",
      displayName: "Euro Checking",
      accountType: "checking",
      currentBalanceMinor: 125_000,
    };
    renderOverview("ledger", dashboardWithAccounts([eurBank]));

    const hero = screen.getByRole("region", { name: "Net position" });
    expect(within(hero).getByText("Only other-currency cash accounts")).toBeInTheDocument();
    expect(hero.querySelector(".hero-mini strong")).toHaveTextContent("—");
    expect(screen.queryByText("No cash accounts yet.")).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Open activity for Euro Checking" }),
    ).toHaveAccessibleDescription(/outside USD totals/);
    expect(screen.queryByText("All reported balances are up to date")).not.toBeInTheDocument();
  });

  it("separates all-excluded accounts from an empty ledger", () => {
    const base = mockDashboard("demo", "2026-10").overview.accounts;
    const checking = base.find((account) => isDepositoryAccount(account.accountType));
    const card = base.find((account) => !isDepositoryAccount(account.accountType));
    if (!checking || !card) throw new Error("fixture accounts missing");
    renderOverview(
      "ledger",
      dashboardWithAccounts([
        { ...checking, included: false },
        { ...card, included: false },
      ]),
    );

    expect(screen.getAllByText("All accounts are excluded from totals").length).toBeGreaterThan(0);
    expect(screen.queryByText("No accounts yet.")).not.toBeInTheDocument();
    expect(screen.queryByText("Known balances total $0.00")).not.toBeInTheDocument();
    expect(screen.queryByText("All reported balances are up to date")).not.toBeInTheDocument();
    const hero = screen.getByRole("region", { name: "Net position" });
    expect(hero.querySelector(".hero-value")).toHaveTextContent("Not reported");
    expect(
      screen.getByRole("button", { name: /Open activity for Everyday Checking/ }),
    ).toHaveAccessibleDescription(/excluded from totals/);
    expect(screen.getAllByText(/not in totals/i).length).toBeGreaterThan(0);
  });

  it("adds, collapses, moves, resizes, and removes cards in edit mode", async () => {
    const user = userEvent.setup();
    renderOverview();

    await user.click(screen.getByRole("button", { name: "Edit layout" }));
    expect(screen.getByRole("heading", { name: "Arrange your overview" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Tidy up" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Add Top merchants card" }));
    expect(screen.getByRole("heading", { name: "Top merchants" })).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Add Top merchants card" }),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Collapse Summary" }));
    expect(screen.queryByRole("heading", { name: "Summary" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Expand Summary" }));
    expect(screen.getByRole("heading", { name: "Summary" })).toBeInTheDocument();

    const heroResize = screen.getByRole("button", {
      name: /Resize Net position from the bottom right\. 7 columns by 7 rows\./,
    });
    heroResize.focus();
    await user.keyboard("{ArrowLeft}");
    expect(
      screen.getByRole("button", {
        name: /Resize Net position from the bottom right\. 6 columns by 7 rows\./,
      }),
    ).toBeInTheDocument();

    screen.getByRole("button", { name: /Move Top merchants\./ }).focus();
    await user.keyboard("{ArrowUp}");
    const topMerchants = document.querySelector<HTMLElement>('[data-card-kind="top-merchants"]');
    const monthTotals = document.querySelector<HTMLElement>('[data-card-kind="month-totals"]');
    expect(topMerchants?.dataset.cardY).toBe("20");
    expect(monthTotals?.dataset.cardY).toBe("26");

    await user.click(screen.getByRole("button", { name: "Remove Summary" }));
    expect(screen.queryByRole("heading", { name: "Summary" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add Summary card" })).toBeInTheDocument();
  });

  it("renders the optional cards with real data", async () => {
    const user = userEvent.setup();
    renderOverview();

    await user.click(screen.getByRole("button", { name: "Edit layout" }));
    for (const title of ["Top categories", "Top merchants", "Spending pace", "Other currencies"]) {
      await user.click(screen.getByRole("button", { name: `Add ${title} card` }));
    }
    expect(screen.getByRole("heading", { name: "Top categories" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Top merchants" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Spending pace" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Other currencies" })).toBeInTheDocument();
    expect(
      screen.getByRole("list", { name: "Top categories by gross spending" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Other-currency balances" })).toBeInTheDocument();
  });

  it("publishes layout changes for persistence when controlled", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <OverviewView
        dashboard={mockDashboard("demo", "2026-10")}
        theme={getTheme("ledger")}
        onAddAccount={vi.fn()}
        onOpenAccounts={vi.fn()}
        onOpenSettings={vi.fn()}
        onOpenTransactions={vi.fn()}
        overviewLayout={defaultOverviewLayout()}
        onOverviewLayoutChange={onChange}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Edit layout" }));
    await user.click(screen.getByRole("button", { name: "Add Top categories card" }));
    expect(onChange).toHaveBeenCalledOnce();
    const next = onChange.mock.calls[0][0] as OverviewLayout;
    expect(next.cards.some((card) => card.kind === "top-categories")).toBe(true);
  });

  it("keeps the arrangement when the theme changes", async () => {
    const user = userEvent.setup();
    const dashboard = mockDashboard("demo", "2026-10");
    const callbacks = renderOverview("ledger", dashboard);
    await user.click(screen.getByRole("button", { name: "Edit layout" }));
    await user.click(screen.getByRole("button", { name: "Remove Summary" }));
    await user.click(screen.getByRole("button", { name: "Add Spending pace card" }));
    await user.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.getByRole("heading", { name: "Spending pace" })).toBeInTheDocument();

    callbacks.rerender(
      <OverviewView
        dashboard={dashboard}
        theme={getTheme("graphite")}
        onAddAccount={callbacks.onAddAccount}
        onOpenAccounts={callbacks.onOpenAccounts}
        onOpenSettings={callbacks.onOpenSettings}
        onOpenTransactions={callbacks.onOpenTransactions}
      />,
    );
    expect(screen.queryByRole("heading", { name: "Summary" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Spending pace" })).toBeInTheDocument();
  });
});

describe("OverviewView layout safety and review routing", () => {
  it("confirms a customized layout reset, can cancel it, and can undo the exact prior arrangement", async () => {
    const user = userEvent.setup();
    renderOverview();
    await user.click(screen.getByRole("button", { name: "Edit layout" }));
    await user.click(screen.getByRole("button", { name: "Add Top categories card" }));
    await user.click(screen.getByRole("button", { name: "Remove Month totals" }));
    expect(document.querySelector(".overview-edit-status")).toHaveTextContent(
      "Removed Month totals.",
    );
    const snapshot = () =>
      Array.from(document.querySelectorAll<HTMLElement>(".overview-card")).map((element) =>
        [
          element.dataset.cardKind,
          element.dataset.cardX,
          element.dataset.cardY,
          element.dataset.cardWidth,
          element.dataset.cardHeight,
          element.className.replace(" is-editing", ""),
        ].join(":"),
      );
    const customized = snapshot();

    await user.click(screen.getByRole("button", { name: "Reset layout" }));
    expect(screen.getByRole("group", { name: "Confirm layout reset" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Top categories" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(snapshot()).toEqual(customized);
    await waitFor(() => expect(screen.getByRole("button", { name: "Reset layout" })).toHaveFocus());

    await user.click(screen.getByRole("button", { name: "Reset layout" }));
    await user.click(screen.getByRole("button", { name: "Reset", exact: true }));
    expect(screen.queryByRole("heading", { name: "Top categories" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Summary" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add Month totals card" })).toBeInTheDocument();
    expect(document.querySelector(".overview-edit-status")).toHaveTextContent(
      "Reset to the default card arrangement.",
    );

    await user.click(screen.getByRole("button", { name: "Undo" }));
    expect(snapshot()).toEqual(customized);
    expect(screen.getByRole("heading", { name: "Top categories" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add Month totals card" })).toBeInTheDocument();
    expect(document.querySelector(".overview-edit-status")).toHaveTextContent(
      "Restored the previous layout.",
    );
  });

  it("shows a visible no-op message when Tidy up has nothing to move", async () => {
    const user = userEvent.setup();
    renderOverview();
    await user.click(screen.getByRole("button", { name: "Edit layout" }));
    await user.click(screen.getByRole("button", { name: "Tidy up" }));
    expect(document.querySelector(".overview-edit-status")).toHaveTextContent(
      "No empty rows to tidy.",
    );
    expect(screen.getByRole("status")).toHaveTextContent("No empty rows to tidy.");
  });

  it("keeps the edit feedback row's footprint mounted so status changes do not shift a drag", async () => {
    const user = userEvent.setup();
    renderOverview();
    await user.click(screen.getByRole("button", { name: "Edit layout" }));
    const feedback = document.querySelector<HTMLElement>(".overview-edit-feedback");
    expect(feedback).toBeInTheDocument();
    // With no status or undo available, the row still renders an inert,
    // hidden Undo placeholder rather than collapsing and moving the grid.
    expect(within(feedback!).queryByRole("button", { name: "Undo" })).not.toBeInTheDocument();
    expect(feedback?.querySelector(".overview-edit-undo-placeholder")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Remove Summary" }));
    expect(within(feedback!).getByRole("button", { name: "Undo" })).toBeInTheDocument();
    expect(feedback?.querySelector(".overview-edit-undo-placeholder")).not.toBeInTheDocument();
  });

  it("undoes a card removal and restores its size, position, and collapsed state when re-added", async () => {
    const user = userEvent.setup();
    renderOverview();
    await user.click(screen.getByRole("button", { name: "Edit layout" }));

    const resize = screen.getByRole("button", {
      name: /^Resize Summary from the bottom right\. 5 columns by 7 rows\./,
    });
    fireEvent.keyDown(resize, { key: "ArrowLeft" });
    expect(
      screen.getByRole("button", {
        name: /^Resize Summary from the bottom right\. 4 columns by 7 rows\./,
      }),
    ).toBeInTheDocument();
    const summaryBefore = document.querySelector<HTMLElement>('[data-card-kind="summary"]');
    const summaryBeforeState = `${summaryBefore?.dataset.cardX},${summaryBefore?.dataset.cardY},${summaryBefore?.dataset.cardWidth},${summaryBefore?.dataset.cardHeight}`;

    await user.click(screen.getByRole("button", { name: "Remove Summary" }));
    await user.click(screen.getByRole("button", { name: "Undo" }));
    let summary = document.querySelector<HTMLElement>('[data-card-kind="summary"]');
    expect(
      `${summary?.dataset.cardX},${summary?.dataset.cardY},${summary?.dataset.cardWidth},${summary?.dataset.cardHeight}`,
    ).toBe(summaryBeforeState);

    await user.click(screen.getByRole("button", { name: "Remove Summary" }));
    await user.click(screen.getByRole("button", { name: "Add Summary card" }));
    summary = document.querySelector<HTMLElement>('[data-card-kind="summary"]');
    expect(
      `${summary?.dataset.cardX},${summary?.dataset.cardY},${summary?.dataset.cardWidth},${summary?.dataset.cardHeight}`,
    ).toBe(summaryBeforeState);

    // A collapsed card keeps that state too.
    await user.click(screen.getByRole("button", { name: "Remove Needs attention" }));
    await user.click(screen.getByRole("button", { name: "Add Needs attention card" }));
    expect(screen.getByRole("button", { name: "Expand Needs attention" })).toBeInTheDocument();
    expect(document.querySelector('[data-card-kind="attention"]')).toHaveClass("is-collapsed");
  });

  it("routes the missing-balance Review balances action to Settings Accounts", async () => {
    const user = userEvent.setup();
    const base = mockDashboard("demo", "2026-10").overview.accounts.find((account) =>
      isDepositoryAccount(account.accountType),
    );
    if (!base) throw new Error("fixture checking account missing");
    const onOpenSettingsAccounts = vi.fn();
    const onOpenAccounts = vi.fn();
    renderOverview(
      "ledger",
      dashboardWithAccounts([
        {
          ...base,
          accountId: "blank-cash",
          displayName: "Blank Checking",
          currentBalanceMinor: null,
        },
      ]),
      { onOpenSettingsAccounts, onOpenAccounts },
    );
    await user.click(screen.getByRole("button", { name: "Expand Needs attention" }));
    const attention = screen.getByRole("region", { name: "Needs attention" });
    expect(
      within(attention).getByText(/Edit a manual bank account in Settings → Accounts/),
    ).toBeInTheDocument();
    await user.click(within(attention).getByRole("button", { name: "Review balances" }));
    expect(onOpenSettingsAccounts).toHaveBeenCalledOnce();
    expect(onOpenAccounts).not.toHaveBeenCalled();
  });

  it("hides every Add account action when the demo ledger is read-only", () => {
    const dashboard = mockDashboard("demo", "2026-10");
    const empty = {
      ...dashboard,
      overview: {
        ...dashboard.overview,
        accounts: [],
        balances: {
          ...dashboard.overview.balances,
          cardAccountsWithBalance: 0,
          cardAccountsMissingBalance: 0,
          cashAccountsWithBalance: 0,
          cashAccountsMissingBalance: 0,
        },
      },
    };
    const { onAddAccount } = renderOverview("ledger", empty, { readOnly: true });
    expect(screen.getByRole("heading", { name: /Add your first account/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add account" })).not.toBeInTheDocument();
    expect(screen.getByText("Demo accounts are read-only.")).toBeInTheDocument();
    expect(onAddAccount).not.toHaveBeenCalled();
  });

  it("hides the header Add account action in read-only mode while keeping normal mode wired", () => {
    renderOverview("ledger", mockDashboard("demo", "2026-10"), { readOnly: true });
    expect(screen.queryByRole("button", { name: "Add account" })).not.toBeInTheDocument();
  });
});
