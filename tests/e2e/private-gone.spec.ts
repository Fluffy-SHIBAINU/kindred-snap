// Private mode was removed: an old /private address lands on Home and the flow is not served.
import { expect, test } from "@playwright/test";

for (const path of ["/private", "/private/anything"]) {
  test(`${path} goes to Home`, async ({ page }) => {
    const response = await page.goto(path);
    expect(response!.status()).toBe(200);
    expect(new URL(page.url()).pathname).toBe("/");
    await expect(page.getByText("Incognito — Private Mode")).toHaveCount(0);
  });
}
