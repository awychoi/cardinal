import { expect, test, type Page } from "@playwright/test";
import { openAccountsTab, openPrimaryView, openSettingsSection, openUnlocked } from "./helpers";

type Rgba = [number, number, number, number];

function parseCssColor(value: string): Rgba {
  const rgb = value.match(/^rgba?\(([^)]+)\)$/);
  if (rgb) {
    const parts = rgb[1]!
      .split(/[,\s/]+/)
      .filter(Boolean)
      .map(Number);
    return [parts[0]!, parts[1]!, parts[2]!, parts[3] ?? 1];
  }
  const srgb = value.match(/^color\(srgb\s+([^)]+)\)$/);
  if (srgb) {
    const parts = srgb[1]!
      .split(/[\s/]+/)
      .filter(Boolean)
      .map(Number);
    return [parts[0]! * 255, parts[1]! * 255, parts[2]! * 255, parts[3] ?? 1];
  }
  throw new Error(`Unparsed CSS color: ${value}`);
}

function composite(fg: Rgba, bg: Rgba): Rgba {
  return [
    fg[0] * fg[3] + bg[0] * (1 - fg[3]),
    fg[1] * fg[3] + bg[1] * (1 - fg[3]),
    fg[2] * fg[3] + bg[2] * (1 - fg[3]),
    1,
  ];
}

