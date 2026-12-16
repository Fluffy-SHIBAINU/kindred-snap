// Signed in, on the 3102 dev server where FAST_SCAN is not set and PRACTICE_CASES is on: every Fast Scan page answers 404
// and Home keeps the practice flow's bill entry, with no Fast Scan link. The switch-on side is tests/e2e/fast-scan/fast-scan.spec.ts on 3104.
import { expect, test } from "@playwright/test";

test.describe.configure({ timeout: 120_000 }); // `next dev` compiles each route on first use

for (const path of ["/scan", "/scan?from=bill", "/case/demo/questions", "/case/demo/ready", "/case/demo/scan"]) {
  test(`${path} is 404 with FAST_SCAN off`, async ({ request }) => {
    expect((await request.get(path, { maxRedirects: 0 })).status()).toBe(404);
  });
}

test("Home has no Fast Scan entry with FAST_SCAN off", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("link", { name: /Snap a bill/ }).first()).toBeVisible();
  await expect(page.getByRole("link", { name: "Check a hospital bill" })).toHaveCount(0);
  await expect(page.locator('a[href="/scan"]')).toHaveCount(0);
});
