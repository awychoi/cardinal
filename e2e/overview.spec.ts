import { expect, test, type Page } from "@playwright/test";
import { openPrimaryView, openSettingsSection, openUnlocked } from "./helpers";

async function cardKinds(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLElement>(".overview-card")).map(
      (element) => element.dataset.cardKind ?? "",
    ),
  );
}

async function gridSteps(page: Page): Promise<{ columnStep: number; rowStep: number }> {
  return page.evaluate(() => {
    const grid = document.querySelector<HTMLElement>(".overview-card-grid");
    if (!grid) throw new Error("overview grid is missing");
    const style = getComputedStyle(grid);
    const gap = Number.parseFloat(style.columnGap || style.gap) || 16;
    const rowGap = Number.parseFloat(style.rowGap) || gap;
    const columnWidth = (grid.clientWidth - gap * 11) / 12;
    return { columnStep: columnWidth + gap, rowStep: 56 + rowGap };
  });
}

async function resizeCardByKeyboard(
  page: Page,
  title: string,
  columns: number,
  rows: number,
): Promise<void> {
  const escaped = title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const handle = page.getByRole("button", {
    name: new RegExp(`^Resize ${escaped} from the bottom right\\.`),
  });
  await handle.focus();
  for (let step = 0; step < 80; step += 1) {
    const label = await handle.getAttribute("aria-label");
    const size = label?.match(/(\d+) columns by (\d+) rows/);
    if (!size) throw new Error(`Resize handle for ${title} has no size in its label.`);
    const currentColumns = Number(size[1]);
    const currentRows = Number(size[2]);
    if (currentColumns === columns && currentRows === rows) return;
    if (currentColumns < columns) await page.keyboard.press("ArrowRight");
    else if (currentColumns > columns) await page.keyboard.press("ArrowLeft");
    else if (currentRows < rows) await page.keyboard.press("ArrowDown");
    else await page.keyboard.press("ArrowUp");
    await expect
      .poll(async () => handle.getAttribute("aria-label"), { timeout: 2_000 })
      .not.toBe(label);
  }
  throw new Error(`Could not resize ${title} to ${columns}x${rows}.`);
}

async function chooseThemeAndMode(
  page: Page,
  themeName: string,
  mode: "Light" | "Dark",
): Promise<void> {
  await openSettingsSection(page, "Appearance");
  await page.locator(".theme-card", { hasText: themeName }).click();
  await expect(page.locator("html")).toHaveAttribute("data-skin", themeName.toLowerCase());
  await page
    .getByRole("group", { name: "Appearance mode" })
    .getByRole("button", { name: mode, exact: true })
    .click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", mode.toLowerCase());
  await openPrimaryView(page, "Overview");
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
}

