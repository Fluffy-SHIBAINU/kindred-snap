import { respond, signedOut } from "@/lib/server/api";
import { accountScreen } from "@/lib/server/screens";

/** The Account screen: the signed-in account's newest case. */
export async function GET() {
  return (await signedOut()) ?? respond(accountScreen);
}
