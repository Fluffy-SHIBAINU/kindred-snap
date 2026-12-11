import { json, tooLarge } from "@/lib/server/api";
import { stripeWebhook } from "@/lib/server/payments";

/** Stripe's webhook. The raw body is read once, as text, because the signature is over those exact bytes. */
export async function POST(request: Request) {
  if (tooLarge(request)) return json({ error: "too_large" }, 413);
  return stripeWebhook(await request.text(), request.headers.get("stripe-signature"));
}
