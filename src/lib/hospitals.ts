import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fastScanE2e } from "@/lib/server/fastScanE2e";

/** One hospital from the public CMS list (fixtures/hospital-list.json): every hospital, with or without a sheet. */
export type Hospital = { ccn: string; name: string; city: string; state: string };

let cache: Hospital[] | null = null;

/** The hospital file, read once per instance; the local Playwright server adds its fictional hospitals first (fastScanE2e). */
export function hospitals(): Hospital[] {
  cache ??= [...(fastScanE2e()?.hospitals ?? []), ...(JSON.parse(readFileSync(join(process.cwd(), "fixtures", "hospital-list.json"), "utf8")) as { hospitals: Hospital[] }).hospitals];
  return cache;
}

export const hospitalByCcn = (ccn: string): Hospital | null => hospitals().find((h) => h.ccn === ccn) ?? null;

/** The picker's search: every word must appear in the name or the city, case ignored. At most `limit` matches, in file order. */
export function searchHospitals(query: string, limit = 20, list: Hospital[] = hospitals()): Hospital[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const out: Hospital[] = [];
  for (const h of list) {
    const text = `${h.name} ${h.city}`.toLowerCase();
    if (words.every((w) => text.includes(w)) && out.push(h) >= limit) break;
  }
  return out;
}
