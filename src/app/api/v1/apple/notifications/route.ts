import { json, tooLarge } from "@/lib/server/api";
import { appleNotification } from "@/lib/server/applePay";

/** App Store Server Notifications V2. The raw body is read once, as text; Apple's signature inside it is the guard. */
export async function POST(request: Request) {
  if (tooLarge(request)) return json({ error: "too_large" }, 413);
  return appleNotification(await request.text());
}
