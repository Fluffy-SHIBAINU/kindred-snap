import { connection } from "next/server";
import { photoOf } from "@/lib/server/billPhoto";
import { caseAccess } from "@/lib/server/access";
import { json, respond, signedOut } from "@/lib/server/api";

type Ctx = { params: Promise<{ id: string }> };

/**
 * The bill photo kept with a case, for the signed-in owner only: the server checks the session owns the case on every
 * read (caseAccess with write, which refuses staff and every other account as a missing case). Never cached, never a
 * link that outlives the session.
 */
export async function GET(_request: Request, { params }: Ctx) {
  await connection();
  const unauthenticated = await signedOut();
  if (unauthenticated) return unauthenticated;
  const { id } = await params;
  return respond(async () => {
    const { store } = await caseAccess(id, {}, { write: true });
    const bytes = await photoOf(store, id);
    if (!bytes) return json({ error: "not_found" }, 404);
    return new Response(Buffer.from(bytes), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
  });
}
