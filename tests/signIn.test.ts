import { beforeEach, describe, expect, it, vi } from "vitest";
import { sendCode, verifyCode } from "@/app/sign-in/actions";

/**
 * The two sign-in steps, called as Next calls them: the request's cookies and the Supabase session are stood in for,
 * so no code is ever emailed and nothing touches the network.
 */

const jar = vi.hoisted(() => ({
  values: new Map<string, string>(),
  sets: [] as { name: string; value: string; options: unknown }[],
  deletes: [] as unknown[],
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.values.has(name) ? { name, value: jar.values.get(name) } : undefined),
    getAll: () => [...jar.values].map(([name, value]) => ({ name, value })),
    set: (name: string, value: string, options?: unknown) => {
      jar.values.set(name, value);
      jar.sets.push({ name, value, options });
    },
    delete: (arg: string | { name: string; path?: string }) => {
      jar.values.delete(typeof arg === "string" ? arg : arg.name);
      jar.deletes.push(arg);
    },
  }),
}));

type AuthResult = Promise<{ error: object | null }>;
const signInWithOtp = vi.fn<(input: unknown) => AuthResult>();
const verifyOtp = vi.fn<(input: unknown) => AuthResult>();
// a Supabase session stood in for; null is "Supabase is not configured"
const supabase = vi.hoisted(() => ({ session: null as { auth: Record<string, unknown> } | null }));
vi.mock("@/lib/server/supabaseAuth", () => ({ supabaseSession: async () => supabase.session }));

const EMAIL_COOKIE = "snap_signin_email";

/** What an action did: returned, the not-available page, or a redirect to a path. */
async function outcome(run: () => unknown): Promise<string> {
  try {
    await run();
    return "rendered";
  } catch (e) {
    const digest = String((e as { digest?: unknown }).digest ?? "");
    if (digest.endsWith(";404")) return "not-found";
    if (digest.startsWith("NEXT_REDIRECT;")) return "redirect:" + digest.split(";")[2];
    throw e;
  }
}

const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};

beforeEach(() => {
  jar.values.clear();
  jar.sets.length = 0;
  jar.deletes.length = 0;
  signInWithOtp.mockReset();
  signInWithOtp.mockResolvedValue({ error: null });
  verifyOtp.mockReset();
  verifyOtp.mockResolvedValue({ error: null });
  supabase.session = { auth: { signInWithOtp, verifyOtp } };
});

describe("sendCode", () => {
  it("sends a bad email back with error=email and asks Supabase for nothing", async () => {
    expect(await outcome(() => sendCode(form({ email: "not-an-email" })))).toBe("redirect:/sign-in?error=email");
    expect(signInWithOtp).not.toHaveBeenCalled();
    expect(jar.sets).toEqual([]);
  });

  it("says unavailable when there is no Supabase session", async () => {
    supabase.session = null;
    expect(await outcome(() => sendCode(form({ email: "helper@example.com" })))).toBe("redirect:/sign-in?error=unavailable");
    expect(jar.sets).toEqual([]);
  });

  it("says send when the one-time code could not be sent, and keeps no email", async () => {
    signInWithOtp.mockResolvedValue({ error: {} });
    expect(await outcome(() => sendCode(form({ email: "helper@example.com" })))).toBe("redirect:/sign-in?error=send");
    expect(jar.sets).toEqual([]);
  });

  it("trims and lowercases the email, keeps it in a short httpOnly cookie and goes to sent=1", async () => {
    expect(await outcome(() => sendCode(form({ email: "  Helper@Example.COM " })))).toBe("redirect:/sign-in?sent=1");
    expect(signInWithOtp).toHaveBeenCalledTimes(1);
    expect(signInWithOtp.mock.calls[0][0]).toMatchObject({ email: "helper@example.com" });
    expect(jar.sets).toHaveLength(1);
    expect(jar.sets[0].name).toBe(EMAIL_COOKIE);
    expect(jar.sets[0].value).toBe("helper@example.com");
    expect(jar.sets[0].options).toMatchObject({ httpOnly: true, sameSite: "lax", maxAge: 600, path: "/sign-in" });
  });
});

describe("verifyCode", () => {
  it("says expired when the email cookie is gone", async () => {
    expect(await outcome(() => verifyCode(form({ code: "123456" })))).toBe("redirect:/sign-in?error=expired");
    expect(verifyOtp).not.toHaveBeenCalled();
  });

  it.each([
    ["letters", "12ab"],
    ["5 digits", "12345"],
    ["11 digits", "12345678901"],
  ])("sends a code that is not 6 to 10 digits (%s) back with error=code", async (_what, code) => {
    jar.values.set(EMAIL_COOKIE, "helper@example.com");
    expect(await outcome(() => verifyCode(form({ code })))).toBe("redirect:/sign-in?sent=1&error=code");
    expect(verifyOtp).not.toHaveBeenCalled();
  });

  it.each([
    ["6 digits", "123456"],
    ["10 digits", "1234567890"],
  ])("checks a code at the edge of the range (%s)", async (_what, code) => {
    jar.values.set(EMAIL_COOKIE, "helper@example.com");
    expect(await outcome(() => verifyCode(form({ code })))).toBe("redirect:/snap");
    expect(verifyOtp).toHaveBeenCalledWith({ email: "helper@example.com", token: code, type: "email" });
  });

  it("says unavailable when there is no Supabase session, and keeps the email cookie", async () => {
    jar.values.set(EMAIL_COOKIE, "helper@example.com");
    supabase.session = null;
    expect(await outcome(() => verifyCode(form({ code: "123456" })))).toBe("redirect:/sign-in?error=unavailable");
    expect(verifyOtp).not.toHaveBeenCalled();
    expect(jar.deletes).toEqual([]);
  });

  it("sends a code Supabase rejects back with error=code and keeps the email cookie", async () => {
    jar.values.set(EMAIL_COOKIE, "helper@example.com");
    verifyOtp.mockResolvedValue({ error: {} });
    expect(await outcome(() => verifyCode(form({ code: "123456" })))).toBe("redirect:/sign-in?sent=1&error=code");
    expect(jar.deletes).toEqual([]);
  });

  it("checks the code with its spaces stripped, deletes the email cookie and goes to /snap", async () => {
    jar.values.set(EMAIL_COOKIE, "helper@example.com");
    expect(await outcome(() => verifyCode(form({ code: " 123 456 " })))).toBe("redirect:/snap");
    expect(verifyOtp).toHaveBeenCalledTimes(1);
    expect(verifyOtp).toHaveBeenCalledWith({ email: "helper@example.com", token: "123456", type: "email" });
    expect(jar.deletes).toEqual([{ name: EMAIL_COOKIE, path: "/sign-in" }]);
  });
});
