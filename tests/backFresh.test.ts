import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * On a production build Next keeps each page it showed for browser Back and shows it again without asking the server, so a
 * case screen the case has left (the income form after Start the case, the result after Send) came back as it was. A case
 * action clears those pages with refreshBack() (refresh() from next/cache) before it sends the person on; this holds every
 * one to that. Only a redirect back to the same form with an error (`?error=`) is left out: nothing about the case changed.
 */
const DIR = "src/app/(caregiver)/case/[id]";
const files = readdirSync(DIR, { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => join(DIR, d.name, "actions.ts"))
  .filter((f) => {
    try {
      return readFileSync(f).length > 0;
    } catch {
      return false;
    }
  });

/** Each `redirect(...)` call with its argument and the code just before it. */
function redirects(src: string): { arg: string; before: string }[] {
  const out: { arg: string; before: string }[] = [];
  for (let i = src.indexOf("redirect("); i >= 0; i = src.indexOf("redirect(", i + 1)) {
    if (/[\w.]/.test(src[i - 1] ?? "")) continue; // not a call of redirect itself
    let depth = 0, j = i + "redirect".length;
    for (; j < src.length; j++) {
      if (src[j] === "(") depth++;
      else if (src[j] === ")" && --depth === 0) break;
    }
    out.push({ arg: src.slice(i + 9, j), before: src.slice(0, i).replace(/\s*\/\/[^\n]*$/gm, "").trimEnd() });
  }
  return out;
}

describe("case actions clear the pages kept for Back before they send the person on", () => {
  it("finds the case action files", () => {
    expect(files.map((f) => f.split("/").at(-2)).sort()).toEqual(["income", "resolved", "result", "working"]);
  });

  for (const f of files) {
    it(f, () => {
      const src = readFileSync(f, "utf8");
      const calls = redirects(src).filter((r) => !r.arg.includes("error="));
      expect(calls.length).toBeGreaterThan(0);
      for (const r of calls) expect(r.before.endsWith("refreshBack();"), `redirect(${r.arg}) without refreshBack() just before it`).toBe(true);
    });
  }
});

describe("refreshBack", () => {
  it("does nothing outside a Server Action (the app's API route calls the same actions), instead of throwing", async () => {
    const { refreshBack } = await import("@/lib/server/cases");
    expect(() => refreshBack()).not.toThrow();
  });
});
