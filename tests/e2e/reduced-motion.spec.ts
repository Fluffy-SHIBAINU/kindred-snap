import { expect, test } from "@playwright/test";

// With Reduce Motion on, nothing moves: the home ground is still and content is there at once (DESIGN.md §7).
const running = () => document.getAnimations().filter((a) => a.playState === "running").length;

test("home moves with motion allowed", async ({ browser }) => {
  const ctx = await browser.newContext({ reducedMotion: "no-preference" });
  const page = await ctx.newPage();
  await page.goto("/");
  expect(await page.evaluate(running)).toBeGreaterThan(0);
  await ctx.close();
});

test("home is still with Reduce Motion, and its content is there at once", async ({ browser }) => {
  const ctx = await browser.newContext({ reducedMotion: "reduce" });
  const page = await ctx.newPage();
  await page.goto("/");
  expect(await page.evaluate(running)).toBe(0);
  const hero = page.getByRole("heading", { level: 1 });
  expect(await hero.evaluate((h) => getComputedStyle(h.closest(".enter-once") ?? h).opacity)).toBe("1");
  await ctx.close();
});

// A press moves on a spring once Motion has loaded (Springs.tsx); with Reduce Motion the same press does not move.
for (const reducedMotion of ["no-preference", "reduce"] as const) {
  test(`a press ${reducedMotion === "reduce" ? "stands still with Reduce Motion" : "moves on a spring"}`, async ({ browser }) => {
    const ctx = await browser.newContext({ reducedMotion });
    const page = await ctx.newPage();
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-springs", "");
    const link = page.getByRole("link", { name: /Snap a bill/ }).first();
    const box = (await link.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(400);
    const scale = await link.evaluate((el) => getComputedStyle(el).scale);
    await page.mouse.up();
    if (reducedMotion === "reduce") expect(["none", "1"]).toContain(scale);
    else expect(scale).toBe("0.97");
    await ctx.close();
  });
}
