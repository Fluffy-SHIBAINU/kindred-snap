import { readFileSync } from "node:fs";
import { spring } from "motion";
import { describe, expect, it } from "vitest";
import { SPRINGS, type SpringName } from "@/lib/springs";

const names = Object.keys(SPRINGS) as SpringName[];
/** "<n>ms linear(…)", the form Motion gives a spring as CSS. */
const css = (name: SpringName) => String(spring({ keyframes: [0, 1], ...SPRINGS[name] })).match(/^(\d+ms) (linear\(.*\))$/)!;

describe("springs", () => {
  it("bounce slightly at most, and look quick", () => {
    for (const name of names) {
      const { visualDuration, bounce } = SPRINGS[name];
      expect(bounce).toBeGreaterThanOrEqual(0);
      expect(bounce).toBeLessThanOrEqual(0.15);
      expect(visualDuration).toBeLessThanOrEqual(name === "reveal" ? 0.6 : 0.4);
    }
  });

  it("pass their end by under 1%: a settle, never a wobble", () => {
    for (const name of names) {
      const points = css(name)[2].slice("linear(".length, -1).split(",").map(Number);
      expect(Math.max(...points)).toBeLessThan(1.01);
      // after it first passes the end, the curve never falls back under 0.99: no second swing
      const past = points.findIndex((p) => p > 1);
      if (past !== -1) expect(points.slice(past).every((p) => p >= 0.99)).toBe(true);
    }
  });

  it("are the values tokens.css carries", () => {
    const tokens = readFileSync("src/app/tokens.css", "utf8");
    const lines = names.flatMap((name) => {
      const [, time, curve] = css(name);
      return [`  --spring-${name}-time: ${time};`, `  --spring-${name}-curve: ${curve};`];
    });
    // on a mismatch, these are the lines to paste into tokens.css
    expect(lines.filter((line) => !tokens.includes(line)), lines.join("\n")).toEqual([]);
  });

  it("are read by motion.css, and Springs.tsx stands still under Reduce Motion", () => {
    const motion = readFileSync("src/app/motion.css", "utf8");
    for (const name of names) expect(motion).toContain(`var(--spring-${name}-time)`);
    const reduce = motion.slice(motion.indexOf("prefers-reduced-motion: reduce"));
    expect(reduce).toMatch(/::view-transition-group\(\*\)[\s\S]*animation: none !important/);
    const script = readFileSync("src/components/snap/Springs.tsx", "utf8");
    expect(script).toContain('"(prefers-reduced-motion: reduce)"');
    // three animate() calls, each behind still(), which is true under Reduce Motion
    expect(script.match(/animate!\(/g)?.length).toBe(3);
    expect(script.match(/still\(\)/g)?.length).toBe(3);
  });
});
