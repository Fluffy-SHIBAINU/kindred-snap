import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import type { Viewer } from "./authz";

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

/** The signed-in viewer with the role from `profiles` (default helper), or null. */
export async function getViewer(): Promise<Viewer | null> {
  const supabase = await supabaseSession();
  if (!supabase) return null;
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const { data } = await supabase.from("profiles").select("role").eq("id", user.id).maybeSingle();
  return { id: user.id, role: (data?.role as Viewer["role"] | undefined) ?? "helper" };
}
