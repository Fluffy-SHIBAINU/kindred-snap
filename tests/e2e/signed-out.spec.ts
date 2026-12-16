// Signed out, on the production build: Home, Sign in and the practice bill download are open; every case entry point sends to sign-in and back.
// Redirects are read, not followed: following one would leave this machine for id.kindred-ai.dev.
import { expect, test } from "@playwright/test";

const ENTRY_POINTS = ["/snap", "/sample", "/account", "/resume", "/case/demo/result", "/case/walk-ABC234/result?income=3756000&hh=1", "/pay/return?purchase=p-1"];

test("Home shows, with Sign in", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
  await expect(page.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/sign-in?next=%2F");
});

test("Home shows no money at all: no figure from a case, no Confirmed label and no letter date (rules 3 and 4)", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
  await expect(page.getByText(/\$\d/)).toHaveCount(0);
  await expect(page.getByText(/Estimated|Confirmed/)).toHaveCount(0);
  await expect(page.getByText(/letter dated/)).toHaveCount(0);
});

test("the practice bill downloads without sign-in", async ({ request }) => {
  const res = await request.get("/practice-bill", { maxRedirects: 0 });
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toBe("image/png");
  expect(res.headers()["content-disposition"]).toBe('attachment; filename="kindred-snap-practice-bill.png"');
});

test("Home's practice bill link saves the file, signed out", async ({ page }) => {
  await page.goto("/");
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "Download a practice bill" }).click()]);
  expect(download.suggestedFilename()).toBe("kindred-snap-practice-bill.png");
  expect(await download.failure()).toBeNull();
  expect(page.url()).not.toContain("/sign-in");
});

for (const path of ENTRY_POINTS) {
  test(`${path} sends to sign-in and back`, async ({ request }) => {
    const res = await request.get(path, { maxRedirects: 0 });
    expect(res.status()).toBe(303);
    const to = new URL(res.headers()["location"], "http://localhost:3100");
    expect(to.pathname).toBe("/sign-in");
    expect(to.searchParams.get("next")).toBe(path);
    // nothing of a case in the answer
    expect(await res.text()).not.toMatch(/SNAP-[A-Z0-9]{6}|Dorothy|Riverbend/);
  });
}

test("an old snap_visitor cookie opens nothing", async ({ request }) => {
  const headers = { cookie: "snap_visitor=11111111-1111-4111-8111-111111111111" };
  for (const path of ["/resume", "/account", "/case/demo/result"]) {
    const res = await request.get(path, { maxRedirects: 0, headers });
    expect(res.status()).toBe(303);
    expect(new URL(res.headers()["location"], "http://localhost:3100").pathname).toBe("/sign-in");
  }
});

test("Fast Scan is off on the production build: /scan is 404 and Home has no entry to it", async ({ page, request }) => {
  expect((await request.get("/scan", { maxRedirects: 0 })).status()).toBe(404);
  await page.goto("/");
  await expect(page.getByRole("link", { name: "Check a hospital bill" })).toHaveCount(0);
  await expect(page.locator('a[href="/scan"]')).toHaveCount(0);
});
