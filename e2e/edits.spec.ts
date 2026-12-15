import { test, expect } from "@playwright/test";
import { openAccountsTab, openPrimaryView, openSettingsSection, openUnlocked } from "./helpers";

test.describe("edits, rules, metadata, and CSV workflow (browser mock)", () => {
  test("edits a transaction override and clears it without changing the source", async ({
    page,
  }) => {
    await openUnlocked(page);
    await page.getByRole("button", { name: "Transactions", exact: true }).click();
    await page.getByLabel("Search transactions").fill("Blue Bottle");
    await page.getByRole("row").filter({ hasText: "Blue Bottle Coffee" }).first().click();
    await page.getByRole("button", { name: /Edit transaction/ }).click();
    await page.getByLabel("Merchant alias").fill("Blue Bottle Edited");
    await page.getByLabel("Category", { exact: true }).fill("Coffee");
    await page.getByLabel(/Notes/).fill("owner note");
    await page.getByRole("button", { name: "Save edits" }).click();
    await expect(page.getByRole("heading", { name: "Blue Bottle Edited" })).toBeVisible();
    await expect(page.getByText("owner note")).toBeVisible();
    await expect(page.getByText(/Blue Bottle Coffee raw description/)).toBeVisible();
    await page.getByRole("button", { name: "Clear user edits" }).click();
    await expect(page.getByRole("heading", { name: "Blue Bottle Coffee" })).toBeVisible();
  });

  test("saves dated manual payment metadata and shows its source", async ({ page }) => {
    await openUnlocked(page);
    await openAccountsTab(page, "All accounts");
    const row = page
      .getByRole("row")
      .filter({ has: page.getByText("Sapphire Reserve (demo)", { exact: true }) });
    await row.getByRole("button", { name: "Payment details" }).click();
    await expect(page.getByRole("heading", { name: "Payment details" })).toBeVisible();
    await expect(page.getByText(/Payment details record statement information only/)).toBeVisible();
    await expect(page.getByText(/They don’t set the card’s current balance/)).toBeVisible();
    await page.getByLabel("Statement balance").fill("120.00");
    await page.getByLabel("Minimum due").fill("25.00");
    await page.getByLabel("Next due date").fill("2026-10-29");
    await page.getByLabel("Valid through").fill("2026-11-15");
    await page.getByRole("button", { name: "Save payment details" }).click();
    await expect(page.getByText(/Payment details saved/)).toBeVisible();
    await openPrimaryView(page, "Accounts");
    await expect(page.getByText(/Due source: manual/).first()).toBeVisible();
  });

  test("creates and deletes a merchant rule", async ({ page }) => {
    await openUnlocked(page);
    await openSettingsSection(page, "Merchant rules");
    await page.getByLabel("Match text").fill("amzn");
    await page.getByLabel("Canonical merchant").fill("Amazon Test");
    await page.getByLabel("Category (optional)").fill("Shopping");
    await page.getByRole("button", { name: "Add rule" }).click();
    await expect(page.getByText(/Rule added and reapplied/)).toBeVisible();
    await expect(page.getByRole("cell", { name: "Amazon Test" })).toBeVisible();
    await page.getByRole("button", { name: "Delete" }).click();
    await expect(page.getByText(/Rule deleted/)).toBeVisible();
  });

  test("validates, imports, and rolls back a CSV batch", async ({ page }) => {
    await openUnlocked(page);
    await openAccountsTab(page, "CSV import");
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
    await expect(page.getByText(/Needs review/)).toBeVisible();
    await page.getByRole("button", { name: "Confirm import" }).click();
    await expect(page.getByText(/Imported 2 rows/)).toBeVisible();
    await expect(page.getByRole("cell", { name: "imported" })).toBeVisible();
    await page.getByRole("button", { name: "Roll back" }).click();
    await page.getByRole("button", { name: "Roll back", exact: true }).last().click();
    await expect(page.getByText(/Batch rolled back/)).toBeVisible();
    await expect(page.getByRole("cell", { name: "rolled_back" })).toBeVisible();
  });

  test("warns before a plaintext export and reports the row count", async ({ page }) => {
    await openUnlocked(page);
    await page.getByRole("button", { name: "Transactions", exact: true }).click();
    await page.getByRole("button", { name: "Export CSV…" }).click();
    await expect(page.getByText(/Plaintext export/)).toBeVisible();
    await expect(page.getByText(/owner-only \(0600\)/)).toBeVisible();
    await page.getByRole("button", { name: "Choose destination…" }).click();
    await expect(page.getByText(/Exported \d+ rows as plaintext CSV/)).toBeVisible();
  });

  test("keeps a non-USD account's currency when editing it", async ({ page }) => {
    await openUnlocked(page);
    await openAccountsTab(page, "All accounts");
    const row = page
      .getByRole("row")
      .filter({ has: page.getByText("Euro Travel (demo)", { exact: true }) });
    await row.getByRole("button", { name: "Edit" }).click();
    await expect(page.getByLabel("Currency")).toHaveValue("EUR");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText(/Account updated/)).toBeVisible();

    await openPrimaryView(page, "Overview");
    const currencyNote = page.locator(".overview-currency-note");
    await expect(currencyNote).toContainText("EUR");
    await expect(currencyNote).toContainText("45.00");
  });

  test("shows a manually entered card limit instead of 'Limit not reported'", async ({ page }) => {
    await openUnlocked(page);
    await openAccountsTab(page, "All accounts");
    await page.getByRole("button", { name: "Add account manually" }).click();
    await page.getByLabel("Issuer").fill("Local Bank");
    await page.getByLabel("Display name").fill("Manual Limit Card");
    await page.getByLabel("Credit limit (optional)").fill("7500");
    await page.getByRole("button", { name: "Add account", exact: true }).click();
    await expect(page.getByText(/Account added/)).toBeVisible();

    await openPrimaryView(page, "Accounts");
    const tile = page.getByRole("button", { name: "Filter transactions to Manual Limit Card" });
    await expect(tile).toContainText("$7,500.00 limit · balance not reported");
    await expect(tile).not.toContainText("Limit not reported");
  });

  test("demo mode disables edits and import/export", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: /Open demo/ }).click();
    await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
    await page.getByRole("button", { name: "Transactions", exact: true }).click();
    await expect(page.getByRole("button", { name: "Export CSV…" })).toHaveCount(0);
    await openAccountsTab(page, "All accounts");
    await expect(page.getByText("Demo accounts are read-only.", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Lock & idle", exact: true }).click();
    await expect(page.getByText(/Passphrase change is unavailable in demo mode/)).toBeVisible();
  });

  test("validates Credit limit and Current balance inline with focus and saves valid amounts", async ({
    page,
  }) => {
    await openUnlocked(page);
    await openAccountsTab(page, "All accounts");
    await page.getByRole("button", { name: "Add account manually" }).click();
    await page.getByLabel("Issuer").fill("Chase");
    await page.getByLabel("Display name").fill("Validation Card");
    await page.getByLabel("Credit limit (optional)").fill("abc");
    await page.getByRole("button", { name: "Add account", exact: true }).click();
    const limit = page.getByLabel("Credit limit (optional)");
    await expect(page.locator("#account-credit-limit-error")).toHaveText(
      "Enter a valid amount, for example 1,234.56.",
    );
    await expect(limit).toHaveAttribute("aria-invalid", "true");
    await expect(limit).toBeFocused();
    await expect(page.getByText("That request was not valid.")).toHaveCount(0);
    await limit.fill("1,234.56");
    await page.getByRole("button", { name: "Add account", exact: true }).click();
    await expect(
      page.getByText(/Account added\. Card balances come from a linked bank connection/),
    ).toBeVisible();

    await page.getByRole("button", { name: "Add account manually" }).click();
    await page.getByLabel("Issuer").fill("Local Bank");
    await page.getByLabel("Display name").fill("Validation Checking");
    await page.getByLabel("Account type").selectOption("checking");
    await page.getByLabel(/Current balance/).fill("12.34.56");
    await page.getByRole("button", { name: "Add account", exact: true }).click();
    const balance = page.getByLabel(/Current balance/);
    await expect(page.locator("#account-current-balance-error")).toHaveText(
      "Enter a valid amount, for example 1,234.56.",
    );
    await expect(balance).toHaveAttribute("aria-invalid", "true");
    await expect(balance).toBeFocused();
    await balance.fill("1234.56");
    await page.getByRole("button", { name: "Add account", exact: true }).click();
    await expect(page.getByText("Validation Checking", { exact: true })).toBeVisible();
  });
});
