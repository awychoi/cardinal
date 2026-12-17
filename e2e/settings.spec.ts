import { test, expect } from "@playwright/test";
import {
  openAccountsTab,
  openLocked,
  openPrimaryView,
  openSettingsSection,
  openUnlocked,
} from "./helpers";

test.describe("settings sections (browser mock)", () => {
  test("renders one section at a time and keeps controls reachable", async ({ page }) => {
    await openUnlocked(page);
    await openAccountsTab(page, "All accounts");
    await expect(page.getByRole("heading", { name: "All accounts" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Backups & recovery" })).toHaveCount(0);

    await page.getByRole("button", { name: "Backups & recovery", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Backups & recovery" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "All accounts" })).toHaveCount(0);

    await page.getByRole("button", { name: "Lock & idle", exact: true }).click();
    await expect(page.getByLabel("When the window closes")).toBeVisible();

    await page.getByRole("button", { name: "About", exact: true }).click();
    await expect(page.getByRole("heading", { name: "About" })).toBeVisible();
    await expect(page.getByText(/4\.6\.1 community/).first()).toBeVisible();
  });

  test("navigation layout is independent of the theme", async ({ page }) => {
    await openUnlocked(page);
    await expect(page.locator(".app")).toHaveAttribute("data-nav", "sidebar");

    await page.getByRole("button", { name: "Settings", exact: true }).click();
    const navigation = page.getByRole("group", { name: "Navigation layout" });
    await navigation.getByRole("button", { name: "Top bar" }).click();
    await expect(page.locator(".app")).toHaveAttribute("data-nav", "topbar");
    await expect(page.locator(".app")).toHaveClass(/app-topbar/);
    await expect(page.locator(".sidebar")).toHaveCount(0);

    // Ledger used to force a sidebar; it must keep the chosen top bar.
    await page.locator(".theme-card", { hasText: "Ledger" }).click();
    await expect(page.locator(".app")).toHaveAttribute("data-nav", "topbar");
    await expect(page.locator(".sidebar")).toHaveCount(0);

    // Graphite used to force a top bar; it must keep the chosen sidebar.
    await navigation.getByRole("button", { name: "Sidebar" }).click();
    await expect(page.locator(".app")).toHaveAttribute("data-nav", "sidebar");
    await page.locator(".theme-card", { hasText: "Graphite" }).click();
    await expect(page.locator(".app")).toHaveAttribute("data-nav", "sidebar");
    await expect(page.locator(".sidebar")).toBeVisible();
    await page.getByRole("button", { name: "Overview", exact: true }).click();
    await expect(page.locator(".app")).toHaveClass(/app-sidebar/);
  });

  test("shows the maker credit on the locked gate, About and sidebar", async ({ page }) => {
    await openLocked(page);
    await expect(page.locator(".vault-maker")).toContainText("Made by Wai Yin Choi");
    await expect(page.locator(".vault-maker")).toContainText("wychoi.com");

    await page.getByRole("button", { name: "Unlock vault" }).click();
    await page.getByRole("heading", { name: "Overview" }).waitFor();
    await expect(page.locator(".footer")).toHaveCount(0);
    const credit = page.locator(".side-version");
    await expect(credit).toContainText("by awychoi");
    await expect(credit.getByRole("button", { name: "wychoi.com" })).toBeVisible();

    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.getByRole("button", { name: "About", exact: true }).click();
    const creditLine = page.locator(".about-maker");
    await expect(creditLine).toContainText("Made by Wai Yin Choi");
    await expect(creditLine.locator("img")).toHaveCount(0);
    await expect(creditLine.getByRole("button", { name: "wychoi.com" })).toBeVisible();
    await expect(page.locator(".maker-card")).toHaveCount(0);
  });

  test("detects and persists a reporting timezone from the friendly dropdown", async ({ page }) => {
    await openUnlocked(page);
    await openSettingsSection(page, "Lock & idle");
    const select = page.getByRole("combobox", { name: "Reporting timezone", exact: true });
    await expect(select).toBeVisible();
    await expect(
      page.getByText(/This Mac reports|could not detect this Mac's timezone/),
    ).toBeVisible();
    await expect(select.locator("option[value='America/New_York']")).toContainText(
      "America/New_York",
    );
    await select.selectOption("America/Los_Angeles");
    await page.getByRole("button", { name: "Save timezone" }).click();
    await expect(page.getByText("Saved.")).toBeVisible();
    await page.getByRole("button", { name: "Overview" }).click();
    await openSettingsSection(page, "Lock & idle");
    await expect(
      page.getByRole("combobox", { name: "Reporting timezone", exact: true }),
    ).toHaveValue("America/Los_Angeles");
  });

  test("demo keeps the safe sections and hides real-vault sections", async ({ page }) => {
    await openLocked(page);
    await page.getByRole("button", { name: /Open demo/ }).click();
    await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
    await page.getByRole("button", { name: "Settings", exact: true }).click();

    const settingsNav = page.getByRole("navigation", { name: "Settings sections" });
    for (const label of ["Appearance", "Lock & idle", "Accounts", "Security events", "About"]) {
      await expect(settingsNav.getByRole("button", { name: label, exact: true })).toBeVisible();
    }
    for (const label of [
      "Connections & sync",
      "Backups & recovery",
      "Merchant rules",
      "Import & export",
    ]) {
      await expect(page.getByRole("button", { name: label, exact: true })).toHaveCount(0);
    }
    await openAccountsTab(page, "All accounts");
    await expect(page.getByRole("tab", { name: "All accounts", exact: true })).toBeVisible();
    await expect(page.getByRole("tab", { name: "Bank connections", exact: true })).toHaveCount(0);
    await expect(page.getByRole("tab", { name: "CSV import", exact: true })).toHaveCount(0);
  });

  test("sidebar Add account opens the create form while Settings is already mounted", async ({
    page,
  }) => {
    await openUnlocked(page);
    await openSettingsSection(page, "Appearance");
    const sidebarAdd = page.locator(".side-add");
    await sidebarAdd.click();
    await expect(page.locator("#accounts-title")).toHaveText("Add an account");
    await expect(page.locator("#accounts-title")).toBeFocused();
    await expect(page.getByRole("tab", { name: "All accounts", exact: true })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(page.locator(".accounts-table")).toHaveCount(0);
    await page.getByRole("button", { name: "Cancel" }).click();

    await page.getByRole("tab", { name: "Bank connections", exact: true }).click();
    await sidebarAdd.click();
    await expect(page.locator("#accounts-title")).toHaveText("Add an account");
    await expect(page.locator("#accounts-title")).toBeFocused();
    await expect(page.getByRole("tab", { name: "All accounts", exact: true })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await page.getByRole("button", { name: "Cancel" }).click();

    // Repeated activation from the list opens the form again, and a manual
    // section change afterwards is not pulled back by the consumed target.
    await sidebarAdd.click();
    await expect(page.locator("#accounts-title")).toHaveText("Add an account");
    await expect(page.locator("#accounts-title")).toBeFocused();
    const settingsNav = page.getByRole("navigation", { name: "Settings sections" });
    await settingsNav.getByRole("button", { name: "About", exact: true }).click();
    await expect(page.getByRole("heading", { name: "About" })).toBeVisible();
    await expect(settingsNav.getByRole("button", { name: "About", exact: true })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  test("demo mode exposes no enabled Add-account action on Overview, Accounts, or the sidebar", async ({
    page,
  }) => {
    await openLocked(page);
    await page.getByRole("button", { name: /Open demo/ }).click();
    await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Add account", exact: true })).toHaveCount(0);
    await expect(page.locator(".side-add")).toHaveCount(0);

    await openPrimaryView(page, "Accounts");
    await expect(page.getByRole("heading", { name: "Accounts", exact: true })).toBeVisible();
    await expect(page.locator(".side-add-note")).toHaveText("Demo accounts are read-only.");
    await expect(
      page.getByRole("button", { name: /Add account|Add a bank account|Add a card/ }),
    ).toHaveCount(0);
    await expect(page.locator(".accounts-readonly-note")).toBeVisible();
  });

  test("theme previews follow the appearance mode without selecting a theme", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await openUnlocked(page);
    await openSettingsSection(page, "Appearance");
    const modeGroup = page.getByRole("group", { name: "Appearance mode" });
    await modeGroup.getByRole("button", { name: "System" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    const previews = page.locator(".theme-preview");
    const backgrounds = () =>
      previews.evaluateAll((elements) =>
        elements.map((element) => getComputedStyle(element).backgroundColor),
      );
    const light = await backgrounds();
    expect(light).toHaveLength(5);

    await modeGroup.getByRole("button", { name: "Dark" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    const dark = await backgrounds();
    expect(dark).toHaveLength(5);
    for (let index = 0; index < light.length; index += 1) {
      expect(dark[index]).not.toBe(light[index]);
    }

    await modeGroup.getByRole("button", { name: "Light" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    expect(await backgrounds()).toEqual(light);

    // A live OS preference change resolves system mode and repaints previews.
    await modeGroup.getByRole("button", { name: "System" }).click();
    await page.emulateMedia({ colorScheme: "dark" });
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    expect(await backgrounds()).toEqual(dark);
    await page.emulateMedia({ colorScheme: "light" });
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    expect(await backgrounds()).toEqual(light);
  });

  test("Settings section changes reset scroll and focus the new heading", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 760 });
    await openUnlocked(page);
    await openSettingsSection(page, "Accounts");
    await expect(page.locator("#accounts-hub-title")).toBeFocused();
    await page.evaluate(() => window.scrollTo(0, 500));
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(100);

    const settingsNav = page.getByRole("navigation", { name: "Settings sections" });
    await settingsNav.getByRole("button", { name: "About", exact: true }).click();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
    await expect(page.locator("#about-title")).toBeFocused();
    const headingBox = await page.locator("#about-title").boundingBox();
    const headerBox = await page.locator(".header").boundingBox();
    expect(headingBox?.y ?? 0).toBeGreaterThanOrEqual(
      (headerBox?.y ?? 0) + (headerBox?.height ?? 0),
    );

    await settingsNav.getByRole("button", { name: "Accounts", exact: true }).click();
    await page.evaluate(() => window.scrollTo(0, 500));
    const eventsButton = settingsNav.getByRole("button", { name: "Security events", exact: true });
    await eventsButton.focus();
    await page.keyboard.press("Enter");
    await expect(page.locator("#events-title")).toBeFocused();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  });

  test("Reset demo data from About confirms, stays in About, and offers no Reopen demo", async ({
    page,
  }) => {
    await openLocked(page);
    await page.getByRole("button", { name: /Open demo/ }).click();
    await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    const settingsNav = page.getByRole("navigation", { name: "Settings sections" });
    await settingsNav.getByRole("button", { name: "About", exact: true }).click();
    await expect(page.getByRole("heading", { name: "About" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Reopen demo" })).toHaveCount(0);

    await page.getByRole("button", { name: "Reset demo data" }).click();
    await expect(page.getByText("Reset demo data?")).toBeVisible();
    await expect(page.getByRole("button", { name: "Reset", exact: true })).toBeFocused();
    await page.getByRole("button", { name: "Reset", exact: true }).click();
    await expect(page.getByText("Demo data was recreated.")).toBeVisible();
    await expect(settingsNav.getByRole("button", { name: "About", exact: true })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await expect(page.getByRole("heading", { name: "About" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Reset demo data" })).toBeFocused();
  });

  test("unlinks one linked account and then its institution from Bank connections", async ({
    page,
  }) => {
    await openUnlocked(page);
    await openAccountsTab(page, "Bank connections");
    await page.getByRole("button", { name: "Add Sandbox credentials…" }).click();
    await page.getByRole("button", { name: "Link a Sandbox institution…" }).click();

    await expect(page.getByRole("cell", { name: "Sandbox Bank", exact: true })).toBeVisible({
      timeout: 10_000,
    });
    await page.getByText("1 account", { exact: true }).click();
    await page
      .getByRole("button", { name: "Unlink Sandbox Card (mock) from Sandbox Bank" })
      .click();
    await page.getByRole("checkbox", { name: "Also delete 3 transactions" }).click();
    await page.getByRole("button", { name: "Confirm unlink Sandbox Card (mock)" }).click();
    await expect(
      page.getByText(/Sandbox Card \(mock\) unlinked\. Deleted 3 transactions\./),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Unlink Sandbox Card (mock) from Sandbox Bank" }),
    ).toHaveCount(0);

    await page.getByRole("button", { name: "Unlink Sandbox Bank institution" }).click();
    await page.getByRole("button", { name: "Confirm unlink Sandbox Bank" }).click();
    await expect(page.getByText("Sandbox Bank unlinked.")).toBeVisible();
    await expect(page.getByText("No bank connected yet.")).toBeVisible();
  });

  test("pauses, deletes transactions, and resumes a Plaid connection with the same Item", async ({
    page,
  }) => {
    await openUnlocked(page);
    await openAccountsTab(page, "Bank connections");
    await page.getByRole("button", { name: "Add Sandbox credentials…" }).click();
    await page.getByRole("button", { name: "Link a Sandbox institution…" }).click();

    await expect(page.getByRole("cell", { name: "Sandbox Bank", exact: true })).toBeVisible({
      timeout: 10_000,
    });
    await page.getByRole("button", { name: "Pause", exact: true }).click();
    await page.getByRole("checkbox", { name: "Also delete 3 transactions" }).click();
    await page.getByRole("button", { name: "Confirm pause Sandbox Bank" }).click();
    await expect(page.getByText(/Sandbox Bank paused\. Deleted 3 transactions\./)).toBeVisible();
    await expect(page.getByRole("button", { name: "Resume…" })).toBeVisible();

    // Paused connections still block a duplicate Item.
    await page.getByRole("button", { name: "Link a Sandbox institution…" }).click();
    await expect(page.getByText(/Sandbox Bank is already connected/)).toBeVisible({
      timeout: 8_000,
    });

    await page.getByRole("button", { name: "Resume…" }).click();
    await expect(page.getByText(/Sandbox Item updated/)).toBeVisible({ timeout: 8_000 });
    await expect(page.getByRole("button", { name: "Update…" })).toBeVisible();
  });
});
