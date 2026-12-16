import { test, expect } from "@playwright/test";
import {
  openAccountsTab,
  openLocked,
  openPrimaryView,
  openSettingsSection,
  openUnlocked,
} from "./helpers";

test.describe("secure shell (browser mock)", () => {
  test("starts locked with no password input", async ({ page }) => {
    await openLocked(page);
    await expect(page.getByText(/native macOS sheet/i)).toBeVisible();
    expect(await page.locator("input[type='password']").count()).toBe(0);
  });

  test("keeps the locked gate to one quiet card", async ({ page }) => {
    await openLocked(page);
    await expect(page.locator(".vault-scene")).toHaveCount(0);
    await expect(page.locator(".vault-card")).toBeVisible();
    await expect(page.getByRole("button", { name: "Unlock vault" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Open demo (synthetic data)" })).toBeVisible();
  });

  test("renders the app identity and honest empty state after unlock", async ({ page }) => {
    await openUnlocked(page);
    await expect(page.getByText("Mock desktop bridge")).toBeVisible();
    await expect(page.getByRole("button", { name: "Overview" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await expect(page.getByRole("button", { name: "Search everything" })).toBeVisible();
    await expect(page.getByText(/No provider connected/)).toHaveCount(0);
    await expect(page.locator(".footer")).toHaveCount(0);
    await expect(page.locator(".side-version")).toContainText("by awychoi");
    await expect(page.locator(".side-version")).not.toContainText("SQLCipher");
  });

  test("makes no request outside the local app origin", async ({ page }) => {
    const external: string[] = [];
    page.on("request", (request) => {
      const url = request.url();
      if (url.startsWith("data:") || url.startsWith("blob:")) return;
      try {
        const parsed = new URL(url);
        if (parsed.hostname !== "127.0.0.1" && parsed.hostname !== "localhost") {
          external.push(url);
        }
      } catch {
        external.push(url);
      }
    });
    await openUnlocked(page);
    await page.waitForTimeout(500);
    expect(external).toEqual([]);
  });

  test("stores no financial data or secrets beyond the non-sensitive theme id", async ({
    page,
  }) => {
    await openUnlocked(page);
    const stored = await page.evaluate(() => ({
      local: { ...window.localStorage },
      session: { ...window.sessionStorage },
      href: window.location.href,
    }));
    expect(stored.local).toEqual({ "cardinal.theme": "blueprint" });
    expect(stored.session).toEqual({});
    expect(stored.href).not.toMatch(/passphrase|token|secret|account/i);
  });

  test("theme toggle applies through encrypted settings", async ({ page }) => {
    await openUnlocked(page);
    const brand = page.locator(".brand-logo");
    await expect(brand).toHaveAttribute("data-brand-mode", "light");

    await page.getByRole("button", { name: /appearance/i }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await expect(brand).toHaveAttribute("data-brand-mode", "light");

    await page.getByRole("button", { name: /appearance/i }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect(brand).toHaveAttribute("data-brand-mode", "dark");

    const keys = await page.evaluate(() => Object.keys(window.localStorage));
    expect(keys).toEqual(["cardinal.theme"]);
  });

  test("keeps the selected theme on the locked screen after a reload", async ({ page }) => {
    await openUnlocked(page);
    await openSettingsSection(page, "Appearance");
    await page.getByRole("button", { name: /Arcade/ }).click();
    await expect(page.locator("html")).toHaveAttribute("data-skin", "arcade");

    await page.getByRole("button", { name: "Lock now" }).first().click();
    await expect(page.getByText(/Your encrypted ledger is locked/)).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("data-skin", "arcade");
    await expect(page.locator(".vault-card")).toHaveCSS("border-radius", "24px");

    await page.reload();
    await expect(page.getByText(/Your encrypted ledger is locked/)).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("data-skin", "arcade");
    await expect(page.locator(".vault-card")).toHaveCSS("border-radius", "24px");
  });

  test("locks and returns to the gate", async ({ page }) => {
    await openUnlocked(page);
    await page.getByRole("button", { name: "Lock now" }).click();
    await expect(page.getByText(/Your encrypted ledger is locked/)).toBeVisible();
    await expect(page.getByText("Add your first account.")).toHaveCount(0);
  });

  test("primary navigation and the supplier toggle preserve the month", async ({ page }) => {
    await openUnlocked(page);
    await openPrimaryView(page, "Accounts");
    await expect(page.getByRole("heading", { name: "Accounts", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Transactions", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Transactions" })).toBeVisible();
    await page.getByRole("button", { name: "By supplier" }).click();
    await expect(page.getByRole("heading", { name: "By supplier" })).toBeVisible();
    await expect(page.getByRole("button", { name: "By supplier" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await openSettingsSection(page, "About");
    await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
    await expect(page.getByText(/4\.6\.1 community/).first()).toBeVisible();
    await expect(page.getByText(/Argon2id/)).toBeVisible();
  });

  test("walks the onboarding wizard with no provider and adds an account", async ({ page }) => {
    await page.goto("/?mockOnboarding=1");
    await page.getByRole("button", { name: "Unlock vault" }).click();
    await expect(page.getByText("Start with what you have.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Import a statement" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Connect a bank" })).toBeVisible();
    await page.getByRole("button", { name: "Add an account manually" }).click();
    await expect(page.getByText("Add an account.")).toBeVisible();
    await page.getByLabel("Issuer").fill("Chase");
    await page.getByLabel("Display name").fill("Wizard Card");
    await page.getByLabel(/Last four/).fill("1234");
    await page.getByLabel("Current balance (optional)").fill("420.50");
    await page.getByRole("button", { name: "Add account" }).click();
    await expect(page.getByText("Set your reporting timezone.")).toBeVisible();
    await expect(page.getByText(/Added Wizard Card/)).toBeVisible();
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await expect(page.getByText("You're all set.")).toBeVisible();
    await page.getByRole("button", { name: "Finish setup" }).click();
    await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
    await openAccountsTab(page, "All accounts");
    await expect(page.getByText("Wizard Card", { exact: true })).toBeVisible();
    await expect(page.getByText("Chase").first()).toBeVisible();
  });

  test("keeps the detected timezone visible and selectable during onboarding", async ({ page }) => {
    await page.goto("/?mockOnboarding=1");
    await page.getByRole("button", { name: "Unlock vault" }).click();
    await page.getByRole("button", { name: "Connect a bank" }).click();
    await expect(page.getByText("Set your reporting timezone.")).toBeVisible();
    await expect(page.getByText(/Detected from this Mac/)).toBeVisible();
    const select = page.getByRole("combobox", { name: "Reporting timezone", exact: true });
    await expect(select).toBeVisible();
    await select.selectOption("America/Los_Angeles");
    await expect(select).toHaveValue("America/Los_Angeles");
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await expect(page.getByText("You're all set.")).toBeVisible();
    await expect(
      page.locator(".facts dd").filter({ hasText: "America/Los_Angeles" }),
    ).toBeVisible();
  });

  test("keeps Plaid credential setup in Settings rather than onboarding", async ({ page }) => {
    await page.goto("/?mockOnboarding=1");
    await page.getByRole("button", { name: "Unlock vault" }).click();
    await expect(page.getByText("Start with what you have.")).toBeVisible();
    await expect(page.getByRole("button", { name: /Add Sandbox credentials/ })).toHaveCount(0);
    await page.getByRole("button", { name: "Connect a bank" }).click();
    await expect(page.getByText("Set your reporting timezone.")).toBeVisible();
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await page.getByRole("button", { name: "Finish setup" }).click();
    await expect(page.getByRole("heading", { name: "Settings", level: 1 })).toBeVisible();
    await expect(
      page
        .getByRole("navigation", { name: "Settings sections" })
        .getByRole("button", { name: "Accounts", exact: true }),
    ).toHaveAttribute("aria-current", "page");
    await expect(page.getByRole("tab", { name: "Bank connections", exact: true })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await page.getByRole("button", { name: /Add Sandbox credentials/ }).click();
    await expect(page.getByText(/Sandbox credentials saved to the macOS Keychain/)).toBeVisible();
  });

  test("sends Add account from an empty overview straight to the create form", async ({ page }) => {
    await page.goto("/?mockOnboarding=1&mockAccounts=empty");
    await page.getByRole("button", { name: "Unlock vault" }).click();
    await expect(page.getByText("Start with what you have.")).toBeVisible();
    await page.getByRole("button", { name: "Skip setup" }).click();
    await expect(page.getByText("Add your first account.")).toBeVisible();
    await page.getByRole("button", { name: "Add account" }).click();
    await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
    await expect(
      page
        .getByRole("navigation", { name: "Settings sections" })
        .getByRole("button", { name: "Accounts", exact: true }),
    ).toHaveAttribute("aria-current", "page");
    await expect(page.getByRole("tab", { name: "All accounts", exact: true })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(page.locator("#accounts-title")).toHaveText("Add an account");
    await expect(page.locator("#accounts-title")).toBeFocused();
    await expect(page.locator(".accounts-table")).toHaveCount(0);
    await expect(page.getByLabel("Issuer")).toBeVisible();
  });

  test("manages accounts in settings and archives reversibly", async ({ page }) => {
    await openUnlocked(page);
    await openAccountsTab(page, "All accounts");
    await page.getByRole("button", { name: "Add account manually" }).click();
    await page.getByLabel("Issuer").fill("Bilt");
    await page.getByLabel("Display name").fill("Local Test Card");
    await page.getByLabel(/Last four/).fill("4321");
    await page.getByRole("button", { name: "Add account" }).click();
    await expect(page.getByText("Local Test Card", { exact: true })).toBeVisible();
    const row = page
      .getByRole("row")
      .filter({ has: page.getByText("Local Test Card", { exact: true }) });
    await row.getByRole("button", { name: "Archive" }).click();
    await row.getByRole("button", { name: "Archive", exact: true }).click();
    await expect(page.getByText("Local Test Card", { exact: true })).toHaveCount(0);
    await page.getByLabel("Show archived accounts").check();
    await expect(page.getByText("Local Test Card", { exact: true })).toBeVisible();
    const archivedRow = page
      .getByRole("row")
      .filter({ has: page.getByText("Local Test Card", { exact: true }) });
    await archivedRow.getByRole("button", { name: "Restore" }).click();
    await expect(page.getByText("Local Test Card", { exact: true })).toBeVisible();
  });

  test("adds a manual bank account with a cash balance", async ({ page }) => {
    await openUnlocked(page);
    await openAccountsTab(page, "All accounts");
    await page.getByRole("button", { name: "Add account manually" }).click();
    await page.getByLabel("Issuer").fill("Local Bank");
    await page.getByLabel("Display name").fill("Test Checking");
    await page.getByLabel("Account type").selectOption("checking");
    await page.getByLabel(/Current balance/).fill("1234.56");
    await page.getByRole("button", { name: "Add account" }).click();
    await expect(page.getByText("Test Checking", { exact: true })).toBeVisible();

    await openPrimaryView(page, "Accounts");
    await expect(page.getByRole("heading", { name: "Bank accounts" })).toBeVisible();
    await expect(page.getByText("Test Checking", { exact: true }).first()).toBeVisible();
    await expect(page.getByText("$1,234.56").first()).toBeVisible();
  });

  test("persists the window close behavior setting", async ({ page }) => {
    await openUnlocked(page);
    await openSettingsSection(page, "Lock & idle");
    await page.getByLabel("When the window closes").selectOption("hide");
    await expect(page.getByText("Saved.")).toBeVisible();
    await page.getByRole("button", { name: "Overview" }).click();
    await openSettingsSection(page, "Lock & idle");
    await expect(page.getByLabel("When the window closes")).toHaveValue("hide");
  });

  test("offers encrypted vault creation when none exists", async ({ page }) => {
    await page.goto("/?mockVault=empty");
    await expect(page.getByText(/Create your encrypted ledger/)).toBeVisible();
    await expect(page.getByText(/no recovery if you lose it/i)).toBeVisible();
    await page.getByRole("button", { name: /Create vault/ }).click();
    await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
  });

  test("opens demo and normal unlock at the top with the full banner below the header", async ({
    page,
  }) => {
    for (const viewport of [
      { width: 1440, height: 900 },
      { width: 1100, height: 760 },
    ]) {
      await page.setViewportSize(viewport);
      await page.goto("/");
      await expect(page.getByText(/Your encrypted ledger is locked/)).toBeVisible();
      await page.getByRole("button", { name: "Open demo (synthetic data)" }).click();
      await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
      const demo = await page.evaluate(() => {
        const banner = document.querySelector(".demo-banner")?.getBoundingClientRect();
        const header = document.querySelector(".header")?.getBoundingClientRect();
        return {
          scrollY: window.scrollY,
          bannerTop: banner?.top ?? 0,
          bannerBottom: banner?.bottom ?? 0,
          headerBottom: header?.bottom ?? 0,
          active: document.activeElement?.id,
        };
      });
      expect(demo.scrollY).toBe(0);
      expect(demo.bannerTop).toBeGreaterThanOrEqual(demo.headerBottom);
      expect(demo.bannerBottom).toBeLessThanOrEqual(viewport.height);
      expect(demo.active).toBe("main-content");

      await page.goto("/");
      await expect(page.getByText(/Your encrypted ledger is locked/)).toBeVisible();
      await page.getByRole("button", { name: "Unlock vault" }).click();
      await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
      const unlocked = await page.evaluate(() => {
        const banner = document.querySelector(".demo-banner")?.getBoundingClientRect();
        const header = document.querySelector(".header")?.getBoundingClientRect();
        return {
          scrollY: window.scrollY,
          bannerTop: banner?.top ?? 0,
          bannerBottom: banner?.bottom ?? 0,
          headerBottom: header?.bottom ?? 0,
          active: document.activeElement?.id,
        };
      });
      expect(unlocked.scrollY).toBe(0);
      expect(unlocked.bannerTop).toBeGreaterThanOrEqual(unlocked.headerBottom);
      expect(unlocked.bannerBottom).toBeLessThanOrEqual(viewport.height);
      expect(unlocked.active).toBe("main-content");
    }
  });
});
