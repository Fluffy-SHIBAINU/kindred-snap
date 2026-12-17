import { afterEach, expect, it, vi } from "vitest";
import robots from "@/app/robots";

afterEach(() => vi.unstubAllEnvs());

const rulesOf = () => {
  const rules = robots().rules;
  return Array.isArray(rules) ? rules : [rules];
};

it("robots keeps crawlers off the sample entry, case pages and staff", () => {
  expect(rulesOf()).toContainEqual({ userAgent: "*", allow: "/", disallow: ["/sample", "/case/", "/staff"] });
});

it("with PRACTICE_CASES off, robots does not name the sample entry", () => {
  vi.stubEnv("PRACTICE_CASES", "");
  expect(rulesOf()).toContainEqual({ userAgent: "*", allow: "/", disallow: ["/case/", "/staff"] });
});
