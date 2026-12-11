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