function luminance([r, g, b]: Rgba): number {
  const linear = [r, g, b].map((value) => {
    const c = value / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * linear[0]! + 0.7152 * linear[1]! + 0.0722 * linear[2]!;
}

function contrastRatio(fg: Rgba, bg: Rgba): number {
  const light = Math.max(luminance(fg), luminance(bg));
  const dark = Math.min(luminance(fg), luminance(bg));
  return (light + 0.05) / (dark + 0.05);
}

/** Unrevealed quiet collapse buttons that geometrically cover card actions. */
async function quietCollapseOverlapCount(page: Page): Promise<number> {
  return page.evaluate(() => {
    let overlaps = 0;
    const cards = Array.from(document.querySelectorAll<HTMLElement>(".overview-card"));
    for (const card of cards) {
      if (card.classList.contains("is-collapsed")) continue;
      const button = card.querySelector<HTMLElement>(".overview-card-collapse");
      if (!button || getComputedStyle(button).opacity !== "0") continue;
      const box = button.getBoundingClientRect();
      const controls = Array.from(
        card.querySelectorAll<HTMLElement>(
          "button, a[href], input, select, textarea, [tabindex]:not([tabindex='-1'])",
        ),
      );
      for (const element of controls) {
        if (element === button) continue;
        const rect = element.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) continue;
        if (
          rect.left < box.right &&
          rect.right > box.left &&
          rect.top < box.bottom &&
          rect.bottom > box.top
        ) {
          overlaps += 1;
        }
      }
    }
    return overlaps;
  });
}

test.describe("accessibility interactions (browser mock)", () => {
  test("opens a ledger detail from one row control and restores focus on Escape", async ({
    page,
  }) => {
    await openUnlocked(page);
    await openPrimaryView(page, "Transactions");

    const trigger = page
      .getByRole("button", { name: /^View details for Blue Bottle Coffee/ })
      .first();
    await trigger.focus();
    await page.keyboard.press("Enter");

    const panel = page.getByRole("region", { name: /Blue Bottle Coffee/ });
    await expect(panel).toBeVisible();
    await expect(page.locator("#detail-title")).toBeFocused();
    await expect(trigger).toHaveAttribute("aria-expanded", "true");
    await expect(trigger).toHaveAttribute("aria-controls", "ledger-detail-panel");
    await expect(trigger.locator("xpath=ancestor::tr")).not.toHaveAttribute("tabindex");

    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
  });

  test("skip link moves focus to main and view changes keep focus in content", async ({ page }) => {
    await openUnlocked(page);

    const skip = page.getByRole("link", { name: "Skip to content" });
    // Unlocking intentionally lands focus on main, so focus the bypass link
    // directly here; the real check is that focusing reveals it and Enter moves
    // focus to main.
    expect(await skip.evaluate((element) => element.getBoundingClientRect().top)).toBeLessThan(0);
    await skip.focus();
    await expect(skip).toBeFocused();
    await expect
      .poll(async () => skip.evaluate((element) => element.getBoundingClientRect().top))
      .toBeGreaterThanOrEqual(0);
    await skip.press("Enter");
    await expect(page.locator("#main-content")).toBeFocused();

    await openPrimaryView(page, "Accounts");
    await expect(page.getByRole("heading", { name: "Accounts", exact: true })).toBeVisible();
    await expect(page.locator("#main-content")).toBeFocused();
  });

  test("announces the selected month and view in one polite live region", async ({ page }) => {
    await openUnlocked(page);
    const live = page.locator('.app > .sr-only[role="status"]');
    await expect(live).toHaveAttribute("aria-live", "polite");

    await openPrimaryView(page, "Accounts");
    await expect(live).toHaveText("Accounts");

    await page.getByRole("button", { name: "Previous month" }).click();
    await expect(live).toHaveText("September 2026");
  });

  test("AccountForm surfaces field errors in an alert and focuses the first invalid field", async ({
    page,
  }) => {
    await openUnlocked(page);
    await openAccountsTab(page, "All accounts");
    await page.getByRole("button", { name: "Add account manually" }).click();
    await expect(page.locator("#accounts-title")).toHaveText("Add an account");
    await expect(page.locator("#accounts-title")).toBeFocused();
    await page.getByRole("button", { name: "Add account", exact: true }).click();

    const alert = page.getByRole("alert");
    await expect(alert).toContainText("Check these 2 fields before saving.");
    await expect(alert).toContainText("Enter the issuer, for example Chase.");
    await expect(alert).not.toContainText(/Too small|expected string/);

    const issuer = page.getByLabel("Issuer");
    await expect(issuer).toBeFocused();
    await expect(issuer).toHaveAttribute("aria-invalid", "true");
    await expect(issuer).toHaveAttribute("aria-describedby", "account-issuer-error");
    await expect(page.locator("#account-issuer-error")).toHaveText(
      "Enter the issuer, for example Chase.",
    );
    await expect(issuer).toHaveAttribute("required");

    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(page.locator("#accounts-title")).toHaveText("All accounts");
    await expect(page.locator("#accounts-title")).toBeFocused();
  });

  test("opens layout editing from both entry points with focus and announcements, and Escape finishes", async ({
    page,
  }) => {
    await openUnlocked(page);
    await page.emulateMedia({ reducedMotion: "reduce" });
    const toggle = page.locator("#overview-edit-toggle");
    const panel = page.locator(".overview-edit-panel");
    const live = page.locator(".wealth-overview > span.sr-only");

    await expect(toggle).toHaveText("Edit layout");
    await expect(toggle).toHaveAttribute("aria-controls", "overview-edit-panel overview-card-grid");
    await toggle.focus();
    await page.keyboard.press("Enter");
    await expect(panel).toBeVisible();
    await expect(panel).toBeFocused();
    await expect(live).toHaveText("Editing the overview. Arrange your overview opened.");
    await expect(toggle).toHaveText("Done");
    await expect(toggle).toHaveAttribute("aria-pressed", "true");

    await page.keyboard.press("Escape");
    await expect(toggle).toHaveText("Edit layout");
    await expect(toggle).toBeFocused();
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    await expect(live).toHaveText("Finished editing the overview.");

    await page.getByRole("button", { name: "Manage cards →" }).click();
    await expect(panel).toBeVisible();
    await expect(panel).toBeFocused();
    await expect(live).toHaveText("Editing the overview. Arrange your overview opened.");
    await expect(toggle).toHaveText("Done");
    await expect(toggle).toHaveAttribute("aria-controls", "overview-edit-panel overview-card-grid");
  });

  test("uses one resize tab stop per card and skips inert card bodies while editing", async ({
    page,
  }) => {
    await openUnlocked(page);
    await page.getByRole("button", { name: "Edit layout" }).click();
    await page.locator("#overview-title").focus();
    const stops: string[] = [];
    for (let step = 0; step < 60; step += 1) {
      await page.keyboard.press("Tab");
      const name = await page.evaluate(() => {
        const element = document.activeElement;
        return (
          element?.getAttribute("aria-label") ??
          element?.textContent?.trim().replace(/\s+/g, " ").slice(0, 48) ??
          ""
        );
      });
      stops.push(name);
      if (name.startsWith("Move Summary.")) break;
    }
    const remove = stops.findIndex((name) => name === "Remove Net position");
    expect(remove).toBeGreaterThan(-1);
    expect(stops[remove + 1]).toMatch(/^Resize Net position from the bottom right\./);
    expect(stops[remove + 2]).toMatch(/^Move Summary\./);
    expect(stops.length).toBeLessThan(72);
    await expect(page.locator(".overview-card-body").first()).toHaveAttribute("inert");
    await page.getByRole("button", { name: "Done" }).click();
    await expect(page.locator(".overview-card-body").first()).not.toHaveAttribute("inert");
  });

  test("quiet collapse controls stay out of card actions while remaining keyboard reachable", async ({
    page,
  }) => {
    await openUnlocked(page);
    const accounts = page.locator("[data-card-kind='accounts']");
    const quiet = accounts.locator(".overview-card-collapse");
    await expect(quiet).toHaveCSS("pointer-events", "none");
    await expect(quiet).toHaveCSS("opacity", "0");

    // Clicking the far-right end of "+N more cards" must open Accounts, not
    // trigger the quiet collapse control that appears in that corner.
    const more = accounts.locator(".glance-more");
    await more.scrollIntoViewIfNeeded();
    const box = await more.boundingBox();
    if (!box) throw new Error("more cards button missing");
    const clickX = box.x + box.width - 1;
    const clickY = box.y + box.height / 2;
    await page.mouse.move(clickX, clickY);
    await expect(quiet).toHaveCSS("pointer-events", "auto");
    await page.mouse.click(clickX, clickY);
    await expect(page.getByRole("heading", { name: "Accounts", exact: true })).toBeVisible();

    await openPrimaryView(page, "Overview");
    await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
    const card = page.locator("[data-card-kind='summary']");
    const collapse = card.locator(".overview-card-collapse");
    await expect(collapse).toHaveCSS("pointer-events", "none");
    await card.hover();
    await expect(collapse).toHaveCSS("pointer-events", "auto");
    await expect(collapse).toHaveCSS("opacity", "1");
    await page.mouse.move(0, 0);
    await expect(collapse).toHaveCSS("pointer-events", "none");
    // The quiet control stays in the tab order: Tab from the last action in
    // the preceding card lands on it and focus reveals it.
    await page.locator("[data-card-kind='net-position'] .overview-card-body button").last().focus();
    await page.keyboard.press("Tab");
    await expect(collapse).toBeFocused();
    await expect(collapse).toHaveCSS("pointer-events", "auto");
    await expect(collapse).toHaveCSS("opacity", "1");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("button", { name: "Expand Summary" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("button", { name: "Collapse Summary" })).toBeVisible();
  });

  test("unrevealed quiet collapse controls clear every card action across themes and widths", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openUnlocked(page);
    const themes = [
      ["Almanac", "blueprint"],
      ["Arcade", "arcade"],
      ["Editorial", "editorial"],
      ["Graphite", "graphite"],
      ["Ledger", "ledger"],
    ] as const;
    const settingsNav = page.getByRole("navigation", { name: "Settings sections" });
    for (const width of [1440, 1100]) {
      await page.setViewportSize({ width, height: width === 1440 ? 900 : 760 });
      for (const [themeName, skin] of themes) {
        await openPrimaryView(page, "Settings");
        await settingsNav.getByRole("button", { name: "Appearance", exact: true }).click();
        await page.locator(".theme-card", { hasText: themeName }).click();
        await expect(page.locator("html")).toHaveAttribute("data-skin", skin);
        await openPrimaryView(page, "Overview");
        await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
        await expect.poll(() => quietCollapseOverlapCount(page)).toBe(0);
      }
    }
  });

  test("re-announces repeated blocked moves and resizes with fresh live-region mutations", async ({
    page,
  }) => {
    await openUnlocked(page);
    await page.getByRole("button", { name: "Edit layout" }).click();
    await expect(page.locator(".overview-edit-panel")).toBeVisible();
    const live = page.locator(".wealth-overview > span.sr-only");
    await page.evaluate(() => {
      const state = window as unknown as { __overviewLive: string[] };
      state.__overviewLive = [];
      const region = document.querySelector(".wealth-overview > span.sr-only");
      if (!region) throw new Error("overview live region missing");
      new MutationObserver(() => state.__overviewLive.push(region.textContent ?? "")).observe(
        region,
        { childList: true, characterData: true, subtree: true },
      );
    });
    const countMessages = (text: string) =>
      page.evaluate(
        (wanted) =>
          (window as unknown as { __overviewLive: string[] }).__overviewLive.filter(
            (entry) => entry === wanted,
          ).length,
        text,
      );

    const moveBoundary = "Net position is already in the top row.";
    await page.getByRole("button", { name: /^Move Net position\./ }).focus();
    for (let press = 0; press < 4; press += 1) {
      await page.keyboard.press("ArrowUp");
      await expect.poll(() => countMessages(moveBoundary)).toBe(press + 1);
      await expect(live).toHaveText(moveBoundary);
    }

    // A successful move is still announced once and leaves no stale boundary
    // restore queued behind it.
    await page.keyboard.press("ArrowDown");
    await expect(live).toHaveText(/Net position moved to column 1, row 2\./);
    const movedAnnouncements = await page.evaluate(
      () =>
        (window as unknown as { __overviewLive: string[] }).__overviewLive.filter((entry) =>
          entry.startsWith("Net position moved"),
        ).length,
    );
    expect(movedAnnouncements).toBe(1);
    await page.waitForTimeout(100);
    await expect(live).toHaveText(/Net position moved to column 1, row 2\./);
    expect(await countMessages(moveBoundary)).toBe(4);

    const resizeBoundary = "Summary is already at its minimum width of 4 columns.";
    const handle = page.locator("[data-card-kind='summary'] button[data-corner='se']");
    await handle.focus();
    await page.keyboard.press("ArrowLeft");
    await expect(handle).toHaveAccessibleName(/4 columns by 7 rows/);
    for (let press = 0; press < 4; press += 1) {
      await page.keyboard.press("ArrowLeft");
      await expect.poll(() => countMessages(resizeBoundary)).toBe(press + 1);
      await expect(live).toHaveText(resizeBoundary);
    }
  });

  test("Summary is a labelled section, not a complementary landmark nested in main", async ({
    page,
  }) => {
    await openUnlocked(page);
    const summary = page.getByRole("region", { name: "Summary" });
    await expect(summary).toBeVisible();
    await expect(page.locator("section.quick-read")).toHaveCount(1);
    await expect(page.locator("aside.quick-read")).toHaveCount(0);
    expect(await page.locator("main aside").count()).toBe(0);
    await page.getByRole("button", { name: "Expand Needs attention" }).click();
    await expect(page.getByRole("heading", { name: "Needs attention" })).toBeVisible();
    expect(await page.locator("main aside").count()).toBe(0);
  });

  test("active nav count clears 4.5:1 across every theme in light and dark", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await openUnlocked(page);
    const primary = page.getByRole("navigation", { name: "Primary" });
    const settingsNav = page.getByRole("navigation", { name: "Settings sections" });
    const themes = [
      ["Almanac", "blueprint"],
      ["Arcade", "arcade"],
      ["Editorial", "editorial"],
      ["Graphite", "graphite"],
      ["Ledger", "ledger"],
    ] as const;

    for (const [modeLabel, mode] of [
      ["Light", "light"],
      ["Dark", "dark"],
    ] as const) {
      for (const [themeName, skin] of themes) {
        await primary.getByRole("button", { name: "Settings", exact: true }).click();
        await settingsNav.getByRole("button", { name: "Appearance", exact: true }).click();
        await page
          .getByRole("group", { name: "Appearance mode" })
          .getByRole("button", { name: modeLabel })
          .click();
        await page.locator(".theme-card", { hasText: themeName }).click();
        await expect(page.locator("html")).toHaveAttribute("data-theme", mode);
        await expect(page.locator("html")).toHaveAttribute("data-skin", skin);

        await primary.getByRole("button", { name: "Transactions", exact: true }).click();
        await expect(
          page.getByRole("heading", { name: "Transactions", exact: true }),
        ).toBeVisible();
        const badge = page.locator(".side-nav-item-active .nav-count");
        await expect(badge).toBeVisible();
        const styles = await badge.evaluate((element) => {
          const style = getComputedStyle(element);
          const parent = element.parentElement;
          return {
            color: style.color,
            background: style.backgroundColor,
            parentBackground: parent ? getComputedStyle(parent).backgroundColor : "rgb(0, 0, 0)",
          };
        });
        const foreground = parseCssColor(styles.color);
        const background = composite(
          parseCssColor(styles.background),
          parseCssColor(styles.parentBackground),
        );
        const ratio = contrastRatio(foreground, background);
        expect(
          ratio,
          `${themeName} ${modeLabel} active nav count contrast ${ratio.toFixed(2)}`,
        ).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  test("keeps the filter bar from sliding under the wrapped topbar at 900", async ({ page }) => {
    await page.setViewportSize({ width: 900, height: 760 });
    await openUnlocked(page);
    await openSettingsSection(page, "Appearance");
    await page
      .getByRole("group", { name: "Navigation layout" })
      .getByRole("button", { name: "Top bar" })
      .click();
    await expect(page.locator(".app")).toHaveAttribute("data-nav", "topbar");
    await openPrimaryView(page, "Transactions");
    await expect(page.getByRole("heading", { name: "Transactions" })).toBeVisible();

    await page.locator(".ledger-table-wrap").evaluate((element) => {
      element.scrollTop = 320;
      element.dispatchEvent(new Event("scroll"));
    });
    const layout = await page.evaluate(() => {
      const header = document.querySelector<HTMLElement>(".header");
      const filter = document.querySelector<HTMLElement>(".filter-bar-sticky");
      if (!header || !filter) return null;
      const headerBox = header.getBoundingClientRect();
      const filterBox = filter.getBoundingClientRect();
      return {
        headerHeight: headerBox.height,
        filterTop: filterBox.top,
        position: getComputedStyle(filter).position,
        overlap: filterBox.top < headerBox.bottom,
      };
    });
    expect(layout).not.toBeNull();
    expect(layout!.headerHeight).toBeGreaterThan(70);
    expect(layout!.position).toBe("static");
    expect(layout!.overlap).toBe(false);
  });
});
