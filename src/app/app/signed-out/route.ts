import { APP_SIGNED_OUT } from "@/lib/server/appSession";

/**
 * Where the iPhone app's sign-out comes back to: the app opens id.kindred-ai.dev/logout with return_to set to this
 * address, and this sends the browser sheet to the app's fixed callback so it closes. Reads and writes nothing.
 */
export function GET() {
  return new Response(null, { status: 303, headers: { Location: APP_SIGNED_OUT, "Cache-Control": "no-store" } });
}
