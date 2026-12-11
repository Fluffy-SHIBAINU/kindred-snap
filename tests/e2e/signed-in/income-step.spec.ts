// Signed in, on the 3102 dev server with the stand-in session (playwright.config.ts). The practice path's income step:
// a second press while the case is starting sends nothing, and Back to the finished step shows where the case is now.
import { expect, test, type Page } from "@playwright/test";

test.describe.configure({ timeout: 120_000 }); // `next dev` compiles each route on first use

async function practiceIncome(page: Page) {
  await page.goto("/snap");
  await page.getByRole("button", { name: "Use the practice bill" }).click();
  await page.waitForURL(/\/case\/walk-[A-Za-z0-9]{6}\/income$/);
  await page.getByLabel("Dorothy’s yearly household income, about").fill("24000");
  await page.getByLabel("People in Dorothy’s home").fill("2");
}

test("a second press on Start the case while it is starting sends nothing", async ({ page }) => {
  await practiceIncome(page);
  // every server action POST, on any URL: a second press that slipped through is queued and sent after the redirect
  const posts: string[] = [];
  page.on("request", (r) => r.method() === "POST" && r.headers()["next-action"] && posts.push(r.url()));
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  // hold the form's POST so the pending state lasts until the second press is done
  await page.route(/\/income$/, async (route) => {
    if (route.request().method() === "POST") await held;
    await route.continue();
  });

  const start = page.getByRole("button", { name: "Start the case" });
  await start.click();
  await expect(start).toHaveAttribute("aria-busy", "true");
  await expect(start).toHaveAttribute("aria-disabled", "true");
  await expect.poll(() => posts.length).toBe(1);
  // aria-disabled keeps the button pressable (Playwright counts it as disabled), so the second press is forced
  await start.click({ force: true });
  await expect(start).toHaveAttribute("aria-busy", "true");
  expect(posts).toHaveLength(1);

  release();
  await page.waitForURL(/\/(working|result)/, { timeout: 60_000 });
  await page.waitForLoadState("networkidle");
  expect(posts).toHaveLength(1);
});

test("Back to the finished income step shows the case where it is now, not the income form", async ({ page }) => {
  await practiceIncome(page);
  await page.getByRole("button", { name: "Start the case" }).click();
  await page.waitForURL(/\/(working|result)/, { timeout: 60_000 });

  // Back lands on the income URL first (a history step, no request); only then does the screen read the case again
  await Promise.all([page.waitForURL(/\/income$/), page.goBack()]);
  await expect(page).toHaveURL(/\/(working|result)/);
  await expect(page.getByRole("heading", { level: 1, name: "Your Income" })).toBeHidden();
  await expect(page.getByRole("button", { name: "Start the case" })).toBeHidden();
});
