// Signed in, on the 3104 dev server with FAST_SCAN on and the local seam (src/lib/server/fastScanE2e.ts): fictional
// hospitals, synthetic sheets from a fake Waive. Every Fast Scan screen, each picker refusal, each error line, the W36
// redirect, the picker by keyboard alone, and Reduce Motion; axe on each screen. With SNAP_SHOTS_DIR set, each screen is
// saved at 390 and 1280 wide for review (never committed).
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

test.describe.configure({ timeout: 120_000 }); // `next dev` compiles each route on first use

const SHOTS = process.env.SNAP_SHOTS_DIR;
const REAL_BILL_CASE = "00000000-0000-4000-8000-0000000e2e36";

/** axe (WCAG 2 A and AA) on the screen as it is, then the review screenshots when asked for. */
async function check(page: Page, name: string) {
  await page.waitForLoadState("networkidle");
  // `next dev` streams the title in, and the arrival fades pass through low contrast: check the settled screen
  await page.waitForFunction(() => document.title !== "");
  await page.evaluate(() =>
    Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))),
  );
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  const size = page.viewportSize()!;
  await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" }); // the dev tools badge
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    // the page scrolls inside its own column: grow the window to the tallest scroller so the whole screen is in the shot
    const height = await page.evaluate(() => Math.max(844, ...[...document.querySelectorAll("*")].map((el) => el.scrollHeight - el.clientHeight + 844)));
    await page.setViewportSize({ width, height: Math.min(height, 4000) });
    await page.waitForTimeout(700); // let the arrival spring settle
    await page.screenshot({ path: join(SHOTS, `${name}-${width}.png`) });
  }
  await page.setViewportSize(size);
}

/** Every target at least 44px tall and wide (DESIGN.md §9; WCAG 2.5.8 asks 24). */
async function big(...targets: Locator[]) {
  for (const t of targets) {
    const box = (await t.boundingBox())!;
    expect(Math.min(box.height, box.width), (await t.textContent()) ?? "").toBeGreaterThanOrEqual(44);
  }
}

/** The answer's body: one paragraph per entry since review round 1, read in order and joined with spaces. */
async function body(page: Page) {
  await expect(page.locator("[data-reveal] > p.text-lg").first()).toBeVisible();
  return (await page.locator("[data-reveal] > p.text-lg").allTextContents()).join(" ");
}

async function search(page: Page, text: string) {
  await page.getByRole("searchbox", { name: "Search by hospital name or city" }).fill(text);
}

/** The picker, then a hospital: a usable one lands on its questions. */
async function pick(page: Page, name: string) {
  await page.goto("/scan");
  await search(page, name.split(" ")[0]!);
  await page.getByRole("button", { name: new RegExp(`^${name}`) }).click();
}

type Answers = { household?: string; income?: string; state?: string; insurance?: "Yes" | "No" | "Not sure"; program?: string; balance?: string };

async function answer(page: Page, a: Answers) {
  await page.waitForURL(/\/questions/);
  if (a.household != null) await page.getByLabel("People in the patient’s home").fill(a.household);
  if (a.income != null) await page.getByLabel("The patient’s yearly household income, about").fill(a.income);
  if (a.state != null) await page.getByLabel("The patient’s home state").selectOption({ label: a.state });
  if (a.insurance) await page.getByRole("radio", { name: a.insurance, exact: true }).check();
  if (a.program) await page.getByRole("checkbox", { name: a.program }).check();
  if (a.balance != null) await page.getByLabel("What the bill asks the patient to pay (optional)").fill(a.balance);
  await page.getByRole("button", { name: "Continue" }).click();
}

const ok: Answers = { household: "1", income: "37,560", state: "Washington", insurance: "No", program: "None of these" };

/** Questions, 4a, then the scan, landing on the answer. */
async function scanTo(page: Page, hospital: string, a: Answers) {
  await pick(page, hospital);
  await answer(page, a);
  await page.waitForURL(/\/ready$/);
  await page.getByRole("button", { name: "Run Fast Scan" }).click();
  await page.waitForURL(/\/case\/[^/]+\/scan$/);
}

