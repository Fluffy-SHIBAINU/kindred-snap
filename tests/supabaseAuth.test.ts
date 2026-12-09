import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { supabaseSession } from "@/lib/server/supabaseAuth";

/** The signed-in user through the session client, null when signed out or unreachable. */
const currentUser = async () => (await (await supabaseSession())!.auth.getUser()).data.user?.id ?? null;

/**
 * The session client's time limit: a stand-in fetch and a stand-in cookie jar holding a synthetic, unexpired session,
 * so getUser makes exactly one request and nothing touches the network.
 */

const URL_STANDIN = "https://standin.supabase.co";
const USER = { id: "user-standin", aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
// expires in 2100, so the client never tries to refresh it
const SESSION = { access_token: "standin-access", refresh_token: "standin-refresh", token_type: "bearer", expires_in: 3600, expires_at: 4102444800, user: USER };

vi.mock("next/headers", () => ({
  cookies: async () => ({
    getAll: () => [{ name: "sb-standin-auth-token", value: "base64-" + Buffer.from(JSON.stringify(SESSION)).toString("base64url") }],
    set: () => {},
  }),
}));

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", URL_STANDIN);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_standin");
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("session client time limit", () => {
  it("a stalled auth call gives up and reads as signed out", async () => {
    // never answers; rejects only when its signal aborts
    const fetchStub = vi.fn(
      (_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new DOMException("The operation was aborted.", "AbortError")));
        }),
    );
    vi.stubGlobal("fetch", fetchStub);

    let settled = false;
    const viewer = currentUser().finally(() => (settled = true));
    await vi.advanceTimersByTimeAsync(20_000);

    expect(settled).toBe(true);
    expect(await viewer).toBeNull();
    expect(fetchStub).toHaveBeenCalledTimes(1);
  });

  it("a prompt answer leaves no timer behind", async () => {
    const fetchStub = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input instanceof Request ? input.url : input);
      return url.includes("/auth/v1/user") ? json(USER) : new Response(null, { status: 404 });
    });
    vi.stubGlobal("fetch", fetchStub);

    expect(await currentUser()).toBe("user-standin");
    expect(fetchStub).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});
