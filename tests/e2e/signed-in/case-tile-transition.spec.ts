// Signed in, on the 3102 dev server with the stand-in session (playwright.config.ts). A case tile opens its own case,
// with the View Transitions API (the tile grows into the screen) and without it (the screen simply arrives).
import { expect, test, type Page } from "@playwright/test";

test.describe.configure({ timeout: 120_000 }); // `next dev` compiles each route on first use

async function openFromTile(page: Page) {
  await page.goto("/snap");
  await page.getByRole("button", { name: "Use the practice bill" }).click();
  await page.waitForURL(/\/case\/walk-[A-Za-z0-9]{6}\/income$/);
  const own = new URL(page.url()).pathname;
  await page.goto("/resume");
  await page.locator(`ul a[href="${own}"]`).click();
  await page.waitForURL((url) => url.pathname === own);
  await expect(page.getByRole("heading", { level: 1, name: "Your Income" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Start the case" })).toBeVisible();
}

test("with View Transitions, a case tile grows into its own case", async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { transitions: number };
    w.transitions = 0;
    const start = Document.prototype.startViewTransition;
    if (start) Document.prototype.startViewTransition = function (...a: Parameters<typeof start>) { w.transitions++; return start.apply(this, a); };
  });
  await openFromTile(page);
  expect(await page.evaluate(() => (window as unknown as { transitions: number }).transitions)).toBeGreaterThan(0);
});

test("without View Transitions, a case tile still lands on its own case", async ({ page }) => {
  await page.addInitScript(() => {
    delete (Document.prototype as Partial<Document>).startViewTransition;
  });
  await openFromTile(page);
  expect(await page.evaluate(() => "startViewTransition" in document)).toBe(false);
});
