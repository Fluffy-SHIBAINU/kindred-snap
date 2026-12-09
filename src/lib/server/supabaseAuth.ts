import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import type { Viewer } from "./authz";
import { COOKIE, verifySession, type Verifier } from "./kindred-auth";

/** fetch with a 10 s limit, joined with the caller's own signal; the timer is cleared once the request settles. */
async function limitedFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  const signal = init?.signal ? AbortSignal.any([init.signal, controller.signal]) : controller.signal;
  try {
    return await fetch(input, { ...init, signal });
  } finally {
    clearTimeout(timer);
  }
}

/** The session client: publishable key plus the request's cookies. Null when Supabase is not configured (memory demo). */
export async function supabaseSession() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return null;
  const jar = await cookies();
  return createServerClient(url, key, {
    // global.fetch aborts a stalled auth or PostgREST call after 10 s, well before the 60 s function limit
    global: { fetch: limitedFetch },
    cookies: {
      getAll: () => jar.getAll(),
      setAll: (list) => {
        // a server component cannot set cookies; route handlers and server actions can
        try { for (const { name, value, options } of list) jar.set(name, value, options); } catch {}
      },
    },
  });
}

/** The viewer a Kindred session names, or null. Every Google account is a helper; staff stay on the env gate (auth.ts). */
export async function viewerFrom(token: string | undefined, verify: Verifier): Promise<Viewer | null> {
  const user = await verify(token);
  // the prefix keeps an account subject apart from a visitor id or an older Supabase user id in cases.owner_id
  return user ? { id: "kindred:" + user.sub, role: "helper" } : null;
}

/**
 * The signed-in viewer: the Kindred ID session cookie (Google sign-in at id.kindred-ai.dev), checked here against the
 * Issuer's published keys. Cases kept under an older emailed-code (Supabase) account are not reached from it.
 */
export async function getViewer(): Promise<Viewer | null> {
  return viewerFrom((await cookies()).get(COOKIE)?.value, verifySession);
}
