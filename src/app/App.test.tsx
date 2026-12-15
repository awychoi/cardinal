import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "./App";
import { __resetMockBridge, __setMockSettings, __setMockVaultState } from "../mocks/bridge";
import { archiveMockAccount, createMockAccount, mockAccounts, mockDashboard } from "../mocks/data";
import { command } from "../lib/bridge";

async function unlock() {
  const user = userEvent.setup();
  render(<App />);
  expect(await screen.findByText(/Your encrypted ledger is locked/)).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Unlock vault" }));
  expect(await screen.findByRole("heading", { name: "Overview" })).toBeInTheDocument();
  return user;
}

describe("app shell", () => {
  beforeEach(() => {
    window.localStorage.clear();
    __resetMockBridge();
    __setMockSettings({ onboardingCompleted: true });
    __setMockVaultState({ vaultExists: true, unlocked: false });
  });

  it("starts locked with no password input and a native-sheet explanation", async () => {
    render(<App />);
    expect(await screen.findByText(/Your encrypted ledger is locked/)).toBeInTheDocument();
    expect(document.querySelector("input[type='password']")).toBeNull();
    expect(screen.getByText(/native macOS sheet/i)).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Cardinal" })).toBeInTheDocument();
  });

  it("offers vault creation when no vault exists", async () => {
    __setMockVaultState({ vaultExists: false, unlocked: false });
    const user = userEvent.setup();
    render(<App />);
    expect(await screen.findByText(/Create your encrypted ledger/)).toBeInTheDocument();
    expect(screen.getByText(/no recovery if you lose it/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Create vault/ }));
    expect(await screen.findByRole("heading", { name: "Overview" })).toBeInTheDocument();
  });

  it("unlocks through the typed bridge and shows the secure shell", async () => {
    await unlock();
    expect(screen.getByText(/No provider connected/)).toBeInTheDocument();
    expect(screen.getByText(/Mock desktop bridge/)).toBeInTheDocument();
    await waitFor(() => expect(document.getElementById("main-content")).toHaveFocus());
  });

  it("locks again and clears the unlocked view", async () => {
    const user = await unlock();
    await user.click(screen.getByRole("button", { name: "Lock now" }));
    expect(await screen.findByText(/Your encrypted ledger is locked/)).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Overview" })).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("heading", { level: 1 })).toHaveFocus());
  });

  it("offers a focus-visible skip link and moves focus into main on view changes", async () => {
    const user = await unlock();
    const skip = screen.getByRole("link", { name: "Skip to content" });
    skip.focus();
    expect(skip).toHaveFocus();
    await user.click(skip);
    expect(document.getElementById("main-content")).toHaveFocus();

    const nav = screen.getByRole("navigation", { name: "Primary" });
    await user.click(within(nav).getByRole("button", { name: "Accounts" }));
    expect(await screen.findByRole("heading", { name: "Accounts", level: 1 })).toBeInTheDocument();
    await waitFor(() => expect(document.getElementById("main-content")).toHaveFocus());
  });

  it("stores only the non-sensitive theme id in browser storage", async () => {
    await unlock();
    await waitFor(() => expect(window.localStorage.getItem("cardinal.theme")).toBe("blueprint"));
    expect(Object.keys(window.localStorage)).toEqual(["cardinal.theme"]);
    expect(Object.keys(window.sessionStorage)).toEqual([]);
    expect(window.location.href).not.toMatch(/passphrase|token|secret/i);
  });

  it("uses the remembered theme before the vault is unlocked", async () => {
    window.localStorage.setItem("cardinal.theme", "arcade");
    render(<App />);
    expect(await screen.findByText(/Your encrypted ledger is locked/)).toBeInTheDocument();
    await waitFor(() => expect(document.documentElement.dataset.skin).toBe("arcade"));
  });

  it("persists a theme selected in encrypted settings", async () => {
    __setMockSettings({ themeId: "arcade", onboardingCompleted: true });
    await unlock();
    await waitFor(() => expect(window.localStorage.getItem("cardinal.theme")).toBe("arcade"));
  });

  it("toggles appearance through encrypted settings", async () => {
    const user = await unlock();
    const toggle = screen.getByRole("button", { name: /appearance/i });
    await user.click(toggle);
    await waitFor(() => expect(document.documentElement.dataset.theme).toBe("light"));
    expect(Object.keys(window.localStorage)).toEqual(["cardinal.theme"]);
  });

  it("describes other-currency-only accounts without a false empty or zero state", async () => {
    for (const account of mockAccounts()) archiveMockAccount(account.id, true);
    createMockAccount({
      issuer: "Local Bank",
      displayName: "Euro Checking",
      lastFour: null,
      accountType: "checking",
      currency: "EUR",
      creditLimit: null,
      currentBalance: "1250.00",
      includeInOverview: true,
    });

    await unlock();
    const side = document.querySelector(".side-net") as HTMLElement;
    expect(side).toHaveTextContent("No USD accounts in your net position");
    expect(side).not.toHaveTextContent("No accounts yet");
    expect(side.querySelector(".side-net-value")).toHaveTextContent("—");
    expect(side.querySelector(".side-net-split")).not.toHaveTextContent("$0.00");
    const sidebar = screen.getByRole("complementary", { name: "Sidebar" });
    expect(within(sidebar).getByText("No cards tracked")).toBeInTheDocument();
  });

  it("separates all-excluded accounts from an empty ledger in the sidebar", async () => {
    for (const account of mockAccounts()) archiveMockAccount(account.id, true);
    createMockAccount({
      issuer: "Local Bank",
      displayName: "Excluded Checking",
      lastFour: null,
      accountType: "checking",
      currency: "USD",
      creditLimit: null,
      currentBalance: "1250.00",
      includeInOverview: false,
    });

    await unlock();
    const side = document.querySelector(".side-net") as HTMLElement;
    expect(side).toHaveTextContent("All accounts are excluded from totals");
    expect(side).not.toHaveTextContent("No accounts yet");
    expect(side.querySelector(".side-net-value")).toHaveTextContent("—");
    expect(side.querySelector(".side-net-split")).not.toHaveTextContent("$0.00");
  });

  it("names an empty sidebar side instead of reporting it unknown", async () => {
    for (const account of mockAccounts()) archiveMockAccount(account.id, true);
    createMockAccount({
      issuer: "Chase",
      displayName: "Euro Card",
      lastFour: "1234",
      accountType: "credit_card",
      currency: "EUR",
      creditLimit: "5000.00",
      currentBalance: "100.00",
      includeInOverview: true,
    });

    await unlock();
    const sidebar = screen.getByRole("complementary", { name: "Sidebar" });
    expect(within(sidebar).getByText("No cash accounts")).toBeInTheDocument();
    expect(within(sidebar).queryByText("Not reported")).not.toBeInTheDocument();
  });

  it("matches the nav badge, ledger meta, and all-rows detail on mixed currencies", async () => {
    const user = await unlock();
    const dashboard = mockDashboard("real", "2026-10");
    expect(dashboard.summary.otherCurrencyRowCount).toBeGreaterThan(0);

    const nav = screen.getByRole("navigation", { name: "Primary" });
    const transactionsNav = within(nav).getByRole("button", { name: "Transactions" });
    expect(transactionsNav.querySelector(".nav-count")).toHaveTextContent(
      String(dashboard.summary.rowCount),
    );

    await user.click(transactionsNav);
    expect(await screen.findByRole("heading", { name: "Transactions" })).toBeInTheDocument();
    await waitFor(() =>
      expect(document.querySelector(".ledger-meta")).toHaveTextContent(
        `${dashboard.summary.rowCount} rows`,
      ),
    );

    await user.click(within(nav).getByRole("button", { name: "Overview" }));
    await user.click(await screen.findByRole("button", { name: "Expand Month totals" }));
    expect(screen.getByText("Pending rows · all currencies")).toBeInTheDocument();
    const allRows = screen.getByText("All rows · all currencies").closest("div") as HTMLElement;
    expect(allRows).toHaveTextContent(String(dashboard.summary.rowCount));
  });

  it("keeps a customized overview through view changes, theme changes, and a lock cycle", async () => {
    const user = await unlock();
    await user.click(screen.getByRole("button", { name: "Edit layout" }));
    await user.click(screen.getByRole("button", { name: "Remove Summary" }));
    await user.click(screen.getByRole("button", { name: "Add Top merchants card" }));
    await user.click(screen.getByRole("button", { name: "Done" }));

    await waitFor(async () => {
      const { settings } = await command("settings_get", {});
      expect(settings.overviewLayout?.cards.some((card) => card.kind === "summary")).toBe(false);
      expect(settings.overviewLayout?.cards.some((card) => card.kind === "top-merchants")).toBe(
        true,
      );
    });

    const nav = screen.getByRole("navigation", { name: "Primary" });
    await user.click(within(nav).getByRole("button", { name: "Accounts" }));
    expect(await screen.findByRole("heading", { name: "Accounts", level: 1 })).toBeInTheDocument();
    await user.click(within(nav).getByRole("button", { name: "Overview" }));
    expect(screen.queryByRole("heading", { name: "Summary" })).not.toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: "Top merchants" })).toBeInTheDocument();

    // Two toggles always land on dark, whichever appearance the test OS reports.
    await user.click(screen.getByRole("button", { name: /appearance/i }));
    await user.click(screen.getByRole("button", { name: /appearance/i }));
    await waitFor(() => expect(document.documentElement.dataset.theme).toBe("dark"));
    expect(screen.queryByRole("heading", { name: "Summary" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Top merchants" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Lock now" }));
    await user.click(await screen.findByRole("button", { name: "Unlock vault" }));
    expect(await screen.findByRole("heading", { name: "Top merchants" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Summary" })).not.toBeInTheDocument();
  });

  it("keeps expansion restore provenance across a view switch and multiple expansions", async () => {
    const user = await unlock();
    const nav = screen.getByRole("navigation", { name: "Primary" });
    const monthY = () =>
      document.querySelector<HTMLElement>('[data-card-kind="month-totals"]')?.dataset.cardY;

    expect(monthY()).toBe("20");
    await user.click(screen.getByRole("button", { name: "Expand Credit utilization" }));
    expect(monthY()).toBe("25");

    await user.click(within(nav).getByRole("button", { name: "Transactions" }));
    expect(
      await screen.findByRole("heading", { name: "Transactions", level: 1 }),
    ).toBeInTheDocument();
    await user.click(within(nav).getByRole("button", { name: "Overview" }));
    expect(await screen.findByRole("heading", { name: "Overview", level: 1 })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Collapse Credit utilization" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Collapse Credit utilization" }));
    expect(monthY()).toBe("20");

    // Two expansions collapsing in either order still return the displaced
    // card to its original row.
    await user.click(screen.getByRole("button", { name: "Expand Credit utilization" }));
    await user.click(screen.getByRole("button", { name: "Expand Needs attention" }));
    expect(monthY()).toBe("25");
    await user.click(screen.getByRole("button", { name: "Collapse Needs attention" }));
    await user.click(screen.getByRole("button", { name: "Collapse Credit utilization" }));
    expect(monthY()).toBe("20");
  });

  it("walks the onboarding wizard by skipping every optional step", async () => {
    __setMockSettings({ onboardingCompleted: false });
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole("button", { name: "Unlock vault" }));
    expect(await screen.findByText("Connect your bank.")).toBeInTheDocument();
    expect(screen.getByText(/macOS Keychain/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Continue without a bank" }));
    expect(await screen.findByText("Set your reporting timezone.")).toBeInTheDocument();
    expect(screen.getByText(/Detected from this Mac/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByText("You're all set.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Finish setup" }));
    expect(await screen.findByRole("heading", { name: "Overview" })).toBeInTheDocument();
  });

  it("adds an account through the onboarding wizard", async () => {
    __setMockSettings({ onboardingCompleted: false });
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole("button", { name: "Unlock vault" }));
    await screen.findByText("Connect your bank.");
    await user.click(screen.getByRole("button", { name: "Add an account manually" }));
    expect(await screen.findByText("Add an account manually.")).toBeInTheDocument();
    await user.type(screen.getByLabelText("Issuer"), "Chase");
    await user.type(screen.getByLabelText("Display name"), "Wizard Card");
    await user.type(screen.getByLabelText(/Last four/), "1234");
    await user.click(screen.getByRole("button", { name: "Add account" }));
    expect(await screen.findByText("Set your reporting timezone.")).toBeInTheDocument();
    expect(screen.getByText(/Added Wizard Card/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Continue" }));
    await user.click(await screen.findByRole("button", { name: "Finish setup" }));
    expect(await screen.findByRole("heading", { name: "Overview" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Settings" }));
    const primaryNav = screen.getByRole("navigation", { name: "Primary" });
    await user.click(within(primaryNav).getByRole("button", { name: "Accounts" }));
    expect((await screen.findAllByText("Wizard Card", { exact: true })).length).toBeGreaterThan(0);
  });

  it("saves Plaid credentials through the onboarding credential step", async () => {
    __setMockSettings({ onboardingCompleted: false });
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole("button", { name: "Unlock vault" }));
    await screen.findByText("Connect your bank.");
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /Add Sandbox credentials/ })).toBeEnabled(),
    );
    await user.click(screen.getByRole("button", { name: /Add Sandbox credentials/ }));
    expect(
      await screen.findByText(/Sandbox credentials saved to the macOS Keychain/),
    ).toBeInTheDocument();
    expect(screen.getByText("Stored in Keychain")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Continue" }));
    await screen.findByText("Set your reporting timezone.");
    await user.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByText(/Sandbox credentials \(Keychain\)/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Finish setup" }));
    expect(await screen.findByRole("heading", { name: "Overview" })).toBeInTheDocument();
  });

  it("routes every Add account entry point straight into the create form", async () => {
    const user = await unlock();
    const primary = screen.getByRole("navigation", { name: "Primary" });

    await user.click(screen.getByRole("button", { name: "Add account" }));
    let heading = await screen.findByRole("heading", { name: "Add an account" });
    await waitFor(() => expect(heading).toHaveFocus());
    expect(screen.queryByRole("heading", { name: "All accounts" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    await user.click(within(primary).getByRole("button", { name: "Accounts" }));
    await screen.findByRole("heading", { name: "Accounts", level: 1 });
    await user.click(screen.getByRole("button", { name: "Add account", exact: true }));
    heading = await screen.findByRole("heading", { name: "Add an account" });
    await waitFor(() => expect(heading).toHaveFocus());
    expect(screen.queryByRole("heading", { name: "All accounts" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    const sidebar = screen.getByRole("complementary", { name: "Sidebar" });
    await user.click(within(sidebar).getByRole("button", { name: "Add an account" }));
    heading = await screen.findByRole("heading", { name: "Add an account" });
    await waitFor(() => expect(heading).toHaveFocus());
    expect(screen.queryByRole("heading", { name: "All accounts" })).not.toBeInTheDocument();
  });

  it("opens Add account from the sidebar while Settings is already mounted", async () => {
    const user = await unlock();
    const primary = screen.getByRole("navigation", { name: "Primary" });
    await user.click(within(primary).getByRole("button", { name: "Settings" }));
    const settingsNav = screen.getByRole("navigation", { name: "Settings sections" });
    await user.click(within(settingsNav).getByRole("button", { name: "About" }));
    await screen.findByRole("heading", { name: "About" });

    const sidebar = screen.getByRole("complementary", { name: "Sidebar" });
    await user.click(within(sidebar).getByRole("button", { name: "Add an account" }));
    const heading = await screen.findByRole("heading", { name: "Add an account" });
    await waitFor(() => expect(heading).toHaveFocus());
    expect(screen.queryByRole("heading", { name: "All accounts" })).not.toBeInTheDocument();

    // Consuming the target means a later manual section change sticks.
    await user.click(within(settingsNav).getByRole("button", { name: "About" }));
    await screen.findByRole("heading", { name: "About" });
    await waitFor(() =>
      expect(within(settingsNav).getByRole("button", { name: "About" })).toHaveAttribute(
        "aria-current",
        "page",
      ),
    );
  });

  it("updates all theme previews when the appearance mode changes", async () => {
    const user = await unlock();
    const primary = screen.getByRole("navigation", { name: "Primary" });
    await user.click(within(primary).getByRole("button", { name: "Settings" }));
    const previews = () =>
      Array.from(document.querySelectorAll<HTMLElement>(".theme-preview")).map(
        (element) => element.style.background,
      );
    await waitFor(() => expect(document.documentElement.dataset.theme).toBe("light"));
    const light = previews();
    expect(light).toHaveLength(5);

    const modeGroup = screen.getByRole("group", { name: "Appearance mode" });
    await user.click(within(modeGroup).getByRole("button", { name: "Dark" }));
    await waitFor(() => expect(document.documentElement.dataset.theme).toBe("dark"));
    const dark = previews();
    expect(dark).not.toEqual(light);
    for (let index = 0; index < light.length; index += 1) {
      expect(dark[index]).not.toBe(light[index]);
    }

    await user.click(within(modeGroup).getByRole("button", { name: "Light" }));
    await waitFor(() => expect(previews()).toEqual(light));
  });

  it("confirms Reset demo data from About, stays in About, and hides Reopen demo", async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole("button", { name: /Open demo/ }));
    expect(await screen.findByRole("heading", { name: "Overview" })).toBeInTheDocument();
    const primary = screen.getByRole("navigation", { name: "Primary" });
    await user.click(within(primary).getByRole("button", { name: "Settings" }));
    const settingsNav = screen.getByRole("navigation", { name: "Settings sections" });
    await user.click(within(settingsNav).getByRole("button", { name: "About" }));
    await screen.findByRole("heading", { name: "About" });
    expect(screen.queryByRole("button", { name: "Reopen demo" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Reset demo data" }));
    expect(screen.getByText("Reset demo data?")).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Reset", exact: true })).toHaveFocus(),
    );
    await user.click(screen.getByRole("button", { name: "Reset", exact: true }));
    expect(await screen.findByText("Demo data was recreated.")).toBeInTheDocument();
    expect(within(settingsNav).getByRole("button", { name: "About" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(screen.getByRole("heading", { name: "About" })).toBeInTheDocument();
  });

  it("resets scroll and focuses the heading when switching Settings sections", async () => {
    const user = await unlock();
    const primary = screen.getByRole("navigation", { name: "Primary" });
    await user.click(within(primary).getByRole("button", { name: "Settings" }));
    const settingsNav = screen.getByRole("navigation", { name: "Settings sections" });
    const scroll = vi.spyOn(window, "scrollTo");

    scroll.mockClear();
    await user.click(within(settingsNav).getByRole("button", { name: "Accounts" }));
    await waitFor(() =>
      expect(screen.getByRole("heading", { name: "Accounts & data" })).toHaveFocus(),
    );
    expect(scroll).toHaveBeenCalledWith({ top: 0, behavior: "auto" });

    scroll.mockClear();
    await user.click(within(settingsNav).getByRole("button", { name: "About" }));
    await waitFor(() => expect(screen.getByRole("heading", { name: "About" })).toHaveFocus());
    expect(scroll).toHaveBeenCalledWith({ top: 0, behavior: "auto" });

    const events = within(settingsNav).getByRole("button", { name: "Security events" });
    events.focus();
    await user.keyboard("{Enter}");
    await waitFor(() =>
      expect(screen.getByRole("heading", { name: "Security events" })).toHaveFocus(),
    );
  });

  it("uses readable labels and no implementation copy on user surfaces", async () => {
    const user = await unlock();
    const primary = screen.getByRole("navigation", { name: "Primary" });
    await user.click(within(primary).getByRole("button", { name: "Settings" }));
    const settingsNav = screen.getByRole("navigation", { name: "Settings sections" });
    await user.click(within(settingsNav).getByRole("button", { name: "Appearance" }));
    await screen.findByRole("heading", { name: "Appearance" });
    expect(document.body.textContent ?? "").not.toMatch(/src\/themes|Rust/);

    await user.click(within(settingsNav).getByRole("button", { name: "Accounts" }));
    const table = await screen.findByRole("table", { name: "Your accounts" });
    expect(within(table).getAllByText("Demo").length).toBeGreaterThan(0);
    expect(within(table).queryByText("demo")).not.toBeInTheDocument();

    await user.click(within(settingsNav).getByRole("button", { name: "Security events" }));
    expect((await screen.findAllByText("Vault unlocked")).length).toBeGreaterThan(0);
    expect(screen.queryByText("unlock_success")).not.toBeInTheDocument();
  });

  it("labels a checking-account transaction detail as Account rather than Card", async () => {
    const user = await unlock();
    const primary = screen.getByRole("navigation", { name: "Primary" });
    await user.click(within(primary).getByRole("button", { name: "Transactions" }));
    expect(await screen.findByRole("heading", { name: "Transactions" })).toBeInTheDocument();
    await user.type(await screen.findByLabelText("Search transactions"), "Pending Coffee");
    const details = await screen.findByRole(
      "button",
      { name: /^View details for Pending Coffee/ },
      { timeout: 3000 },
    );
    await user.click(details);
    const panel = await screen.findByRole("region", { name: /Pending Coffee/ });
    await waitFor(() => expect(within(panel).getByText("Account")).toBeInTheDocument());
    expect(within(panel).queryByText("Card")).not.toBeInTheDocument();
    expect(await within(panel).findByText("Demo")).toBeInTheDocument();
  });

  it("shows real cipher, KDF, and security events in settings", async () => {
    const user = await unlock();
    await user.click(screen.getByRole("button", { name: "Settings" }));
    await user.click(screen.getByRole("button", { name: "About" }));
    expect(await screen.findByText("SQLCipher")).toBeInTheDocument();
    expect(screen.getAllByText(/4\.6\.1 community/).length).toBeGreaterThan(0);
    expect(screen.getByText(/Argon2id/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Security events" }));
    expect((await screen.findAllByText("Vault unlocked")).length).toBeGreaterThan(0);
    expect(document.querySelector("input[type='password']")).toBeNull();
    expect(document.body.textContent ?? "").not.toContain("correct horse");
    expect(document.body.textContent ?? "").not.toContain("sentinel");
  });
});
