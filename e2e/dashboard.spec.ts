import { test, expect } from "@playwright/test";
import { openPrimaryView, openLocked, openUnlocked } from "./helpers";

test.describe("read-only dashboard (browser mock)", () => {
  test("overview leads with net position, cash, and a curated read", async ({ page }) => {
    await openUnlocked(page, { layout: "full" });
    const hero = page.locator(".wealth-hero");
    await expect(hero).toContainText("Net position");
    await expect(hero).toContainText("Cash on hand");
    await expect(hero).toContainText("Card balances");
    await expect(hero).toContainText("Available credit");
    await expect(page.getByRole("heading", { name: "Summary" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Coming up" })).toBeVisible();
    await expect(page.getByText("This month so far")).toBeVisible();
    await expect(page.getByRole("list", { name: "Spending by category" })).toBeVisible();
    await expect(page.getByRole("img", { name: /Monthly net spending/i })).toBeVisible();
    await expect(page.getByText(/Balances and upcoming payments as of/i)).toBeVisible();
    await expect(page.getByText(/Other currencies are shown separately/i)).toBeVisible();

    await expect(page.getByRole("heading", { name: "Needs attention" })).toHaveCount(0);
    await page.getByRole("button", { name: "Expand Needs attention" }).click();
    await expect(page.getByRole("heading", { name: "Needs attention" })).toBeVisible();
    await page.getByRole("button", { name: "Expand Credit utilization" }).click();
    await expect(page.getByRole("heading", { name: "Credit utilization" })).toBeVisible();
    await page.getByRole("button", { name: "Expand Month totals" }).click();
    await expect(page.getByRole("heading", { name: /October 2026 totals/ })).toBeVisible();
    await expect(page.getByRole("list", { name: "Utilization by card" })).toBeVisible();
  });

  test("Summary follows the light and dark theme", async ({ page }) => {
    await openUnlocked(page, { layout: "full" });
    const quick = page.locator(".quick-read");
    const lightStyle = await quick.evaluate((element) => {
      const style = getComputedStyle(element);
      return `${style.backgroundColor}|${style.backgroundImage}|${style.color}`;
    });
    await page.getByRole("button", { name: /Appearance:/ }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await page.getByRole("button", { name: /Appearance: Light/ }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    const darkStyle = await quick.evaluate((element) => {
      const style = getComputedStyle(element);
      return `${style.backgroundColor}|${style.backgroundImage}|${style.color}`;
    });
    expect(darkStyle).not.toBe(lightStyle);
  });

  test("theme switch swaps ranked bars for the ring without a reload", async ({ page }) => {
    await openUnlocked(page, { layout: "full" });
    await expect(page.getByRole("list", { name: "Spending by category" })).toBeVisible();
    await expect(page.getByRole("img", { name: /Gross spending by category/i })).toHaveCount(0);

    await expect(page.locator(".brand-logo")).toHaveAttribute("data-brand-mode", "light");
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await expect(page.locator(".theme-card", { hasText: "Arcade" })).toBeVisible();
    await page.locator(".theme-card", { hasText: "Ledger" }).click();
    await expect(page.locator(".brand-logo")).toHaveAttribute("data-brand-mode", "light");
    await page.getByRole("button", { name: "Overview", exact: true }).click();

    await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
    await expect(page.getByRole("img", { name: /Gross spending by category/i })).toBeVisible();
    await expect(page.getByRole("list", { name: "Spending by category" })).toHaveCount(0);
  });

  test("cards show due amount kinds without inventing an amount due", async ({ page }) => {
    await openUnlocked(page, { layout: "full" });
    await openPrimaryView(page, "Accounts");
    await expect(page.getByRole("heading", { name: "Accounts", exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Bank accounts" })).toBeVisible();
    await expect(page.getByText("Everyday Checking (demo)").first()).toBeVisible();
    await expect(page.getByText("$5,123.00").first()).toBeVisible();
    await expect(page.getByText(/Cash, not an amount due/).first()).toBeVisible();
    await expect(page.getByText(/amount not reported/).first()).toBeVisible();
    await expect(page.getByText(/reported/).first()).toBeVisible();
    await expect(
      page.getByText(/A statement balance is not the remaining amount due/).first(),
    ).toBeVisible();
    await expect(page.getByText("Reconnect needed").first()).toBeVisible();
    await expect(page.getByText("Sync error").first()).toBeVisible();
  });

  test("ledger groups by day, labels page subtotals, and renders credits as credits", async ({
    page,
  }) => {
    await openUnlocked(page, { layout: "full" });
    await page.getByRole("button", { name: "Transactions", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Transactions" })).toBeVisible();

    await expect(page.locator(".ledger-day-row").first()).toBeVisible();
    await expect(page.locator(".ledger-day-page").first()).toHaveText("page subtotal");
    await expect(page.locator(".merchant-monogram").first()).not.toBeEmpty();
    await expect(page.locator(".category-chip").first()).toBeVisible();
    await expect(page.locator(".ledger-status-ok").first()).toBeVisible();
    await expect(page.locator(".ledger-meta")).toContainText("eligible");
    await expect(page.locator(".ledger-meta")).toContainText("USD");
    // The badge counts USD rows and other-currency rows, without summing them.
    await expect(
      page
        .getByRole("navigation", { name: "Primary" })
        .getByRole("button", { name: "Transactions", exact: true })
        .locator(".nav-count"),
    ).toHaveText("30");

    const filterPosition = await page
      .locator(".filter-bar")
      .evaluate((element) => getComputedStyle(element).position);
    expect(filterPosition).toBe("sticky");
    const dayPosition = await page
      .locator(".ledger-day-row th")
      .first()
      .evaluate((element) => getComputedStyle(element).position);
    expect(dayPosition).toBe("sticky");

    await page.locator(".ledger-table-wrap").evaluate((element) => {
      element.scrollTop = 320;
      element.dispatchEvent(new Event("scroll"));
    });
    await expect(page.locator(".ledger-day-row th").first()).toHaveClass(
      /ledger-day-header-hidden/,
    );
    expect(await page.locator(".ledger-day-header-hidden").count()).toBeGreaterThan(0);

    await page.getByLabel("Search transactions").fill("Payment Thank You");
    const paymentRow = page.getByRole("row").filter({ hasText: "Payment Thank You" }).first();
    await expect(paymentRow.locator(".amount-credit")).toBeVisible();
  });

  test("a card click filters the ledger while keeping the month", async ({ page }) => {
    await openUnlocked(page, { layout: "full" });
    await openPrimaryView(page, "Accounts");
    await page.getByRole("button", { name: /Filter transactions to Freedom Unlimited/ }).click();
    await expect(page.getByRole("heading", { name: "Transactions" })).toBeVisible();
    await expect(page.getByLabel("Filter by account")).not.toHaveValue("");
    await expect(page.getByText(/^\d+ rows · all currencies$/)).toBeVisible();
    await page.getByRole("button", { name: "Clear filters" }).click();
    await expect(page.getByLabel("Filter by account")).toHaveValue("");
  });

  test("ledger search, pending subtotal, and read-only detail panel work", async ({ page }) => {
    await openUnlocked(page, { layout: "full" });
    await page.getByRole("button", { name: "Transactions", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Transactions" })).toBeVisible();
    await expect(page.locator(".ledger-meta")).toContainText("EUR");
    await page.getByLabel("Search transactions").fill("Blue Bottle");
    await expect(page.getByText(/eligible subtotal/i)).toBeVisible();
    await expect(page.getByText(/pending subtotal/i)).toBeVisible();
    await expect(page.getByText("Blue Bottle Coffee").first()).toBeVisible();
    await page.getByRole("row").filter({ hasText: "Blue Bottle Coffee" }).first().click();
    await expect(page.getByRole("heading", { name: "Blue Bottle Coffee" })).toBeVisible();
    await expect(page.getByText(/Raw description/)).toBeVisible();
    await expect(page.getByRole("button", { name: /Edit transaction/ })).toBeVisible();
    await page.getByRole("button", { name: "Close transaction details" }).click();
    await expect(page.getByRole("heading", { name: "Blue Bottle Coffee" })).toHaveCount(0);
  });

  test("supplier view drills down without resetting the month", async ({ page }) => {
    await openUnlocked(page, { layout: "full" });
    await page.getByRole("button", { name: "Transactions", exact: true }).click();
    await page.getByRole("button", { name: "By supplier" }).click();
    await expect(page.getByRole("heading", { name: "By supplier" })).toBeVisible();
    await expect(page.getByText(/USD supplier totals reconcile exactly/)).toBeVisible();
    const firstSupplier = page.getByRole("row").nth(1);
    await firstSupplier.click();
    await expect(page.getByRole("heading", { name: "Transactions" })).toBeVisible();
    await expect(page.getByLabel("Search transactions")).not.toHaveValue("");
  });

  test("month navigation resets ledger pagination and closes transaction details", async ({
    page,
  }) => {
    await openUnlocked(page, { layout: "full" });
    await page.getByRole("button", { name: "Transactions", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Transactions" })).toBeVisible();

    await page.getByLabel("Rows per page").selectOption("25");
    await expect(page.getByText("Page 1 of 2")).toBeVisible();
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await expect(page.getByText("Page 2 of 2")).toBeVisible();

    await page.locator(".ledger-day-group tr:not(.ledger-day-row)").first().click();
    await expect(page.locator("#detail-title")).toBeVisible();

    await page.getByRole("button", { name: "Previous month" }).click();
    await expect(page.locator(".month-label")).toHaveText("September 2026");
    await expect(page.getByText("Page 1 of 1")).toBeVisible();
    await expect(page.locator("#detail-title")).toHaveCount(0);
    await expect(page.locator(".ledger-meta")).toContainText("13 rows");
  });

  test("month navigation changes spending but not current balances", async ({ page }) => {
    await openUnlocked(page, { layout: "full" });
    await expect(page.locator(".month-label")).toHaveText("October 2026");
    // The ledger has nothing beyond the current month, so the forward arrow stops here.
    await expect(page.getByRole("button", { name: "Next month" })).toBeDisabled();
    const balancesBefore = await page.locator(".hero-value").innerText();
    const compositionBefore = await page
      .getByRole("list", { name: "Spending by category" })
      .innerText();
    const trendBefore = await page
      .getByRole("img", { name: /Monthly net spending/i })
      .getAttribute("aria-label");
    await page.getByRole("button", { name: "Previous month" }).click();
    await expect(page.locator(".month-label")).toHaveText("September 2026");
    await expect(page.getByText("This month so far")).toHaveCount(0);
    await expect(page.locator(".trend-summary-lead")).toContainText("September 2026");
    await expect(page.locator(".trend-summary-lead")).not.toContainText(/so far/i);
    await expect(page.getByRole("img", { name: /Monthly net spending/i })).toHaveAttribute(
      "aria-label",
      /September 2026/,
    );
    const compositionAfter = await page
      .getByRole("list", { name: "Spending by category" })
      .innerText();
    const trendAfter = await page
      .getByRole("img", { name: /Monthly net spending/i })
      .getAttribute("aria-label");
    expect(compositionAfter).not.toBe(compositionBefore);
    expect(trendAfter).not.toBe(trendBefore);
    const balancesAfter = await page.locator(".hero-value").innerText();
    expect(balancesAfter).toBe(balancesBefore);
    await page.getByRole("button", { name: "This month" }).click();
    await expect(page.locator(".month-label")).toHaveText("October 2026");
  });

  test("stays usable at 1100 x 760 without page overflow", async ({ page }) => {
    await page.setViewportSize({ width: 1100, height: 760 });
    await openUnlocked(page, { layout: "full" });
    await expect(page.getByRole("list", { name: "Spending by category" })).toBeVisible();
    const overviewOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    expect(overviewOverflow).toBe(false);
    await page.getByRole("button", { name: "Transactions", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Transactions" })).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    expect(overflow).toBe(false);
    await expect(page.locator(".table-wrap")).toBeVisible();

    await expect(page.locator(".ledger-meta")).toContainText(/[1-9]\d* rows/);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await page.waitForTimeout(150);
    const sticky = await page.evaluate(() => {
      const bar = document.querySelector(".filter-bar-sticky");
      const header = document.querySelector(".header");
      if (!bar || !header) return null;
      return {
        barTop: bar.getBoundingClientRect().top,
        headerBottom: header.getBoundingClientRect().bottom,
      };
    });
    expect(sticky).not.toBeNull();
    expect(sticky?.barTop ?? 0).toBeGreaterThanOrEqual(sticky?.headerBottom ?? 0);
  });

  test("demo mode is labeled, isolated, resettable, and exitable", async ({ page }) => {
    await openLocked(page);
    await page.getByRole("button", { name: /Open demo/ }).click();
    await expect(page.getByText(/Demo mode — synthetic data/)).toBeVisible();
    await expect(page.getByText(/Separate database/)).toBeVisible();
    await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
    await page.getByRole("button", { name: "Reset demo" }).click();
    await page.getByRole("button", { name: "Reset", exact: true }).click();
    await expect(
      page.getByText(/Demo data was recreated|Demo mode — synthetic data/).first(),
    ).toBeVisible();
    await page.getByRole("button", { name: "Exit demo" }).first().click();
    await expect(page.getByText(/Your encrypted ledger is locked/)).toBeVisible();
  });

  test("By supplier keeps its intro, table, and footnote inside a padded surface", async ({
    page,
  }) => {
    await openUnlocked(page, { layout: "full" });
    for (const viewport of [
      { width: 1440, height: 900 },
      { width: 1100, height: 760 },
    ]) {
      await page.setViewportSize(viewport);
      await openPrimaryView(page, "Overview");
      await openPrimaryView(page, "Transactions");
      await expect(page.getByRole("heading", { name: "Transactions", exact: true })).toBeVisible();
      await page.getByRole("button", { name: "By supplier" }).click();
      await expect(page.getByRole("heading", { name: "By supplier" })).toBeVisible();
      const metrics = await page.evaluate(() => {
        const panel = document.querySelector<HTMLElement>(".suppliers-panel");
        const intro = document.querySelector<HTMLElement>(".suppliers-intro");
        const note = document.querySelector<HTMLElement>(".suppliers-note");
        const table = document.querySelector<HTMLElement>(".suppliers-table");
        if (!panel || !intro || !note || !table) return null;
        const panelBox = panel.getBoundingClientRect();
        const introBox = intro.getBoundingClientRect();
        const noteBox = note.getBoundingClientRect();
        const tableBox = table.getBoundingClientRect();
        const style = getComputedStyle(panel);
        return {
          paddingTop: Number.parseFloat(style.paddingTop),
          backgroundColor: style.backgroundColor,
          introTopGap: introBox.top - panelBox.top,
          noteBottomGap: panelBox.bottom - noteBox.bottom,
          tableInside:
            tableBox.left >= panelBox.left &&
            tableBox.right <= panelBox.right &&
            tableBox.top >= panelBox.top &&
            tableBox.bottom <= panelBox.bottom,
          overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
        };
      });
      expect(metrics).not.toBeNull();
      expect(metrics!.paddingTop).toBeGreaterThan(8);
      expect(metrics!.backgroundColor).not.toBe("rgba(0, 0, 0, 0)");
      expect(metrics!.introTopGap).toBeGreaterThan(8);
      expect(metrics!.noteBottomGap).toBeGreaterThan(8);
      expect(metrics!.tableInside).toBe(true);
      expect(metrics!.overflowX).toBe(false);
    }
  });
});
