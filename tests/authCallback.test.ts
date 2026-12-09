import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/auth/callback/route";

/** The email-link callback: a good code goes to the start of a case, everything else back to sign-in as expired. */

// a Supabase session stood in for; null is "Supabase is not configured". Never a real client, never the network.
const supabase = vi.hoisted(() => ({ session: null as { auth: { exchangeCodeForSession: (code: string) => Promise<{ error: object | null }> } } | null }));
vi.mock("@/lib/server/supabaseAuth", () => ({ supabaseSession: async () => supabase.session }));

const exchange = vi.fn<(code: string) => Promise<{ error: object | null }>>();

const call = (query: string) => GET(new NextRequest("http://localhost/auth/callback" + query));
const location = (res: Response) => res.headers.get("Location") ?? "";

beforeEach(() => {
  exchange.mockReset();
  exchange.mockResolvedValue({ error: null });
  supabase.session = { auth: { exchangeCodeForSession: exchange } };
});

describe("GET /auth/callback", () => {
  it("without a code goes to sign-in as expired and exchanges nothing", async () => {
    expect(location(await call(""))).toMatch(/\/sign-in\?error=expired$/);
    expect(exchange).not.toHaveBeenCalled();
  });

  it("without a Supabase session goes to sign-in as expired", async () => {
    supabase.session = null;
    expect(location(await call("?code=abc123"))).toMatch(/\/sign-in\?error=expired$/);
  });

  it("goes to sign-in as expired when the exchange fails", async () => {
    exchange.mockResolvedValue({ error: {} });
    expect(location(await call("?code=abc123"))).toMatch(/\/sign-in\?error=expired$/);
  });

  it("goes to /snap when the exchange succeeds, having exchanged the code it was given", async () => {
    const res = await call("?code=abc123");
    expect(new URL(location(res)).pathname + new URL(location(res)).search).toBe("/snap");
    expect(exchange).toHaveBeenCalledTimes(1);
    expect(exchange).toHaveBeenCalledWith("abc123");
  });
});
