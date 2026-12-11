// Signed in, on the 3102 dev server with the stand-in session (playwright.config.ts). A tap that starts server work shows
// its pending state in the first frame after the tap, while the server has not answered yet.
import { expect, test, type Page } from "@playwright/test";

test.describe.configure({ timeout: 120_000 }); // `next dev` compiles each route on first use

/** After the next click on `selector`, whether `pending` (run in the page) is true in the first animation frame. */
async function pendingInFirstFrame(page: Page, selector: string, pending: string) {
  await page.evaluate(
    ([selector, pending]) => {
      const w = window as unknown as { firstFrame?: boolean };
      document.querySelector(selector)!.addEventListener(
        "click",
        () => requestAnimationFrame(() => (w.firstFrame = new Function("el", `return ${pending}`)(document.querySelector(selector)))),
        { once: true },
      );
    },
    [selector, pending],
  );
}

test("Start the case shows its spinner in the first frame, before the server answers", async ({ page }) => {
  await page.goto("/snap");
  await page.getByRole("button", { name: "Use the practice bill" }).click();
  await page.waitForURL(/\/case\/walk-[A-Za-z0-9]{6}\/income$/);
  await page.getByLabel("Dorothy’s yearly household income, about").fill("24000");
  await page.getByLabel("People in Dorothy’s home").fill("2");
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  let answered = false;
  await page.route(/\/income$/, async (route) => {
    if (route.request().method() === "POST") await held;
    await route.continue();
    answered = true;
  });

  await pendingInFirstFrame(page, "button[form=income-form]", `el.getAttribute("aria-busy") === "true" && !!el.querySelector("svg")`);
  const start = page.getByRole("button", { name: "Start the case" });
  await start.click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { firstFrame?: boolean }).firstFrame)).toBe(true);
  await expect(start.locator("svg")).toBeVisible();
  expect(answered).toBe(false);

  release();
  await page.waitForURL(/\/(working|result)/, { timeout: 60_000 });
});

test("a case tile shows its spinner from the tap until the case screen arrives", async ({ page }) => {
  await page.goto("/snap");
  await page.getByRole("button", { name: "Use the practice bill" }).click();
  await page.waitForURL(/\/income$/);
  await page.goto("/resume");
  const tile = page.locator("ul a").first();
  const href = (await tile.getAttribute("href"))!;
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  // hold the router's request for the case screen
  await page.route(
    (url) => url.pathname.startsWith("/case/"),
    async (route) => {
      await held;
      await route.continue();
    },
  );

  await tile.click();
  await expect(tile.locator("svg")).toBeVisible();
  await expect(page).toHaveURL(/\/resume$/);

  release();
  await page.waitForURL((url) => url.pathname === href.split("?")[0], { timeout: 60_000 });
  await expect(page.getByRole("heading", { level: 1, name: "Your Income" })).toBeVisible();
});
