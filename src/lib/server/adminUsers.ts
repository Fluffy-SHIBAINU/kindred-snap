import { cookies, headers } from "next/headers";
import { notFound } from "next/navigation";
import { adminFor } from "./admin";
import type { Viewer } from "./authz";
import { COOKIE } from "./kindred-auth";
import { getServerStore } from "./store";

/** The admin of this request, or notFound(). The proxy already answers every other request as a missing path. */
export async function requireAdmin(): Promise<Viewer> {
  const [jar, h] = await Promise.all([cookies(), headers()]);
  const admin = await adminFor(jar.get(COOKIE)?.value, h.get("host"));
  if (!admin) notFound();
  return admin;
}

/** The page's row cap. */
export const ADMIN_ROWS = 500;

/** /admin/users: every account (newest last seen first, capped) with its number of cases. Nothing else of a case. */
export async function adminUsersScreen() {
  await requireAdmin();
  const store = await getServerStore();
  const [{ rows, total }, counts] = await Promise.all([store.accounts.newest(ADMIN_ROWS), store.caseCountsByOwner()]);
  return {
    total,
    capped: total > rows.length,
    rows: rows.map((a) => ({ id: a.id, email: a.email, name: a.name, firstSeenAt: a.firstSeenAt, lastSeenAt: a.lastSeenAt, cases: counts.get(a.id) ?? 0 })),
  };
}