async function setCompositionSize(page: Page, columns: number, rows: number): Promise<void> {
  const done = page.getByRole("button", { name: "Done", exact: true });
  if ((await done.count()) === 0) {
    await page.getByRole("button", { name: "Edit layout", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Arrange your overview" })).toBeVisible();
  }
  const expand = page.getByRole("button", {
    name: "Expand Spending by category",
    exact: true,
  });
  if ((await expand.count()) > 0) await expand.click();
  await resizeCardByKeyboard(page, "Spending by category", columns, rows);
  await done.click();
  await expect(done).toHaveCount(0);
}

/** Adds one October purchase so the mock gross total becomes $1,234,567.89. */
async function injectLongTotalPurchase(page: Page): Promise<void> {
  await page.route("**/src/mocks/data.ts*", async (route) => {
    const response = await route.fetch();
    let body = await response.text();
    const needle = `  return rows;\n}\nfunction accountId(card) {`;
    if (body.includes(needle)) {
      body = body.replace(
        needle,
        `  rows.push(makeTx("mock-huge-purchase", accountId(6), "2026-10-20", 123376533, "purchase", "Huge Purchase", "Shopping"));\n  return rows;\n}\nfunction accountId(card) {`,
      );
    }
    await route.fulfill({ response, body });
  });
}

interface RingTotalMetrics {
  text: string;
  outside: boolean;
  fontSize: number;
  scrollWidth: number;
  clientWidth: number;
  lines: number;
  clearanceH: number;
  clearanceV: number;
  ellipsized: boolean;
}

async function ringTotalMetrics(page: Page): Promise<RingTotalMetrics> {
  return page.evaluate(() => {
    const card = document.querySelector<HTMLElement>(
      '.overview-card[data-card-kind="composition"]',
    );
    if (!card) throw new Error("Composition card is missing.");
    const visual = card.querySelector<HTMLElement>(".ring-visual");
    const inside = card.querySelector<HTMLElement>(".ring-total");
    if (!visual || !inside) throw new Error("Spending ring is missing.");
    const outside = card.querySelector<HTMLElement>(".ring-total-outside");
    const shown = outside ?? inside;
    const ringRect = visual.getBoundingClientRect();
    const textRect = shown.getBoundingClientRect();
    const holeDiameter = (25.831 / 42) * ringRect.width;
    const holeHalf = holeDiameter / 2;
    const ringCx = ringRect.left + ringRect.width / 2;
    const ringCy = ringRect.top + ringRect.height / 2;
    const textCx = textRect.left + textRect.width / 2;
    const textCy = textRect.top + textRect.height / 2;
    const range = document.createRange();
    range.selectNodeContents(shown);
    const lines = Array.from(range.getClientRects()).filter(
      (rect) => rect.width > 0 && rect.height > 0,
    ).length;
    const style = getComputedStyle(inside);
    return {
      text: (shown.textContent ?? "").trim(),
      outside: outside !== null,
      fontSize: Number.parseFloat(style.fontSize),
      scrollWidth: shown.scrollWidth,
      clientWidth: shown.clientWidth,
      lines,
      clearanceH: holeHalf - Math.abs(textCx - ringCx) - textRect.width / 2,
      clearanceV: holeHalf - Math.abs(textCy - ringCy) - textRect.height / 2,
      ellipsized: shown.scrollWidth > shown.clientWidth || style.textOverflow === "ellipsis",
    };
  });
}

async function expectRingTotalInsideHole(page: Page): Promise<void> {
  await expect
    .poll(async () => {
      const metrics = await ringTotalMetrics(page);
      return (
        !metrics.outside &&
        metrics.text === "$1,234,567.89" &&
        metrics.lines === 1 &&
        metrics.scrollWidth <= metrics.clientWidth &&
        metrics.clearanceH >= 4 &&
        metrics.clearanceV >= 4
      );
    })
    .toBe(true);
  const metrics = await ringTotalMetrics(page);
  expect(metrics.ellipsized).toBe(false);
  expect(metrics.text).toBe("$1,234,567.89");
  expect(metrics.lines).toBe(1);
  expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth);
  expect(metrics.clearanceH).toBeGreaterThanOrEqual(4);
  expect(metrics.clearanceV).toBeGreaterThanOrEqual(4);
}

test.describe("customizable overview (browser mock)", () => {
  test("moves cards by snapping, resizes from the corner, and keeps the layout through themes and lock", async ({
    page,
  }) => {
    await openUnlocked(page, { layout: "full" });
    await expect(page.getByRole("heading", { name: "Summary" })).toBeVisible();

    await page.getByRole("button", { name: "Edit layout" }).click();
    await expect(page.getByRole("heading", { name: "Arrange your overview" })).toBeVisible();

    // Add a card that is not in the default layout and remove a default card.
    await page.getByRole("button", { name: "Add Top merchants card" }).click();
    await expect(page.getByRole("heading", { name: "Top merchants" })).toBeVisible();
    await page.getByRole("button", { name: "Remove Summary" }).click();
    await expect(page.getByRole("heading", { name: "Summary" })).toHaveCount(0);

    // Snap Coming up up seven rows into the gap left by Summary.
    await expect(page.locator("[data-card-kind='upcoming']")).toHaveAttribute("data-card-y", "7");
    await page.getByRole("button", { name: /^Move Coming up\./ }).focus();
    for (let step = 0; step < 7; step += 1) await page.keyboard.press("ArrowUp");
    await expect(page.locator("[data-card-kind='upcoming']")).toHaveAttribute("data-card-x", "7");
    await expect(page.locator("[data-card-kind='upcoming']")).toHaveAttribute("data-card-y", "0");

    // Shrinking Coming up from its bottom-right corner drops the extra payment rows.
    const comingUpList = page.getByRole("list", { name: "Upcoming payments" });
    // Edit mode reserves space for the card chrome; the measured fit keeps
    // fewer rows inside the card than the normal view.
    await expect(comingUpList.getByRole("listitem")).toHaveCount(3);
    await page
      .getByRole("button", {
        name: /Resize Coming up from the bottom right\. 5 columns by 7 rows\./,
      })
      .focus();
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("ArrowUp");
    await expect(
      page.getByRole("button", {
        name: /Resize Coming up from the bottom right\. 5 columns by 5 rows\./,
      }),
    ).toBeVisible();
    // At the 5×5 minimum the edit chrome leaves no room for a payment row;
    // "Show all 7 payments" remains available, and the normal view fits one.
    await expect(comingUpList.getByRole("listitem")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Show all 7 payments" })).toBeVisible();

    // Leave a card collapsed to prove that flag survives.
    await page.getByRole("button", { name: "Collapse Your accounts" }).click();
    await expect(page.getByRole("heading", { name: "Your accounts" })).toHaveCount(0);

    await page.getByRole("button", { name: "Done" }).click();
    await page.waitForTimeout(350);

    // A visual theme change must not reset the arrangement.
    await openPrimaryView(page, "Settings");
    await page.locator(".theme-card", { hasText: "Arcade" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-skin", "arcade");
    await openPrimaryView(page, "Overview");
    expect((await cardKinds(page)).slice(0, 3)).toEqual(["net-position", "upcoming", "accounts"]);
    await expect(page.locator("[data-card-kind='upcoming']")).toHaveAttribute("data-card-y", "0");
    await expect(page.getByRole("heading", { name: "Top merchants" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Summary" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Expand Your accounts" })).toBeVisible();
    await expect(
      page.getByRole("list", { name: "Upcoming payments" }).getByRole("listitem"),
    ).toHaveCount(1);

    // The layout survives a lock/unlock cycle because it is stored in encrypted settings.
    await page.getByRole("button", { name: "Lock now" }).click();
    await page.getByRole("button", { name: "Unlock vault" }).click();
    await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
    expect((await cardKinds(page)).slice(0, 3)).toEqual(["net-position", "upcoming", "accounts"]);
    await expect(page.locator("[data-card-kind='upcoming']")).toHaveAttribute("data-card-y", "0");
    await page.getByRole("button", { name: "Edit layout" }).click();
    await expect(
      page.getByRole("button", {
        name: /Resize Coming up from the bottom right\. 5 columns by 5 rows\./,
      }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Add Summary card" })).toBeVisible();
  });

  test("drags cards with grid snapping, resizes from another corner, and restores defaults", async ({
    page,
  }) => {
    await openUnlocked(page, { layout: "full" });
    await page.getByRole("button", { name: "Edit layout" }).click();
    const steps = await gridSteps(page);

    // Remove Coming up so Summary can move down one snapped row without a collision.
    await page.getByRole("button", { name: "Remove Coming up" }).click();
    await expect(page.locator("[data-card-kind='summary']")).toHaveAttribute("data-card-y", "0");

    const handle = page.getByRole("button", { name: /^Move Summary\./ });
    await handle.scrollIntoViewIfNeeded();
    const handleBox = await handle.boundingBox();
    if (!handleBox) throw new Error("move handle is not visible");
    await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(
      handleBox.x + handleBox.width / 2,
      handleBox.y + handleBox.height / 2 + steps.rowStep,
      { steps: 8 },
    );
    await page.mouse.up();
    await expect(page.locator("[data-card-kind='summary']")).toHaveAttribute("data-card-x", "7");
    await expect(page.locator("[data-card-kind='summary']")).toHaveAttribute("data-card-y", "1");

    // Resize from the top-left corner: left/top edges move, the bottom-right anchor stays.
    const topLeft = page.getByRole("button", {
      name: /Resize Summary from the top left\. 5 columns by 7 rows\./,
    });
    await expect(page.getByRole("button", { name: /^Resize Summary from the / })).toHaveCount(4);
    await topLeft.scrollIntoViewIfNeeded();
    const cornerBox = await topLeft.boundingBox();
    if (!cornerBox) throw new Error("resize handle is not visible");
    await page.mouse.move(cornerBox.x + cornerBox.width / 2, cornerBox.y + cornerBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(
      cornerBox.x + cornerBox.width / 2 + steps.columnStep,
      cornerBox.y + cornerBox.height / 2 + steps.rowStep,
      { steps: 8 },
    );
    await page.mouse.up();
    await expect(page.locator("[data-card-kind='summary']")).toHaveAttribute("data-card-x", "8");
    await expect(page.locator("[data-card-kind='summary']")).toHaveAttribute("data-card-y", "2");
    const shrunk = page.getByRole("button", {
      name: /Resize Summary from the top left\. 4 columns by 6 rows\./,
    });
    await expect(shrunk).toBeVisible();

    // Keyboard resizing works on another corner too.
    await page
      .getByRole("button", { name: /Resize Summary from the top right\. 4 columns by 6 rows\./ })
      .focus();
    await page.keyboard.press("ArrowUp");
    await expect(page.locator("[data-card-kind='summary']")).toHaveAttribute("data-card-y", "1");
    await expect(
      page.getByRole("button", {
        name: /Resize Summary from the top right\. 4 columns by 7 rows\./,
      }),
    ).toBeVisible();

    // Reset asks for confirmation and then puts the familiar order, positions,
    // sizes, and add chips back.
    await page.getByRole("button", { name: "Reset layout" }).click();
    await expect(page.getByRole("group", { name: "Confirm layout reset" })).toBeVisible();
    await page.getByRole("button", { name: "Reset", exact: true }).click();
    await expect(page.locator("[data-card-kind='summary']")).toHaveAttribute("data-card-x", "7");
    await expect(page.locator("[data-card-kind='summary']")).toHaveAttribute("data-card-y", "0");
    await expect(page.getByRole("heading", { name: "Coming up" })).toBeVisible();
    await expect(
      page.getByRole("button", {
        name: /Resize Summary from the bottom right\. 5 columns by 7 rows\./,
      }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Add Top categories card" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Add Summary card" })).toHaveCount(0);
  });

  test("confirms layout reset, shows visible results, and undoes removals and resets", async ({
    page,
  }) => {
    await openUnlocked(page, { layout: "full" });
    await page.getByRole("button", { name: "Edit layout" }).click();
    await page.getByRole("button", { name: "Add Top categories card" }).click();
    await expect(page.locator(".overview-edit-status")).toHaveText("Added Top categories card.");
    await page.getByRole("button", { name: "Remove Month totals" }).click();
    await expect(page.locator(".overview-edit-status")).toHaveText("Removed Month totals.");

    await page.getByRole("button", { name: "Reset layout" }).click();
    await expect(page.getByRole("group", { name: "Confirm layout reset" })).toBeVisible();
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByRole("heading", { name: "Top categories" })).toBeVisible();

    await page.getByRole("button", { name: "Reset layout" }).click();
    await page.getByRole("button", { name: "Reset", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Top categories" })).toHaveCount(0);
    await expect(page.locator(".overview-edit-status")).toHaveText(
      "Reset to the default card arrangement.",
    );

    await page.getByRole("button", { name: "Undo" }).click();
    await expect(page.getByRole("heading", { name: "Top categories" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Add Month totals card" })).toBeVisible();

    await page.getByRole("button", { name: "Remove Summary" }).click();
    await expect(page.locator(".overview-edit-status")).toHaveText("Removed Summary.");
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(page.getByRole("heading", { name: "Summary" })).toBeVisible();

    await page.getByRole("button", { name: "Reset layout" }).click();
    await page.getByRole("button", { name: "Reset", exact: true }).click();
    await page.getByRole("button", { name: "Tidy up" }).click();
    await expect(page.locator(".overview-edit-status")).toHaveText("No empty rows to tidy.");
  });

  test("treats keyboard moves as one transaction and announces blocked steps", async ({ page }) => {
    await openUnlocked(page, { layout: "full" });
    await page.getByRole("button", { name: "Edit layout" }).click();
    await expect(page.locator(".overview-edit-panel")).toBeFocused();
    const positions = async () =>
      page.evaluate(() =>
        Object.fromEntries(
          Array.from(document.querySelectorAll<HTMLElement>(".overview-card")).map((element) => [
            element.dataset.cardKind ?? "",
            `${element.dataset.cardX},${element.dataset.cardY}`,
          ]),
        ),
      );
    const baseline = await positions();
    const moveSummary = page.getByRole("button", { name: /^Move Summary\./ });
    await moveSummary.focus();
    await page.keyboard.press("ArrowDown");
    await expect(page.locator("[data-card-kind='summary']")).toHaveAttribute("data-card-y", "1");
    await expect(page.locator(".wealth-overview > span.sr-only")).toContainText(
      /other cards moved\./,
    );
    await page.keyboard.press("ArrowUp");
    expect(await positions()).toEqual(baseline);
    await expect(moveSummary).toHaveAccessibleName(
      /Column 8, row 1\. 5 columns wide by 7 rows tall/,
    );

    const moveNet = page.getByRole("button", { name: /^Move Net position\./ });
    await moveNet.focus();
    await page.keyboard.press("ArrowUp");
    await expect(page.locator(".wealth-overview > span.sr-only")).toHaveText(
      "Net position is already in the top row.",
    );
    await expect(moveNet).toBeFocused();

    for (let step = 0; step < 8; step += 1) {
      await page.keyboard.press("ArrowDown");
      await expect(moveNet).toBeFocused();
      await expect(moveNet).toBeInViewport();
    }
  });

  test("adds every optional card without scrolling the edit controls away", async ({ page }) => {
    await openUnlocked(page, { layout: "full" });
    await page.getByRole("button", { name: "Edit layout" }).click();
    await expect(page.locator(".overview-edit-panel")).toBeFocused();
    const startScroll = await page.evaluate(() => Math.round(window.scrollY));
    const done = page.locator("#overview-edit-toggle");
    const tidy = page.getByRole("button", { name: "Tidy up" });
    const restore = page.getByRole("button", { name: "Reset layout" });

    await page.getByRole("button", { name: "Add Top categories card" }).click();
    await expect(page.getByRole("button", { name: "Add Top merchants card" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("button", { name: "Add Spending pace card" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("button", { name: "Add Other currencies card" })).toBeFocused();
    await page.keyboard.press("Enter");

    await expect(page.locator(".overview-edit-panel")).toBeFocused();
    await expect(page.locator(".wealth-overview > span.sr-only")).toHaveText(
      "Added Other currencies card.",
    );
    await expect(done).toBeVisible();
    await expect(done).toBeInViewport();
    await expect(tidy).toBeInViewport();
    await expect(restore).toBeInViewport();
    expect(await page.evaluate(() => Math.round(window.scrollY))).toBe(startScroll);
    await expect(page.locator(".overview-card")).toHaveCount(13);
  });

  test("keeps the snapped target under the pointer while the page scrolls under a drag", async ({
    page,
  }) => {
    await openUnlocked(page, { layout: "full" });
    await page.getByRole("button", { name: "Edit layout" }).click();
    await expect(page.locator(".overview-edit-panel")).toBeFocused();
    const handle = page.getByRole("button", { name: /^Move Summary\./ });
    const box = await handle.boundingBox();
    if (!box) throw new Error("move handle is not visible");
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 5, box.y + box.height / 2 + 20, {
      steps: 4,
    });
    const before = await page.evaluate(() => Math.round(window.scrollY));
    await page.mouse.wheel(0, 600);
    await expect
      .poll(async () => page.evaluate(() => Math.round(window.scrollY)))
      .toBeGreaterThan(before + 400);
    await expect
      .poll(async () =>
        page.evaluate(() => {
          const card = document.querySelector<HTMLElement>('[data-card-kind="summary"]');
          const drop = document.querySelector<HTMLElement>(".overview-drop-target");
          return card && drop && card.dataset.cardY === drop.dataset.dropY;
        }),
      )
      .toBe(true);

    // Move the pointer onto a visible cell below the sticky edit dock: the
    // highlighted cell and the card follow the pointer in content space.
    const cell = await page.evaluate(() => {
      const grid = document.querySelector<HTMLElement>(".overview-card-grid");
      if (!grid) return null;
      const rect = grid.getBoundingClientRect();
      const style = getComputedStyle(grid);
      const gap = Number.parseFloat(style.columnGap || style.gap) || 16;
      const columnStep = (grid.clientWidth - gap * 11) / 12 + gap;
      const rowStep = 56 + (Number.parseFloat(style.rowGap) || gap);
      return {
        x: rect.left + columnStep * 8 + 30,
        y: rect.top + rowStep * 4 + 30,
      };
    });
    if (!cell) throw new Error("overview grid is missing");
    await page.mouse.move(cell.x, cell.y, { steps: 5 });
    await expect(page.locator(".overview-drop-target")).toHaveAttribute("data-drop-y", "4");
    await expect(page.locator("[data-card-kind='summary']")).toHaveAttribute("data-card-y", "4");
    await page.mouse.up();
    await expect(page.locator(".overview-drop-target")).toHaveCount(0);
    await expect
      .poll(async () => page.evaluate(() => document.body.className))
      .not.toContain("overview-gesturing");
  });

  test("collapses an expanded card in view mode without leaving a hole", async ({ page }) => {
    await openUnlocked(page, { layout: "full" });
    const monthTotals = page.locator("[data-card-kind='month-totals']");
    await expect(monthTotals).toHaveAttribute("data-card-y", "20");
    const expand = page.getByRole("button", { name: "Expand Credit utilization" });
    await expand.scrollIntoViewIfNeeded();
    await expand.focus();
    await page.keyboard.press("Enter");
    await expect(monthTotals).toHaveAttribute("data-card-y", "25");
    const collapse = page.getByRole("button", { name: "Collapse Credit utilization" });
    await expect(collapse).toBeFocused();
    await expect(collapse).toHaveAttribute("aria-expanded", "true");
    await expect(collapse).toHaveAttribute("aria-controls", "overview-card-body-utilization");

    await page.keyboard.press("Enter");
    await expect(monthTotals).toHaveAttribute("data-card-y", "20");
    await expect(page.getByRole("button", { name: "Expand Credit utilization" })).toBeFocused();
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
    await expect(monthTotals).toHaveAttribute("data-card-y", "20");
  });

  test("keeps collapse layout-neutral after a view switch, reload, and multiple expansions", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openUnlocked(page, { layout: "full" });
    const monthTotals = page.locator("[data-card-kind='month-totals']");
    const positions = async () =>
      page.evaluate(() =>
        Object.fromEntries(
          Array.from(document.querySelectorAll<HTMLElement>(".overview-card")).map((element) => [
            element.dataset.cardKind ?? "",
            [
              element.dataset.cardX,
              element.dataset.cardY,
              element.dataset.cardWidth,
              element.dataset.cardHeight,
              element.classList.contains("is-collapsed"),
            ],
          ]),
        ),
      );
    const baseline = await positions();
    await expect(monthTotals).toHaveAttribute("data-card-y", "20");

    await page.getByRole("button", { name: "Expand Credit utilization" }).click();
    await expect(monthTotals).toHaveAttribute("data-card-y", "25");

    await openPrimaryView(page, "Transactions");
    await expect(page.getByRole("heading", { name: "Transactions", exact: true })).toBeVisible();
    await openPrimaryView(page, "Overview");
    await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Collapse Credit utilization" })).toBeVisible();
    // The quiet control only takes pointer events while hovered.
    await page.locator("[data-card-kind='utilization']").hover();
    await page.getByRole("button", { name: "Collapse Credit utilization" }).click();
    await expect(monthTotals).toHaveAttribute("data-card-y", "20");
    expect(await positions()).toEqual(baseline);

    await page.reload();
    await page.getByRole("button", { name: "Unlock vault" }).click();
    await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
    await expect(monthTotals).toHaveAttribute("data-card-y", "20");

    await page.getByRole("button", { name: "Expand Credit utilization" }).click();
    await page.getByRole("button", { name: "Expand Needs attention" }).click();
    await expect(monthTotals).toHaveAttribute("data-card-y", "25");
    for (const [kind, title] of [
      ["utilization", "Credit utilization"],
      ["attention", "Needs attention"],
    ] as const) {
      await page.locator(`[data-card-kind='${kind}']`).hover();
      await page.getByRole("button", { name: `Collapse ${title}` }).click();
    }
    await expect(monthTotals).toHaveAttribute("data-card-y", "20");
    expect(await positions()).toEqual(baseline);
  });

  test("restores the collapsed layout at 1100 Arcade after a view switch", async ({ page }) => {
    await page.setViewportSize({ width: 1100, height: 760 });
    await openUnlocked(page, { layout: "full" });
    await openSettingsSection(page, "Appearance");
    await page.locator(".theme-card", { hasText: "Arcade" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-skin", "arcade");
    await openPrimaryView(page, "Overview");
    await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
    const monthTotals = page.locator("[data-card-kind='month-totals']");
    await page.getByRole("button", { name: "Expand Credit utilization" }).click();
    await expect(monthTotals).toHaveAttribute("data-card-y", "25");
    await openPrimaryView(page, "Transactions");
    await openPrimaryView(page, "Overview");
    await page.locator("[data-card-kind='utilization']").hover();
    await page.getByRole("button", { name: "Collapse Credit utilization" }).click();
    await expect(monthTotals).toHaveAttribute("data-card-y", "20");
  });

  test("returns to a saved gap and preserves edits made while a card is expanded", async ({
    page,
  }) => {
    await openUnlocked(page, { layout: "full" });
    const monthTotals = page.locator("[data-card-kind='month-totals']");

    await page.getByRole("button", { name: "Edit layout" }).click();
    await page.getByRole("button", { name: /^Move Month totals\./ }).focus();
    await page.keyboard.press("ArrowDown");
    await page.getByRole("button", { name: "Done" }).click();
    await expect(monthTotals).toHaveAttribute("data-card-y", "21");

    await page.getByRole("button", { name: "Expand Credit utilization" }).click();
    await expect(monthTotals).toHaveAttribute("data-card-y", "25");
    await page.locator("[data-card-kind='utilization']").hover();
    await page.getByRole("button", { name: "Collapse Credit utilization" }).click();
    await expect(monthTotals).toHaveAttribute("data-card-y", "21");

    await page.getByRole("button", { name: "Expand Credit utilization" }).click();
    await expect(monthTotals).toHaveAttribute("data-card-y", "25");
    await page.getByRole("button", { name: "Edit layout" }).click();
    await page.getByRole("button", { name: /^Move Month totals\./ }).focus();
    await page.keyboard.press("ArrowDown");
    await page.getByRole("button", { name: "Done" }).click();
    await expect(monthTotals).toHaveAttribute("data-card-y", "26");
    await page.locator("[data-card-kind='utilization']").hover();
    await page.getByRole("button", { name: "Collapse Credit utilization" }).click();
    await expect(monthTotals).toHaveAttribute("data-card-y", "26");
  });

  test("keeps the long ring total inside the donut across ring themes, modes, and sizes", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await injectLongTotalPurchase(page);
    const combinations = [
      ["Arcade", "Light"],
      ["Arcade", "Dark"],
      ["Editorial", "Light"],
      ["Editorial", "Dark"],
      ["Ledger", "Light"],
      ["Ledger", "Dark"],
    ] as const;
    for (const [themeName, mode] of combinations) {
      await openUnlocked(page, { layout: "full" });
      await chooseThemeAndMode(page, themeName, mode);
      for (const [columns, rows] of [
        [4, 3],
        [5, 5],
        [8, 5],
        [12, 5],
      ] as const) {
        await setCompositionSize(page, columns, rows);
        await expectRingTotalInsideHole(page);
      }
    }
  });

  test("keeps the long Ledger ring total inside the donut at 1100x760", async ({ page }) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width: 1100, height: 760 });
    await injectLongTotalPurchase(page);
    for (const mode of ["Light", "Dark"] as const) {
      await openUnlocked(page, { layout: "full" });
      await chooseThemeAndMode(page, "Ledger", mode);
      await setCompositionSize(page, 4, 3);
      await expectRingTotalInsideHole(page);
    }
  });

  test("shows every Month totals label in full at 7x4", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openUnlocked(page, { layout: "full" });
    await openSettingsSection(page, "Appearance");
    await page.locator(".theme-card", { hasText: "Arcade" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-skin", "arcade");
    await openPrimaryView(page, "Overview");
    await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
    await page.getByRole("button", { name: "Edit layout", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Arrange your overview" })).toBeVisible();
    const expand = page.getByRole("button", { name: "Expand Month totals", exact: true });
    if ((await expand.count()) > 0) await expand.click();
    await resizeCardByKeyboard(page, "Month totals", 7, 4);
    await page.getByRole("button", { name: "Done", exact: true }).click();
    const card = page.locator("[data-card-kind='month-totals']");
    const labels = [
      "Purchases",
      "Refunds",
      "Fees & interest",
      "Pending",
      "Eligible rows · USD",
      "Pending rows · all currencies",
      "All rows · all currencies",
    ];
    await expect(card.locator(".month-details-stats dt")).toHaveText(labels);
    const clipped = await card
      .locator(".month-details-stats dt, .month-details-stats dd")
      .evaluateAll((elements) =>
        elements
          .filter(
            (element) =>
              element.scrollWidth > element.clientWidth + 0.5 ||
              element.scrollHeight > element.clientHeight + 0.5,
          )
          .map((element) => element.textContent),
      );
    expect(clipped).toEqual([]);
  });
});