test("Home leads to the picker with W28", async ({ page }) => {
  await page.goto("/");
  const entry = page.getByRole("link", { name: "Check a hospital bill" });
  await expect(entry).toHaveAttribute("href", "/scan");
  await expect(page.getByRole("link", { name: /Snap a bill/ })).toHaveCount(0);
  await check(page, "01-home-w28");
  await entry.click();
  await expect(page.getByRole("heading", { level: 1, name: "Which Hospital Sent the Bill?" })).toBeVisible();
});

test("the picker searches by name or city, and says when nothing matches", async ({ page }) => {
  await page.goto("/scan");
  await check(page, "02-picker");
  await search(page, "Tacoma");
  await expect(page.getByRole("button", { name: /^Riverbend Community Hospital/ })).toBeVisible();
  await check(page, "03-picker-results");
  await search(page, "zzqx nowhere");
  await expect(page.getByText("No hospital by that name or city.")).toBeVisible();
  await check(page, "04-picker-no-match");
});

test("the picker works with a keyboard alone, with visible focus and 44px targets", async ({ page }) => {
  await page.goto("/scan");
  const box = page.getByRole("searchbox", { name: "Search by hospital name or city" });
  for (let i = 0; i < 15 && !(await box.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press("Tab");
  await expect(box).toBeFocused();
  await page.keyboard.type("Riverbend");
  const row = page.getByRole("button", { name: /^Riverbend Community Hospital/ });
  await expect(row).toBeVisible();
  expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await page.keyboard.press("Tab");
  await expect(row).toBeFocused();
  expect(await row.evaluate((el) => getComputedStyle(el).outlineStyle)).not.toBe("none");
  await page.keyboard.press("Enter");
  await page.waitForURL(/\/questions$/);
  await expect(page.getByRole("heading", { level: 1, name: "A Few Questions" })).toBeVisible();
});

test("refusal at the picker: not cleared ('not one yet'), and back to the search", async ({ page }) => {
  await pick(page, "Juniper Ridge Medical Center");
  const title = page.getByRole("heading", { level: 1, name: "We Can’t Check This Hospital Yet" });
  await expect(title).toBeFocused();
  expect(await body(page)).toContain("Snap answers only from hospital policies we have read and checked. Juniper Ridge Medical Center is not one yet.");
  await expect(page.getByText("Nothing was charged.")).toBeVisible();
  await expect(page).toHaveURL(/\/scan(\?|$)/); // no case was started
  await big(page.getByRole("button", { name: "Pick another hospital" }), page.getByRole("link", { name: "Done for now" }));
  await check(page, "05-picker-refusal-not-cleared");
  await page.getByRole("button", { name: "Pick another hospital" }).click();
  await expect(page.getByRole("searchbox", { name: "Search by hospital name or city" })).toBeFocused();
});

test("refusal at the picker: no income rules (W18)", async ({ page }) => {
  await pick(page, "Stonebrook Valley Hospital");
  await expect(page.getByRole("heading", { level: 1, name: "We Can’t Check This Hospital Yet" })).toBeVisible();
  expect(await body(page)).toContain("Stonebrook Valley Hospital’s policy does not set its help by income, so Snap cannot check it. Ask the hospital’s financial counselling office.");
  await check(page, "06-picker-refusal-w18");
});

test("refusal at the picker: Waive can't be reached (W19, W20), with Try again", async ({ page }) => {
  await pick(page, "Millbrook Bay Hospital");
  await expect(page.getByRole("heading", { level: 1, name: "We Can’t Check This Hospital Right Now" })).toBeVisible();
  expect(await body(page)).toContain("Snap could not read Millbrook Bay Hospital’s policy just now. Try again in a few minutes.");
  await check(page, "07-picker-refusal-w19-w20");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "We Can’t Check This Hospital Right Now" })).toBeVisible();
});

