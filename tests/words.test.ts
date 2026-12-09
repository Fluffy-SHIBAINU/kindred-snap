import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, describe, expect, it, vi } from "vitest";
import AccountPage from "@/app/(caregiver)/account/page";
import { DemoNotice, PREVIEW_SENTENCE } from "@/components/snap/DemoNotice";
import { FlowSteps } from "@/components/snap/FlowSteps";

const auth = vi.hoisted(() => ({ session: null as object | null, viewer: null as { id: string; role: "helper" } | null }));

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined, getAll: () => [], set: () => {} }),
}));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => {} }));
vi.mock("@/lib/server/supabaseAuth", () => ({
  supabaseSession: async () => auth.session,
  getViewer: async () => auth.viewer,
}));

const bypass = "STAFF_BYPASS";
const savedBypass = process.env[bypass];
delete process.env[bypass];
afterAll(() => {
  if (savedBypass === undefined) delete process.env[bypass];
  else process.env[bypass] = savedBypass;
});

describe("FlowSteps", () => {
  it("marks the steps before the current one as finished and does not advance by itself", () => {
    for (const step of [1, 2, 3] as const) {
      const html = renderToStaticMarkup(createElement(FlowSteps, { step }));
      expect(renderToStaticMarkup(createElement(FlowSteps, { step }))).toBe(html);
      expect(html).toContain(`aria-label="Step ${step} of 3"`);
      const items = [...html.matchAll(/<li([^>]*)>(\d\d)<\/li>/g)];
      expect(items.map((m) => m[2])).toEqual(["01", "02", "03"]);
      items.forEach((m, i) => {
        const n = i + 1;
        const attrs = m[1] ?? "";
        if (n < step) {
          expect(attrs).toContain("bg-green");
          expect(attrs).not.toContain("border");
          expect(attrs).not.toContain("aria-current");
        } else if (n === step) {
          expect(attrs).toContain("bg-accent");
          expect(attrs).toContain('aria-current="step"');
        } else {
          expect(attrs).toContain("border");
          expect(attrs).not.toContain("bg-green");
          expect(attrs).not.toContain("aria-current");
        }
      });
    }
  });
});

describe("preview sentence", () => {
  it("is the same constant on Home, Snap, the result screen, the done screen and the resolved screen", () => {
    expect(PREVIEW_SENTENCE).toBe("This is a preview. Real bills are not read and nothing is sent to a hospital yet.");
    expect(renderToStaticMarkup(createElement(DemoNotice))).toContain(PREVIEW_SENTENCE);
    for (const file of [
      "src/app/page.tsx",
      "src/app/(caregiver)/snap/page.tsx",
      "src/app/(caregiver)/case/[id]/result/page.tsx",
      "src/app/(caregiver)/case/[id]/done/page.tsx",
      "src/app/(caregiver)/case/[id]/resolved/page.tsx",
    ]) {
      expect(readFileSync(file, "utf8")).toContain("PREVIEW_SENTENCE");
    }
  });
});

describe("Account", () => {
  it("hides Sign In when sign-in is not configured", async () => {
    auth.session = null;
    auth.viewer = null;
    const html = renderToStaticMarkup(await AccountPage());
    expect(html).toContain("Find Your Case");
    expect(html).toContain("No case on this phone yet.");
    expect(html).not.toContain("Sign In");
  });
});
