import { test, expect } from "@playwright/test";
import { openAccountsTab, openPrimaryView, openSettingsSection, openUnlocked } from "./helpers";

async function mapAndImport(page: import("@playwright/test").Page) {
  await page.getByRole("button", { name: "Choose CSV file…" }).click();
  await expect(page.getByText(/5 columns/)).toBeVisible();
  await page.getByLabel("Date column").selectOption("0");
  await page.getByLabel("Description column").selectOption("1");
  await page.getByLabel("Date format").selectOption("iso");
  await page.getByLabel("Amount column").selectOption("2");
  await page.getByLabel("Category column").selectOption("3");
  await page.getByLabel("Source ID column").selectOption("4");
  await page.getByRole("button", { name: "Validate and preview" }).click();
  await expect(page.getByText(/New/)).toBeVisible();
  await page.getByRole("button", { name: "Confirm import" }).click();
  await expect(page.getByText(/Imported 2 rows/)).toBeVisible();
}

test.describe("next-release features (browser mock)", () => {
  test("Card desk shows the 30-day runway, wallet, and statement cycle", async ({ page }) => {
    await openUnlocked(page);
    await openPrimaryView(page, "Cards");
    await expect(page.getByRole("heading", { name: "Card desk", exact: true })).toBeVisible();
    await expect(page.getByRole("group", { name: "Recent months" })).toBeVisible();

    const runway = page.locator(".desk-runway");
    await expect(runway).toContainText("Next 30 days");
    await expect(runway).toContainText("$933.00");
    await expect(runway).toContainText("Cash after known minimums");
    await expect(runway).toContainText("$4,190.00");
    await expect(runway).toContainText("1 USD amount not reported");

    const wallet = page.locator(".desk-wallet");
    await expect(wallet.locator(".desk-card")).toHaveCount(8);
    await wallet.locator(".desk-card", { hasText: "Sapphire Reserve" }).click();
    await expect(page.locator("#desk-detail-title")).toHaveText("Sapphire Reserve (demo)");
    await expect(page.locator(".desk-detail")).toContainText("Since Oct 5, 2026");
    await expect(page.locator(".desk-detail")).toContainText("Spent since statement");
    await expect(page.locator(".desk-detail")).toContainText("$84.91");
    await expect(page.locator(".desk-detail")).toContainText("Closes Nov 5, 2026");

    await wallet.locator(".desk-card", { hasText: "Freedom Unlimited" }).click();
    await expect(page.locator("#desk-detail-title")).toHaveText("Freedom Unlimited (demo)");
    await page.locator(".desk-due-item", { hasText: "Double Cash" }).click();
    await expect(page.locator("#desk-detail-title")).toHaveText("Double Cash (demo)");
  });

  test("a manual card can carry a currency and an editable balance on the Card Desk", async ({
    page,
  }) => {
    await openUnlocked(page);
    await openAccountsTab(page, "All accounts");
    await page.getByRole("button", { name: "Add account manually" }).click();
    await page.getByLabel("Issuer").fill("Local Bank");
    await page.getByLabel("Display name").fill("Manual Travel");
    await page.getByLabel("Currency").selectOption("EUR");
    await page.getByLabel("Credit limit (optional)").fill("5000");
    await page.getByLabel("Current balance (optional)").fill("500");
    await page.getByRole("button", { name: "Add account", exact: true }).click();
    await expect(page.getByText(/Account added\./)).toBeVisible();

    await openPrimaryView(page, "Cards");
    const card = page.locator(".desk-wallet .desk-card", { hasText: "Manual Travel" });
    await expect(card).toBeVisible();
    await expect(card).toContainText("€500.00");
    await card.click();
    await expect(page.locator("#desk-detail-title")).toHaveText("Manual Travel");
    await page.getByRole("button", { name: "Update balance" }).click();
    await page.getByLabel("Current balance", { exact: true }).fill("650.00");
    await page.getByRole("button", { name: "Save balance" }).click();
    await expect(page.getByText("Balance updated.")).toBeVisible();
    await expect(page.locator(".desk-detail")).toContainText("€650.00");
  });

  test("The Close records a margin note, fills the month, and can be reopened", async ({
    page,
  }) => {
    await openUnlocked(page);
    await expect(page.getByRole("button", { name: /^Open The Close for/ })).toHaveCount(0);
    await page.getByRole("button", { name: "Previous month" }).click();
    await expect(page.locator(".month-label")).toHaveText("September 2026");
    await page.getByRole("button", { name: "Open The Close for September 2026" }).click();
    await expect(
      page.getByRole("heading", { name: "September 2026 is ready to close." }),
    ).toBeVisible();
    await expect(page.locator(".close-band")).toBeVisible();
    await page.getByLabel("Margin note").fill("A calm month.");
    await page.getByRole("button", { name: "Close September" }).click();
    await expect(page.getByRole("heading", { name: "September 2026 is closed." })).toBeVisible();
    await expect(page.locator(".close-stamp")).toContainText("Closed");
    await expect(page.getByText("September 2026 closed. Nothing was sent.")).toBeVisible();
    await expect(page.locator(".close-sheet")).toHaveClass(/is-closed/);

    await page.getByRole("button", { name: "Reopen month" }).click();
    await page.getByRole("button", { name: "Reopen", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "September 2026 is ready to close." }),
    ).toBeVisible();
    await expect(page.getByLabel("Margin note")).toHaveValue("");

    await page.getByRole("button", { name: "Close September" }).click();
    await expect(page.getByRole("heading", { name: "September 2026 is closed." })).toBeVisible();
    await page.getByRole("button", { name: "← Overview" }).click();
    await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Open The Close for September 2026" }),
    ).toHaveText("The Close");
    await expect(page.getByRole("button", { name: "September 2026, closed" })).toBeVisible();
  });

  test("command palette searches every month and opens a transaction from the result", async ({
    page,
  }) => {
    await openUnlocked(page);
    await page.getByRole("button", { name: "Search everything" }).click();
    const input = page.getByRole("combobox", { name: "Search commands and transactions" });
    await expect(input).toBeFocused();
    await input.fill("Blue Bottle");
    const oldMonthResult = page
      .getByRole("option")
      .filter({ hasText: "Aug 15, 2026" })
      .filter({ hasText: "Blue Bottle Coffee" });
    await expect(oldMonthResult).toBeVisible();
    await oldMonthResult.click();

    await expect(page.getByRole("heading", { name: "Transactions", exact: true })).toBeVisible();
    await expect(page.locator(".month-label")).toHaveText("August 2026");
    await expect(page.locator("#detail-title")).toHaveText("Blue Bottle Coffee");
    await expect(
      page.getByRole("dialog", { name: "Search commands and transactions" }),
    ).toHaveCount(0);
  });

  test("a transaction can become a merchant rule with a match preview", async ({ page }) => {
    await openUnlocked(page);
    await openPrimaryView(page, "Transactions");
    await page.getByLabel("Search transactions").fill("Blue Bottle");
    const row = page.getByRole("row").filter({ hasText: "Blue Bottle Coffee" }).first();
    await expect(row).toBeVisible();
    await row.click();
    await expect(page.locator("#detail-title")).toHaveText("Blue Bottle Coffee");
    await page.getByRole("button", { name: /Always categorize this merchant/ }).click();
    await expect(page.locator(".rule-preview")).toContainText(/Matches \d+ transactions? today\./);
    await page.getByLabel("Rule category").fill("Coffee");
    await page.getByRole("button", { name: "Save rule" }).click();
    await expect(page.getByText(/Rule saved/)).toBeVisible();

    await openSettingsSection(page, "Merchant rules");
    await expect(page.getByRole("table")).toContainText("Blue Bottle Coffee");
    await expect(page.getByRole("table")).toContainText("Coffee");
  });

  test("a category can be renamed for existing rows, rules, and future imports", async ({
    page,
  }) => {
    await openUnlocked(page);
    await openSettingsSection(page, "Merchant rules");
    const source = page.getByLabel("Category to change");
    await source.selectOption("Dining");
    await page.getByLabel("New or existing category").fill("Food");
    await page.getByRole("button", { name: "Rename or merge" }).click();
    await expect(page.getByText("Categories merged into “Food”.")).toBeVisible();
    await expect(source.locator("option", { hasText: "Dining" })).toHaveCount(0);
    await expect(source.locator("option", { hasText: "Food" })).toHaveCount(1);

    await openPrimaryView(page, "Transactions");
    await expect(
      page.getByLabel("Filter by category").locator("option", { hasText: "Food" }),
    ).toHaveCount(1);
    await page.getByLabel("Search transactions").fill("Blue Bottle");
    const row = page.getByRole("row").filter({ hasText: "Blue Bottle Coffee" }).first();
    await expect(row).toBeVisible();
    await expect(row.getByText("Food", { exact: true })).toBeVisible();
    await expect(row.getByText("Dining", { exact: true })).toHaveCount(0);
  });

  test("CSV import reuses the last mapping for the account", async ({ page }) => {
    await openUnlocked(page);
    await openAccountsTab(page, "CSV import");
    await mapAndImport(page);
    await page.getByRole("button", { name: "Choose CSV file…" }).click();
    await expect(
      page.getByText("Reused the last mapping for this account. Check it against this file."),
    ).toBeVisible();
    await expect(page.getByLabel("Date format")).toHaveValue("iso");
    await expect(page.getByLabel("Amount column")).toHaveValue("2");
    await expect(page.getByLabel("Category column")).toHaveValue("3");
    await page.getByRole("button", { name: "Validate and preview" }).click();
    await expect(page.getByText(/New/)).toBeVisible();
  });

  test("onboarding can import a statement inside the three-door flow", async ({ page }) => {
    await page.goto("/?mockOnboarding=1");
    await page.getByRole("button", { name: "Unlock vault" }).click();
    await page.getByRole("button", { name: "Import a statement" }).click();
    await expect(page.getByText("Add the account for this statement.")).toBeVisible();
    await page.getByLabel("Issuer").fill("Local Bank");
    await page.getByLabel("Display name").fill("Wizard Import");
    await page.getByRole("button", { name: "Add account", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Import a statement." })).toBeVisible();
    await mapAndImport(page);
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await expect(page.getByText("Set your reporting timezone.")).toBeVisible();
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await expect(page.getByText("You're all set.")).toBeVisible();
    await page.getByRole("button", { name: "Finish setup" }).click();
    await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
    await openPrimaryView(page, "Accounts");
    await expect(page.getByText("Wizard Import").first()).toBeVisible();
  });

  test("the top bar and Card Desk fit the minimum window without page overflow", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1100, height: 760 });
    await openUnlocked(page);
    await openSettingsSection(page, "Appearance");
    await page
      .getByRole("group", { name: "Navigation layout" })
      .getByRole("button", { name: "Top bar" })
      .click();
    await openPrimaryView(page, "Overview");
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      ),
    ).toBe(false);
    await openPrimaryView(page, "Cards");
    await expect(page.getByRole("heading", { name: "Card desk", exact: true })).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      ),
    ).toBe(false);
  });

  test("a linked provider keeps the header, sync status, and month ribbon in view", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 960 });
    await openUnlocked(page);
    await openAccountsTab(page, "Bank connections");
    await page.getByRole("button", { name: /Add Sandbox credentials/ }).click();
    await page.getByRole("button", { name: /Link a Sandbox institution/ }).click();
    await expect(page.getByText(/Sandbox Item linked/)).toBeVisible({ timeout: 8000 });
    await openPrimaryView(page, "Overview");
    await expect(page.locator(".sync-state")).toBeVisible();
    await expect(page.locator(".month-ribbon")).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      ),
    ).toBe(false);

    await openSettingsSection(page, "Appearance");
    await page
      .getByRole("group", { name: "Navigation layout" })
      .getByRole("button", { name: "Top bar" })
      .click();
    await openPrimaryView(page, "Overview");
    await expect(page.locator(".month-ribbon")).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      ),
    ).toBe(false);

    await page.setViewportSize({ width: 1100, height: 760 });
    await openPrimaryView(page, "Overview");
    await expect(page.locator(".month-ribbon")).toBeHidden();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      ),
    ).toBe(false);
  });
});
