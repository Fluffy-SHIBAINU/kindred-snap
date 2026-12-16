// Signed in, on the 3106 dev server: FAST_SCAN on, the pay step on in test mode (PAYMENTS_SCAN=test, fake key strings)
// and the local seam (src/lib/server/fastScanE2e.ts): fictional hospitals, synthetic sheets and fake payments that never
// reach Stripe and draw no payment page. The seam's checkout goes straight to its return address; the household size
// picks what happened there: 1 paid, 2 cancelled, 3 still confirming. One account runs these in order: its first scan is
// free, and every later one is paid for. axe on each screen; with SNAP_SHOTS_DIR set, each is saved at 390 and 1280 wide.
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

test.describe.configure({ mode: "serial", timeout: 120_000 }); // one account's ledger, in order; `next dev` compiles on first use

const SHOTS = process.env.SNAP_SHOTS_DIR;

async function check(page: Page, name: string) {
  await page.waitForLoadState("networkidle");
  await page.waitForFunction(() => document.title !== "");
  await page.evaluate(() =>
    Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))),
  );
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  const size = page.viewportSize()!;
  await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    const height = await page.evaluate(() => Math.max(844, ...[...document.querySelectorAll("*")].map((el) => el.scrollHeight - el.clientHeight + 844)));
    await page.setViewportSize({ width, height: Math.min(height, 4000) });
    await page.waitForTimeout(700);
    await page.screenshot({ path: join(SHOTS, `${name}-${width}.png`) });
  }
  await page.setViewportSize(size);
}

/** A hospital (Riverbend unless named), its questions with `household` people, then 4a or 4b. */
async function toReady(page: Page, household: string, hospital = "Riverbend Community Hospital") {
  await page.goto("/scan");
  await page.getByRole("searchbox", { name: "Search by hospital name or city" }).fill(hospital.split(" ")[0]);
  await page.getByRole("button", { name: new RegExp(`^${hospital}`) }).click();
  await page.waitForURL(/\/questions/);
  await page.getByLabel("People in the patient’s home").fill(household);
  await page.getByLabel("The patient’s yearly household income, about").fill("37,560");
  await page.getByLabel("The patient’s home state").selectOption({ label: "Washington" });
  await page.getByRole("radio", { name: "No", exact: true }).check();
  await page.getByRole("checkbox", { name: "None of these" }).check();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.waitForURL(/\/ready$/);
}

test("4a for the account's first scan: Free and “Your first scan is free.”, and no payment", async ({ page }) => {
  await toReady(page, "1");
  await expect(page.getByRole("heading", { level: 1, name: "Ready to Check" })).toBeVisible();
  await expect(page.getByText("Free", { exact: true })).toBeVisible();
  await expect(page.getByText("Your first scan is free.")).toBeVisible();
  await expect(page.getByText("$0.99")).toHaveCount(0);
  await check(page, "20-4a-first-free");
  await page.getByRole("button", { name: "Run Fast Scan" }).click();
  await page.waitForURL(/\/case\/[^/]+\/scan$/);
  await expect(page.getByRole("heading", { level: 1, name: "A Reduction Looks Likely" })).toBeVisible();
});

