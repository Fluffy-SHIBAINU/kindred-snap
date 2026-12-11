// Signed in, on the 3102 dev server with the stand-in session (playwright.config.ts). Account A against account B for
// the profile is in vitest (tests/profile.test.ts), where two sessions can be stood in.
import { expect, test } from "@playwright/test";
import { BYPASS_EMAIL } from "../../../playwright.config";

test.describe.configure({ timeout: 120_000 }); // `next dev` compiles each route on first use

test("Account shows the session's email and saves, clears and refuses a name", async ({ page }) => {
  await page.goto("/account");
  await expect(page.getByRole("heading", { level: 2, name: "Profile" })).toBeVisible();
  await expect(page.getByText(BYPASS_EMAIL)).toBeVisible();

  const name = page.getByLabel("Your name");
  await name.fill("<b>x</b>");
  await page.getByRole("button", { name: "Save" }).click();
  await page.waitForURL(/\/account\?profile=saved$/);
  await expect(page.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();
  await page.goto("/account");
  await expect(page.getByLabel("Your name")).toHaveValue("<b>x</b>");
  await expect(page.locator("b", { hasText: "x" })).toHaveCount(0);

  await page.getByLabel("Your name").fill("a".repeat(81));
  await page.getByRole("button", { name: "Save" }).click();
  await page.waitForURL(/\/account\?profile=too_long$/);
  await expect(page.getByText("Your name is too long. Use 80 characters or fewer.")).toBeVisible();
  await expect(page.getByLabel("Your name")).toHaveValue("<b>x</b>");

  await page.getByLabel("Your name").fill("");
  await page.getByRole("button", { name: "Save" }).click();
  await page.waitForURL(/\/account\?profile=saved$/);
  await expect(page.getByLabel("Your name")).toHaveValue("");
});
