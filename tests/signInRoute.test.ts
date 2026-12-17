import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/sign-in/route";

/** /sign-in: 303 to Google through Kindred ID with a return address on Snap; a signed-in reader goes straight back. */

const session = vi.hoisted(() => ({ viewer: null as { id: string; role: "helper" } | null }));
vi.mock("@/lib/server/supabaseAuth", () => ({ getViewer: async () => session.viewer }));

async function target(query: string): Promise<string> {
  const res = await GET(new NextRequest("https://snap.kindred-ai.dev/sign-in" + query));
  expect(res.status).toBe(303);
  return res.headers.get("location") ?? "";
}

const LOGIN_HOME = "https://id.kindred-ai.dev/login?provider=google&return_to=https%3A%2F%2Fsnap.kindred-ai.dev%2F";

beforeEach(() => {
  session.viewer = null;
});

describe("sign-in route", () => {
  it("signed out: the Issuer's login, returning to the page on Snap", async () => {
    expect(await target("?next=%2Fsnap")).toBe("https://id.kindred-ai.dev/login?provider=google&return_to=https%3A%2F%2Fsnap.kindred-ai.dev%2Fsnap");
  });

  it("signed out with no or a foreign next: returns to Snap's start page", async () => {
    for (const q of ["", "?next=https%3A%2F%2Fevil.example%2F", "?next=%2F%2Fevil.example", "?next=%2F%5Cevil.example"]) {
      expect(await target(q)).toBe(LOGIN_HOME);
    }
  });

  it("signed in: back to the page, never off Snap", async () => {
    session.viewer = { id: "kindred:s", role: "helper" };
    expect(await target("?next=%2Fsnap")).toBe("https://snap.kindred-ai.dev/snap");
    expect(await target("?next=%2F%2Fevil.example")).toBe("https://snap.kindred-ai.dev/");
    expect(await target("?next=%2F.%2F%2Fevil.example")).toBe("https://snap.kindred-ai.dev/");
    expect(await target("?next=%2F..%2F%2Fevil.example")).toBe("https://snap.kindred-ai.dev/");
  });
});