test("4b for a later scan, then paid: 5a with “Paid $0.99.” and the feed, then the answer", async ({ page }) => {
  await toReady(page, "1");
  await expect(page.getByRole("heading", { level: 1, name: "Ready to Check" })).toBeVisible();
  await expect(page.getByText("$0.99")).toBeVisible();
  await expect(page.getByText("You pay on the payment provider’s page, then come back here.")).toBeVisible();
  await expect(page.getByText("Your first scan is free.")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Change my answers" })).toBeVisible();
  await check(page, "21-4b-later-scan");

  // hold the move to the answer so 5a stays on screen
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  await page.route(/\/case\/[^/]+\/scan(\?.*)?$/, async (route) => {
    await held;
    await route.continue();
  });
  await page.getByRole("button", { name: "Continue to payment" }).click();
  await page.waitForURL(/\/case\/[^/]+\/pay$/);
  await expect(page.getByRole("heading", { level: 1, name: "We’re On It" })).toBeVisible();
  await expect(page.getByText("Paid $0.99.")).toBeVisible();
  await expect(page.getByText("Reading Riverbend Community Hospital’s policy")).toBeVisible();
  await check(page, "22-5a-paid");
  release();
  await page.waitForURL(/\/case\/[^/]+\/scan$/);
  await expect(page.getByRole("heading", { level: 1, name: "A Reduction Looks Likely" })).toBeVisible();
});

test("cancelled on the provider's page: 5b, nothing was charged", async ({ page }) => {
  await toReady(page, "2");
  await page.getByRole("button", { name: "Continue to payment" }).click();
  await page.waitForURL(/\/case\/[^/]+\/pay$/);
  await expect(page.getByRole("heading", { level: 1, name: "Payment Cancelled" })).toBeVisible();
  await expect(page.getByText("Nothing was charged.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
  await check(page, "23-5b-cancelled");
});

test("not confirmed yet: 5c, which keeps asking by itself", async ({ page }) => {
  await toReady(page, "3");
  await page.getByRole("button", { name: "Continue to payment" }).click();
  await page.waitForURL(/\/case\/[^/]+\/pay$/);
  await expect(page.getByRole("heading", { level: 1, name: "Confirming Your Payment" })).toBeVisible();
  // one live region, one sentence per line
  await expect(page.getByRole("status").locator("p")).toHaveText(["This takes a few seconds.", "This page moves on by itself."]);
  await check(page, "24-5c-confirming");
});

test("the payment page did not open (Stripe made no session, 502): 4b stays, says so under the button, and the button works again", async ({ page }) => {
  await toReady(page, "4");
  const button = page.getByRole("button", { name: "Continue to payment" });
  const status = page.getByRole("status").filter({ hasText: "The payment page did not open." });
  await button.click();
  // one polite region (role status), both sentences, one per line; the person stays on 4b and focus stays on the button
  await expect(status.locator("p")).toHaveText(["The payment page did not open.", "Nothing was charged."]);
  await expect(page).toHaveURL(/\/ready$/);
  await expect(button).toBeFocused();
  await expect(button).not.toHaveAttribute("aria-disabled", "true");
  await check(page, "26-4b-not-opened");
  // pressing again clears the lines before the new try, then they show again (the seam refuses again)
  await page.route("**/api/v1/checkout", async (route) => {
    await new Promise((r) => setTimeout(r, 800));
    await route.continue();
  });
  await button.click();
  await expect(page.getByText("The payment page did not open.")).toHaveCount(0);
  await expect(button).toHaveAttribute("aria-disabled", "true");
  await expect(status.locator("p")).toHaveText(["The payment page did not open.", "Nothing was charged."]);
  await expect(page).toHaveURL(/\/ready$/);
});

test("a paid scan given back by a non-answer: 4a with no price, “You already paid for a scan.” and “This one uses it.”, and the button runs it", async ({ page }) => {
  // Harbor Point: the seam's Waive answers the pick, 4b and the checkout, and is unreachable at the paid scan's run, so it
  // meets 6f and goes back unused. A checkout refused anyway (cant_check) loads /ready again: press once more.
  await toReady(page, "1", "Harbor Point Hospital");
  const pay = page.getByRole("button", { name: "Continue to payment" });
  for (let i = 0; i < 4; i++) {
    await expect(pay).toBeEnabled();
    const answered = page.waitForResponse((r) => r.url().endsWith("/api/v1/checkout"));
    await pay.click();
    if ((await answered).status() === 200) break;
    // refused: the page loads /ready again, and its button is pressable once that page is in
    await page.waitForLoadState("load");
  }
  await page.waitForURL(/\/case\/[^/]+\/scan$/);
  await expect(page.getByRole("heading", { level: 1, name: "We Can’t Check This Hospital Right Now" })).toBeVisible();

  await toReady(page, "1");
  await expect(page.getByRole("heading", { level: 1, name: "Ready to Check" })).toBeVisible();
  await expect(page.getByText("You already paid for a scan.", { exact: true })).toBeVisible();
  await expect(page.getByText("This one uses it.", { exact: true })).toBeVisible();
  await expect(page.getByText("Free", { exact: true })).toHaveCount(0);
  await expect(page.getByText("$0.99")).toHaveCount(0);
  await expect(page.getByText("Your first scan is free.")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Continue to payment" })).toHaveCount(0);
  await check(page, "25-4a-paid-unused");
  await page.getByRole("button", { name: "Run Fast Scan" }).click();
  await page.waitForURL(/\/case\/[^/]+\/scan$/);
  await expect(page.getByRole("heading", { level: 1, name: "A Reduction Looks Likely" })).toBeVisible();
});

// moved from the 3104 spec, which now runs PRACTICE_CASES off: this server keeps the practice flow on
test("a real bill case stopped by the investigation lock goes to the picker, which says why (W36)", async ({ page }) => {
  await page.goto("/case/00000000-0000-4000-8000-0000000e2e36/income");
  await page.getByLabel("Test’s yearly household income, about").fill("37,560");
  await page.getByLabel("People in Test’s home").fill("1");
  await page.getByRole("button", { name: "Start the case" }).click();
  await page.waitForURL(/\/scan\?from=bill$/);
  await expect(page.getByText("To check this bill, choose the hospital that sent it.")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1, name: "Which Hospital Sent the Bill?" })).toBeVisible();
  await check(page, "20-picker-w36");
});

test("a hospital that stops being checkable after the questions: /ready shows the picker's answer in 4b's place, and 4b again once it can be (PR 6e)", async ({ page }) => {
  // the seam's second read of each (4b's) fails: another version (6f), no income levels (W18), Waive unreachable (W19)
  const cases = [
    ["Aspen Falls Hospital", "We Can’t Check This Hospital Yet", "Aspen Falls Hospital is not one yet.", "27-ready-cant-check"],
    ["Birchwood Hospital", "We Can’t Check This Hospital Yet", "Birchwood Hospital’s policy does not set its help by income, so Snap cannot check it.", "28-ready-no-income-rules"],
    ["Coral Cove Hospital", "We Can’t Check This Hospital Right Now", "Snap could not read Coral Cove Hospital’s policy just now.", "29-ready-unreachable"],
  ];
  for (const [hospital, title, line, shot] of cases) {
    await toReady(page, "1", hospital);
    await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
    await expect(page.getByText(line)).toBeVisible();
    await expect(page.getByText("$0.99")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Continue to payment" })).toHaveCount(0);
    await check(page, shot);
  }
  // W19's Try again reads the hospital again, which answers now: 4b
  await page.getByRole("link", { name: "Try again" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Ready to Check" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Continue to payment" })).toBeVisible();
});

test("a 4b restored by the browser's Back (pageshow, persisted): the button works again, and the earlier press's late answer moves nobody (PR 6e)", async ({ page }) => {
  await toReady(page, "4");
  const button = page.getByRole("button", { name: "Continue to payment" });
  // the first press's answer is held, then arrives after the restore with a page to go to
  let answer!: () => void;
  const held = new Promise<void>((r) => (answer = r));
  await page.route("**/api/v1/checkout", async (route) => {
    await held;
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ url: new URL("/", page.url()).href }) });
  });
  await button.click();
  await expect(button).toHaveAttribute("aria-disabled", "true");
  // Playwright's Chromium keeps no page in the back/forward cache here (PR 6d), so the restore is the browser's own event
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
  await expect(button).not.toHaveAttribute("aria-disabled", "true");
  const late = page.waitForResponse((r) => r.url().endsWith("/api/v1/checkout"));
  answer();
  await late;
  await page.waitForTimeout(500);
  await expect(page).toHaveURL(/\/ready$/);
  await expect(page.getByText("The payment page did not open.")).toHaveCount(0);
  // the button works: the seam's own answer for this case (502) shows the lines
  await page.unroute("**/api/v1/checkout");
  await button.click();
  await expect(page.getByRole("status").filter({ hasText: "The payment page did not open." }).locator("p")).toHaveText(["The payment page did not open.", "Nothing was charged."]);
});
