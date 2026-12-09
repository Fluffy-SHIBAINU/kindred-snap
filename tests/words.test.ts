import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import AccountPage from "@/app/(caregiver)/account/page";
import { DemoNotice, PREVIEW_SENTENCE } from "@/components/snap/DemoNotice";
import { FlowSteps } from "@/components/snap/FlowSteps";
import { accountOwnerIds } from "@/lib/server/access";
import { getServerStore } from "@/lib/server/store";
import type { Case } from "@/lib/types";

const auth = vi.hoisted(() => ({ session: null as object | null, viewer: null as { id: string; role: "helper" } | null }));
const jar = vi.hoisted(() => ({ visitor: undefined as string | undefined }));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (name === "snap_visitor" && jar.visitor ? { name, value: jar.visitor } : undefined),
    getAll: () => [],
    set: () => {},
  }),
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

const VISITOR = "11111111-2222-4333-8444-555555555555";

function ownedCase(id: string, ownerId: string, updatedAt: string, deletedAt?: string): Case {
  return {
    id, code: id, state: "created", patientName: "Ada Hale", hospitalName: "Riverbend", ownerId,
    consent: null, income: null, steps: [], createdAt: updatedAt, updatedAt, ...(deletedAt ? { deletedAt } : {}),
  };
}

async function renderAccount() {
  const store = await getServerStore();
  const listCases = vi.spyOn(store, "listCases");
  const html = renderToStaticMarkup(await AccountPage());
  expect(listCases).not.toHaveBeenCalled();
  listCases.mockRestore();
  return html;
}

describe("Account", () => {
  beforeEach(() => {
    auth.session = null;
    auth.viewer = null;
    jar.visitor = undefined;
  });

  it("hides Sign In when sign-in is not configured", async () => {
    const html = await renderAccount();
    expect(html).toContain("Find Your Case");
    expect(html).toContain("No case on this phone yet.");
    expect(html).not.toContain("Sign In");
  });

  it("shows the tile for a case owned by the signed-in user", async () => {
    auth.viewer = { id: "acct-user", role: "helper" };
    await (await getServerStore()).cases.put(ownedCase("acct-user-case", "acct-user", "2026-12-01T00:00:00.000Z"));
    const html = await renderAccount();
    expect(html).toContain("acct-user-case");
    expect(html).not.toContain("No case on this phone yet.");
  });

  it("shows the tile for a case this browser started as a guest", async () => {
    auth.viewer = { id: "acct-user-2", role: "helper" };
    jar.visitor = VISITOR;
    const visitor = (await accountOwnerIds()).find((id) => id !== "acct-user-2");
    expect(visitor).toBeTruthy();
    await (await getServerStore()).cases.put(ownedCase("acct-visitor-case", visitor!, "2026-12-02T00:00:00.000Z"));
    const html = await renderAccount();
    expect(html).toContain("acct-visitor-case");
    expect(html).not.toContain("No case on this phone yet.");
  });

  it("shows the empty card when a signed-in person has no case", async () => {
    auth.viewer = { id: "acct-empty", role: "helper" };
    const html = await renderAccount();
    expect(html).toContain("No case on this phone yet.");
  });

  it("shows the empty card when signed out with no case", async () => {
    const html = await renderAccount();
    expect(html).toContain("No case on this phone yet.");
  });

  it("hides a deleted case", async () => {
    auth.viewer = { id: "acct-deleted", role: "helper" };
    await (await getServerStore()).cases.put(ownedCase("acct-deleted-case", "acct-deleted", "2026-12-03T00:00:00.000Z", "2026-12-04T00:00:00.000Z"));
    const html = await renderAccount();
    expect(html).not.toContain("acct-deleted-case");
    expect(html).toContain("No case on this phone yet.");
  });

  it("hides another visitor's case", async () => {
    auth.viewer = { id: "acct-mine", role: "helper" };
    jar.visitor = "22222222-3333-4444-8555-666666666666";
    await (await getServerStore()).cases.put(ownedCase("acct-other-case", "visitor:someone-else", "2026-12-05T00:00:00.000Z"));
    const html = await renderAccount();
    expect(html).not.toContain("acct-other-case");
    expect(html).toContain("No case on this phone yet.");
  });
});