test("the questions, and each error line next to its question (W30 to W35)", async ({ page }) => {
  await pick(page, "Riverbend Community Hospital");
  await page.waitForURL(/\/questions$/);
  await big(
    ...["Yes", "No", "Not sure"].map((n) => page.locator("label").filter({ has: page.getByRole("radio", { name: n, exact: true }) })),
    ...["Medicaid", "None of these"].map((n) => page.locator("label").filter({ has: page.getByRole("checkbox", { name: n }) })),
  );
  await check(page, "08-questions");

  const cases: Array<[string, Answers, string, string | null]> = [
    ["w30-income", { ...ok, income: "lots" }, "Enter the yearly income as a number, like 37,560.", "The patient’s yearly household income, about"],
    ["w31-household", { ...ok, household: "25" }, "Enter how many people live in the home, from 1 to 20.", "People in the patient’s home"],
    ["w32-state", { ...ok, state: undefined }, "Choose the patient’s home state.", "The patient’s home state"],
    ["w33-insurance", { ...ok, insurance: undefined }, "Choose one answer.", null],
    ["w34-balance", { ...ok, balance: "lots" }, "Enter the balance as a number, like 1,250, or leave it empty.", "What the bill asks the patient to pay (optional)"],
  ];
  const questions = page.url();
  for (const [name, a, line, label] of cases) {
    await page.goto(questions); // a fresh form: a rejected one keeps what was typed
    await answer(page, a);
    await expect(page.getByText(line)).toBeVisible();
    expect(page.url()).toBe(questions); // nothing typed goes in the URL
    if (label) {
      const field = page.getByLabel(label);
      await expect(field).toBeFocused();
      await expect(field).toHaveAttribute("aria-invalid", "true");
      await expect(field).toHaveAccessibleDescription(new RegExp(line.replace(/[.()]/g, "\\$&")));
    } else {
      const group = page.getByRole("radiogroup", { name: "Did insurance or Medicare pay part of this bill?" });
      await expect(group).toHaveAttribute("aria-invalid", "true");
      await expect(group).toHaveAccessibleDescription(line);
    }
    await check(page, `09-questions-error-${name}`);
  }

  // W35: an answer no question offers, which only a changed request can send
  await page.goto(questions);
  await page.locator("form#questions-form").evaluate((form) => form.insertAdjacentHTML("beforeend", '<input type="hidden" name="program" value="wic">'));
  await answer(page, ok);
  await expect(page.locator("#answers-error")).toHaveText("Check your answers and try again.");
  await check(page, "09-questions-error-w35-other");
});

for (const js of [true, false]) {
  test(`a rejected Continue keeps every value typed${js ? "" : ", without JavaScript"}`, async ({ browser }) => {
    // the case comes from the picker (which needs JavaScript); the questions are then opened with or without it
    const picker = await browser.newPage();
    await pick(picker, "Riverbend Community Hospital");
    await picker.waitForURL(/\/questions$/);
    const ctx = await browser.newContext({ javaScriptEnabled: js, viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    const questions = picker.url();
    await page.goto(questions);
    await picker.close();
    await answer(page, { household: "2", income: "41,000", state: "Washington", program: "SNAP (food help)", balance: "980" });
    await expect(page.getByText("Choose one answer.")).toBeVisible(); // insurance was left out
    await expect(page.getByLabel("People in the patient’s home")).toHaveValue("2");
    await expect(page.getByLabel("The patient’s yearly household income, about")).toHaveValue("41,000");
    await expect(page.getByLabel("The patient’s home state")).toHaveValue("WA");
    await expect(page.getByRole("checkbox", { name: "SNAP (food help)" })).toBeChecked();
    await expect(page.getByRole("checkbox", { name: "None of these" })).not.toBeChecked();
    await expect(page.getByLabel("What the bill asks the patient to pay (optional)")).toHaveValue("980");
    expect(page.url()).toBe(questions); // nothing typed goes in the URL
    // then the missing answer alone: Yes keeps its choice through a second rejection
    await page.getByRole("radio", { name: "Yes", exact: true }).check();
    await page.getByLabel("The patient’s home state").selectOption("");
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByText("Choose the patient’s home state.")).toBeVisible();
    await expect(page.getByRole("radio", { name: "Yes", exact: true })).toBeChecked();
    await expect(page.getByLabel("The patient’s yearly household income, about")).toHaveValue("41,000");
    await ctx.close();
  });
}

test("4a, then 5a while the scan runs, then 6a with the no-offer bar", async ({ page }) => {
  await pick(page, "Riverbend Community Hospital");
  await answer(page, ok);
  await page.waitForURL(/\/ready$/);
  await expect(page.getByRole("heading", { level: 1, name: "Ready to Check" })).toBeVisible();
  await expect(page.getByText("Free", { exact: true })).toBeVisible();
  await expect(page.getByText("Your first scan is free.")).toHaveCount(0);
  await expect(page.getByText("Snap reads Riverbend Community Hospital’s financial assistance policy and checks it against your answers.")).toBeVisible();
  await check(page, "10-4a-ready");

  // hold the scan's POST so 5a stays on screen
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  await page.route(/\/ready$/, async (route) => {
    if (route.request().method() === "POST") await held;
    await route.continue();
  });
  await page.getByRole("button", { name: "Run Fast Scan" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "We’re On It" })).toBeVisible();
  await expect(page.getByText("Reading Riverbend Community Hospital’s policy")).toBeVisible();
  await expect(page.getByText("Finding the patient’s income level")).toBeVisible();
  await expect(page.getByText("Paid $0.99.")).toHaveCount(0);
  await check(page, "11-5a-running");
  release();

  await page.waitForURL(/\/case\/[^/]+\/scan$/);
  await expect(page.getByRole("heading", { level: 1, name: "A Reduction Looks Likely" })).toBeVisible();
  await expect(page.getByText("The patient’s household income, about 235% of the federal poverty guideline, falls in Riverbend Community Hospital’s 75% tier.")).toBeVisible();
  await expect(page.getByText(/“Households with income between 201% and 300%/)).toBeVisible();
  await expect(page.getByText("This is not a guarantee. The hospital decides.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Done for now" })).toBeVisible();
  await expect(page.getByText("See Case review")).toHaveCount(0);
  await check(page, "12-6a-likely");
});

