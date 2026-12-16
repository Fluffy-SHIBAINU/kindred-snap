import type { MetadataRoute } from "next";
import { practiceCasesOn } from "@/lib/server/flags";

/**
 * Case pages are per account and staff is private: crawlers are kept off both. While PRACTICE_CASES is on, each /sample
 * visit writes a private walk case, so crawlers are kept off it too; off, /sample only goes Home and is not named.
 */
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: "*", allow: "/", disallow: [...(practiceCasesOn() ? ["/sample"] : []), "/case/", "/staff"] } };
}
