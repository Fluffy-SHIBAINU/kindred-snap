// Signed in, on the 3102 dev server with the stand-in session (playwright.config.ts). One account only: another
// account's case here is a seeded fixture case, owned by the demo helper. Account A against account B is in vitest
// (tests/caseAccess.test.ts), where two sessions can be stood in.
import { expect, test } from "@playwright/test";

test.describe.configure({ timeout: 120_000 }); // `next dev` compiles each route on first use

test("the practice bill starts a case for this account, and Find Your Case lists it and opens it", async ({ page }) => {
  await page.goto("/snap");
  await expect(page.getByRole("heading", { level: 1, name: "Take a Photo of the Bill" })).toBeVisible();
  await page.getByRole("button", { name: "Use the practice bill" }).click();
  await page.waitForURL(/\/case\/walk-[A-Za-z0-9]{6}\/income$/);
  await expect(page.getByRole("heading", { level: 1, name: "Your Income" })).toBeVisible();
  await expect(page.getByText("Without signing in")).toHaveCount(0);
  const id = /walk-[A-Za-z0-9]{6}/.exec(page.url())![0];
  const code = "SNAP-" + id.slice(5).toUpperCase();

  await page.goto("/resume");
  await expect(page.getByRole("heading", { level: 1, name: "Find Your Case" })).toBeVisible();
  await page.getByRole("link", { name: new RegExp(code) }).click();
  await page.waitForURL(new RegExp(`/case/${id}/income$`));

  await page.goto("/resume");
  await page.getByLabel("Case code").fill(code);
  await page.getByRole("button", { name: "Open my case" }).click();
  await page.waitForURL(new RegExp(`/case/${id}/income$`));
});

test("another account's case is not found, by link or by code", async ({ page }) => {
  const res = await page.goto("/case/edge-connector-down/working");
  expect(res!.status()).toBe(404);
  await expect(page.getByRole("heading", { level: 1, name: "Not Available" })).toBeVisible();
  expect(await res!.text()).not.toMatch(/SNAP-8PX3RC|Dorothy|Riverbend/);

  for (const code of ["SNAP-8PX3RC", "SNAP-ZZZZZZ"]) {
    await page.goto("/resume");
    await page.getByLabel("Case code").fill(code);
    await page.getByRole("button", { name: "Open my case" }).click();
    await page.waitForURL(/\/resume\?notfound=1$/);
    await expect(page.getByText("No case has that code. Check the letters and try again.")).toBeVisible();
  }
});

test("See a case gives this account its own copy, and a send on the shared showcase never changes it", async ({ page }) => {
  await page.goto("/sample");
  await page.waitForURL(/\/case\/walk-[A-Za-z0-9]{6}\/result\?/);
  await expect(page.getByRole("button", { name: "Draft the letters and send" })).toBeVisible();

  await page.goto("/case/demo/result");
  await page.getByRole("button", { name: "Draft the letters and send" }).click();
  await page.waitForURL(/\/case\/walk-[A-Za-z0-9]{6}\/done\?/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Done");
  await page.goto("/case/demo/result");
  await expect(page.getByRole("button", { name: "Draft the letters and send" })).toBeVisible();
});