test("6b shows every reason it is given, in order", async ({ page }) => {
  await scanTo(page, "Larkfield Memorial Hospital", { ...ok, state: "Ohio", insurance: "Yes" });
  await expect(page.getByRole("heading", { level: 1, name: "A Reduction Is Possible" })).toBeVisible();
  // one paragraph per reason, in the order the answer gives them
  expect(await page.locator("[data-reveal] > p.text-lg").allTextContents()).toEqual(
    [
      "The patient’s household income, about 235% of the federal poverty guideline, falls in Larkfield Memorial Hospital’s 60% tier.",
      "You said insurance paid part of this bill.",
      "The policy takes this discount off full charges, so it may not lower the part left to the patient.",
      "The policy adds a condition for this tier: “Applies to medically necessary care.”",
      "The policy says it does not cover patients with insurance, and you said insurance paid part of this bill.",
      "The policy also looks at savings and other assets.",
      "Snap does not ask about those.",
    ],
  );
  await expect(page.getByText("See Case review")).toHaveCount(0);
  await check(page, "13-6b-possible-reasons");
});

test("6b above every level: other help the policy prints (W10 to W13)", async ({ page }) => {
  await scanTo(page, "Larkfield Memorial Hospital", { ...ok, income: "72,000", state: "Ohio", insurance: "No" });
  await expect(page.getByRole("heading", { level: 1, name: "A Reduction Is Possible" })).toBeVisible();
  expect(await body(page)).toMatch(/above Larkfield Memorial Hospital’s 400% level\. But the policy offers some help up to 500%\. For incomes from 400% to 600%/);
  await check(page, "14-6b-possible-above-levels");
});

test("6c: above every level (W14), and by residency (W15)", async ({ page }) => {
  await scanTo(page, "Riverbend Community Hospital", { ...ok, income: "72,000" });
  await expect(page.getByRole("heading", { level: 1, name: "No Reduction Found" })).toBeVisible();
  expect(await body(page)).toContain("At $72,000 for one person, the patient’s income is about 451% of the federal poverty guideline. Riverbend Community Hospital’s policy lists help up to 400%.");
  await expect(page.getByRole("link", { name: "Done for now" })).toBeVisible();
  await check(page, "15-6c-none");

  await scanTo(page, "Riverbend Community Hospital", { ...ok, state: "Oregon" });
  expect(await body(page)).toContain("Riverbend Community Hospital’s policy covers residents of Washington only. You said the patient lives in Oregon.");
  await check(page, "16-6c-none-residency");
});

test("6e: the policy says nothing about incomes in between (W16)", async ({ page }) => {
  await scanTo(page, "Cedar Hollow Hospital", { ...ok, income: "28,000" });
  await expect(page.getByRole("heading", { level: 1, name: "The Policy Doesn’t Say What Happens at Your Income" })).toBeVisible();
  expect(await body(page)).toMatch(/Cedar Hollow Hospital’s policy lists help up to 150% and above 200%\. It says nothing about incomes in between\./);
  await expect(page.getByText("The policy doesn’t say. Ask the hospital’s financial counselling office.")).toBeVisible();
  await check(page, "17-6e-silent");
});

