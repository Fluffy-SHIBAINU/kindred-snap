import Link from "next/link";
import { formatUsd } from "@/lib/money";
import type { CaseTileData } from "@/lib/server/screens";
import { TILE_CLASS } from "./UploadForm";

/** One case as a tile that opens at its current screen: the code, the patient's first name, the amount and due date when known. */
export function CaseTile({ c }: { c: CaseTileData }) {
  return (
    <Link href={c.href} className={TILE_CLASS}>
      <span className="flex min-w-0 flex-col gap-1">
        <span className="font-mono">{c.code}</span>
        {c.firstName ? <span>{c.firstName}</span> : null}
        {c.balanceCents != null && c.dueShort ? (
          <span>
            <span className="font-mono">{formatUsd(c.balanceCents)}</span> due {c.dueShort}
          </span>
        ) : c.balanceCents != null ? (
          <span className="font-mono">{formatUsd(c.balanceCents)}</span>
        ) : c.dueShort ? (
          <span>Bill due {c.dueShort}</span>
        ) : null}
      </span>
    </Link>
  );
}
