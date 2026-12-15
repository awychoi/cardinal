import { expect, test, type Page } from "@playwright/test";
import { openPrimaryView, openUnlocked } from "./helpers";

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

test.describe("customizable overview (browser mock)", () => {
  test("moves cards by snapping, resizes from the corner, and keeps the layout through themes and lock", async ({
    page,
  }) => {
    await openUnlocked(page);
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
    await expect(comingUpList.getByRole("listitem")).toHaveCount(4);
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
    await expect(comingUpList.getByRole("listitem")).toHaveCount(1);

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
    await openUnlocked(page);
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

    // Restore puts the familiar order, positions, sizes, and add chips back.
    await page.getByRole("button", { name: "Restore default cards" }).click();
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
});
