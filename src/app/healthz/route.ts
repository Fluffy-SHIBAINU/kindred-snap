import { connection } from "next/server";

// Runs at request time (cacheComponents is on), so the post-deploy check can confirm the live commit.
export async function GET() {
  await connection();
  return Response.json(
    { ok: true, commit: process.env.VERCEL_GIT_COMMIT_SHA ?? null },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export const POST = async () => new Response();