test("6f after the questions: Waive can't be reached at the scan, with Try again back to 4a", async ({ page }) => {
  await scanTo(page, "Harbor Point Hospital", ok);
  await expect(page.getByRole("heading", { level: 1, name: "We Can’t Check This Hospital Right Now" })).toBeVisible();
  expect(await body(page)).toContain("Snap could not read Harbor Point Hospital’s policy just now. Try again in a few minutes.");
  await expect(page.getByRole("link", { name: "Pick another hospital" })).toHaveAttribute("href", "/scan");
  await check(page, "17b-6f-unreachable-after-questions");
  await page.getByRole("link", { name: "Try again" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Ready to Check" })).toBeVisible();
});

for (const [program, title, label, name] of [
  ["A Medicare Savings Program (QMB)", "You May Not Owe This at All", "Federal law", "18-6g-qmb"],
  ["Medicaid", "Medicaid May Cover This Bill", "Federal rule", "19-6g-medicaid"],
] as const) {
  test(`6g, ${program}: answered at Continue, with no run step`, async ({ page }) => {
    await pick(page, "Riverbend Community Hospital");
    await answer(page, { ...ok, program });
    await page.waitForURL(/\/case\/[^/]+\/scan$/);
    await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
    await expect(page.getByText(label, { exact: true })).toBeVisible();
    await expect(page.getByText("This is not a guarantee. The hospital decides.")).toBeVisible();
    await expect(page.getByRole("link", { name: "Done for now" })).toBeVisible();
    await check(page, name);
  });
}

// 3104 runs the product's setting, PRACTICE_CASES off: the bill flow is closed (the W36 spec runs on 3106, where it is on)
test("PRACTICE_CASES off: a real bill case, the old flow's pages and the sample entries go Home", async ({ page, request }) => {
  for (const path of [`/case/${REAL_BILL_CASE}/income`, `/case/${REAL_BILL_CASE}`, "/case/demo/result", "/snap", "/sample", "/practice-bill"]) {
    await page.goto(path);
    await expect(page, path).toHaveURL(/127\.0\.0\.1:3104\/$/);
  }
  expect((await request.post("/api/v1/sample")).status()).toBe(404);
  expect((await request.get(`/api/v1/cases/${REAL_BILL_CASE}/case`)).status()).toBe(404);
  expect((await request.get(`/api/v1/cases/${REAL_BILL_CASE}/income`)).status()).toBe(404);
});

test("PRACTICE_CASES off: Home and the app's home reply hold none of the practice words", async ({ page, request }) => {
  await page.goto("/");
  await expect(page.getByRole("link", { name: "Check a hospital bill" })).toBeVisible();
  const words = /demo|practice|preview|sample|synthetic|simulat/i;
  expect(await page.locator("body").innerText()).not.toMatch(words);
  expect(await page.title()).not.toMatch(words);
  expect(await page.locator('meta[name="description"]').getAttribute("content")).not.toMatch(words);
  expect(JSON.stringify(await (await request.get("/api/v1/home")).json())).not.toMatch(words);
  expect(await (await request.get("/manifest.webmanifest")).text()).not.toMatch(words);
  expect(await (await request.get("/robots.txt")).text()).not.toMatch(words);
});

test("Reduce Motion: the picker and the answer are there at once and nothing moves", async ({ browser }) => {
  const ctx = await browser.newContext({ reducedMotion: "reduce", viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  const still = async () => expect(await page.evaluate(() => document.getAnimations().filter((a) => a.playState === "running").length)).toBe(0);
  await page.goto("/scan");
  await still();
  await pick(page, "Riverbend Community Hospital");
  await answer(page, ok);
  await page.waitForURL(/\/ready$/);
  await page.getByRole("button", { name: "Run Fast Scan" }).click();
  await page.waitForURL(/\/case\/[^/]+\/scan$/);
  const title = page.getByRole("heading", { level: 1, name: "A Reduction Looks Likely" });
  await expect(title).toBeVisible();
  await still();
  expect(await title.evaluate((h) => getComputedStyle(h.closest("[data-reveal]") ?? h).opacity)).toBe("1");
  await ctx.close();
});
