import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { billIsBeingRead, flowStep, lineMarks, paperworkReady, policyMatches, waitingStep } from "@/lib/motion";

function filesUnder(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === ".next") continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) filesUnder(path, out);
    else if (name.endsWith(".ts") || name.endsWith(".tsx")) out.push(path);
  }
  return out;
}

describe("flowStep", () => {
  it("follows the screen and does not advance by itself", () => {
    expect(flowStep("upload")).toBe(1);
    expect(flowStep("upload")).toBe(1);
    expect([flowStep("result"), flowStep("result"), flowStep("result")]).toEqual([3, 3, 3]);
  });

  it("lights step 02 on the income screen and nowhere else by itself", () => {
    expect(flowStep("income")).toBe(2);
    expect(flowStep("income")).toBe(2);
    expect(waitingStep(false)).toBe(1);
    expect(waitingStep(false)).toBe(1);
    expect(waitingStep(true)).toBe(3);
  });

  it("is never asked for a flags screen", () => {
    const calls = filesUnder("src")
      .flatMap((path) => readFileSync(path, "utf8").match(/flowStep\(\s*["'][^"']+["']\s*\)/g) ?? []);
    expect(calls.every((call) => call.includes("upload") || call.includes("result") || call.includes("income"))).toBe(true);
    expect(calls.some((call) => call.includes("flags"))).toBe(false);
    expect(calls.some((call) => call.includes("income"))).toBe(true);
  });
});

describe("billIsBeingRead", () => {
  it("is true only while a bill photo is in the read", () => {
    expect(billIsBeingRead({ kind: "bill-form", pending: true })).toBe(true);
    expect(billIsBeingRead({ kind: "bill-form", pending: false })).toBe(false);
    expect(billIsBeingRead({ kind: "case", state: "reading" })).toBe(true);
    expect(billIsBeingRead({ kind: "case", state: "comparing" })).toBe(false);
    expect(billIsBeingRead({ kind: "case", state: "drafting" })).toBe(false);
    expect(billIsBeingRead({ kind: "case", state: "ready_to_send" })).toBe(false);
    expect(billIsBeingRead({ kind: "private", preparing: true, screen: "drop", resultReady: false })).toBe(true);
    expect(billIsBeingRead({ kind: "private", preparing: false, screen: "working", resultReady: false })).toBe(true);
    expect(billIsBeingRead({ kind: "private", preparing: false, screen: "working", resultReady: true })).toBe(false);
    expect(billIsBeingRead({ kind: "private", preparing: false, screen: "result", resultReady: true })).toBe(false);
  });
});

describe("paperwork and line marks", () => {
  it("draws the mark only when the paperwork is ready", () => {
    expect(paperworkReady("case", "ready_to_send", 2)).toBe(true);
    expect(paperworkReady("case", "ready_to_send", 0)).toBe(false);
    expect(paperworkReady("case", "drafting", 1)).toBe(false);
    expect(paperworkReady("private", null, 1)).toBe(true);
    expect(paperworkReady("private", null, 0)).toBe(false);
  });

  it("pulses a flagged line and connects it only when a policy tier matches", () => {
    expect(policyMatches({ basis: "atlas", status: "discount" })).toBe(true);
    expect(policyMatches({ basis: "synthetic_policy", status: "free" })).toBe(true);
    expect(policyMatches({ basis: "none", status: "discount" })).toBe(false);
    expect(policyMatches({ basis: "atlas", status: "none" })).toBe(false);
    expect(policyMatches(null)).toBe(false);
    expect(lineMarks(true, true)).toEqual({ pulse: true, connect: true });
    expect(lineMarks(true, false)).toEqual({ pulse: true, connect: false });
    expect(lineMarks(false, true)).toEqual({ pulse: false, connect: false });
  });
});

describe("motion source", () => {
  it("has no clock and keeps the shared values", () => {
    const logic = readFileSync("src/lib/motion.ts", "utf8");
    expect(logic).not.toMatch(/setTimeout|setInterval|Date|performance/);
    const tokens = readFileSync("src/app/tokens.css", "utf8");
    expect(tokens).toContain("--spring: cubic-bezier(.34,1.56,.64,1)");
    expect(tokens).toContain("--out: cubic-bezier(.16,1,.3,1)");
    expect(tokens).toContain("--dur-press: 200ms");
    expect(tokens).toContain("--dur-state: 600ms");
    expect(tokens).toContain("--dur-reveal: 900ms");
  });

  it("removes animation and transform transitions when motion is reduced", () => {
    for (const path of ["src/app/motion.css", "src/app/base.css", "src/app/globals.css"]) {
      const css = readFileSync(path, "utf8");
      const reduce = css.slice(css.indexOf("prefers-reduced-motion: reduce"));
      expect(reduce.length).toBeGreaterThan(0);
      expect(reduce).toContain("animation: none");
      expect(reduce).toContain("transition-property: none");
    }
    const motion = readFileSync("src/app/motion.css", "utf8");
    const beforeReduce = motion.slice(0, motion.indexOf("prefers-reduced-motion: reduce"));
    expect(beforeReduce).toContain("prefers-reduced-motion: no-preference");
    expect(beforeReduce).toContain("@keyframes");
  });
});
