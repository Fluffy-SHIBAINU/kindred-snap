import { notFound } from "next/navigation";
import { HospitalPicker } from "@/components/snap/HospitalPicker";
import { billPhotoPagesOn, fastScanPagesOn } from "@/lib/server/scan";
import { pickerScreen } from "@/lib/server/screens";

/** Reads the session per request; nothing here can be prerendered. */
export const instant = false;

/** Its actions read a bill photo (Gemini, up to 30 s) and start a scan. */
export const maxDuration = 60;

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

/**
 * Mock 2, the hospital picker: Home's Fast Scan entry (W28), and where a real bill case goes when the investigation lock
 * stops it (`from=bill`, which shows W36). With FAST_SCAN off, or while the pay step is asked for, it does not exist.
 */
export default async function PickerPage({ searchParams }: Props) {
  if (!fastScanPagesOn()) notFound();
  const sp = await searchParams;
  const p = await pickerScreen(sp);
  return <HospitalPicker query={p.query} hospitals={p.hospitals} fromBill={sp.from === "bill"} billPhoto={billPhotoPagesOn()} />;
}
