import { expect, test } from "@playwright/test";
import { openPrimaryView, openUnlocked } from "./helpers";

async function cardKinds(page: import("@playwright/test").Page): Promise<string[]> {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLElement>(".overview-card")).map(
      (element) => element.dataset.cardKind ?? "",
    ),
  );
}

test.describe("customizable overview (browser mock)", () => {
  test("adds, removes, resizes, and reorders cards, then keeps the layout through themes and lock", async ({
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

    // Shrinking Coming up with the keyboard drops the extra payment rows.
    const comingUpList = page.getByRole("list", { name: "Upcoming payments" });
    await expect(comingUpList.getByRole("listitem")).toHaveCount(4);
    await page.getByRole("button", { name: /Resize Coming up\. 5 columns by 7 rows\./ }).focus();
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("ArrowUp");
    await expect(
      page.getByRole("button", { name: /Resize Coming up\. 5 columns by 5 rows\./ }),
    ).toBeVisible();
    await expect(comingUpList.getByRole("listitem")).toHaveCount(1);

    // Move Coming up ahead of accounts with the card handle.
    await page.getByRole("button", { name: /Reorder Coming up\./ }).focus();
    await page.keyboard.press("ArrowUp");
    await expect
      .poll(() => cardKinds(page))
      .toEqual(expect.arrayContaining(["net-position", "upcoming", "accounts"]));
    expect((await cardKinds(page)).slice(0, 3)).toEqual(["net-position", "upcoming", "accounts"]);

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
    await expect(
      await page.locator(".overview-card[data-card-kind='upcoming']").getAttribute("style"),
    ).toContain("--card-height: 5");
    await page.getByRole("button", { name: "Edit layout" }).click();
    await expect(
      page.getByRole("button", { name: /Resize Coming up\. 5 columns by 5 rows\./ }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Add Summary card" })).toBeVisible();
  });

  test("drags and resizes cards with the pointer and restores the defaults", async ({ page }) => {
    await openUnlocked(page);
    await page.getByRole("button", { name: "Edit layout" }).click();

    // Drag Summary's handle over the net-position card to move it ahead.
    const handle = page.getByRole("button", { name: /Reorder Summary\./ });
    await handle.scrollIntoViewIfNeeded();
    const handleBox = await handle.boundingBox();
    const targetBox = await page.locator("[data-card-kind='net-position']").boundingBox();
    if (!handleBox || !targetBox) throw new Error("overview cards are not visible");
    await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(targetBox.x + targetBox.width / 2, targetBox.y + 140, { steps: 12 });
    await page.mouse.up();
    await expect.poll(async () => (await cardKinds(page))[0]).toBe("summary");

    // Drag the corner handle one column wider and one row taller.
    const resize = page.getByRole("button", { name: /Resize Summary\. 5 columns by 7 rows\./ });
    await resize.scrollIntoViewIfNeeded();
    const resizeBox = await resize.boundingBox();
    if (!resizeBox) throw new Error("resize handle is not visible");
    await page.mouse.move(resizeBox.x + resizeBox.width / 2, resizeBox.y + resizeBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(
      resizeBox.x + resizeBox.width / 2 + 100,
      resizeBox.y + resizeBox.height / 2 + 80,
      { steps: 10 },
    );
    await page.mouse.up();
    await expect(
      page.getByRole("button", { name: /Resize Summary\. 6 columns by 8 rows\./ }),
    ).toBeVisible();

    // Restore puts the familiar order, sizes, and add chips back.
    await page.getByRole("button", { name: "Restore default cards" }).click();
    await expect.poll(async () => (await cardKinds(page))[0]).toBe("net-position");
    await expect(
      page.getByRole("button", { name: /Resize Summary\. 5 columns by 7 rows\./ }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Add Top categories card" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Add Summary card" })).toHaveCount(0);
  });
});
