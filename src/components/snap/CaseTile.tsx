import Link from "next/link";
import { formatUsd } from "@/lib/money";
import { firstName, hrefFor, shortDate } from "@/lib/server/cases";
import type { Case } from "@/lib/types";
import { TILE_CLASS } from "./UploadForm";

/** One case as a tile that opens at its current screen: the code, the patient's first name, the amount and due date when known. */
export function CaseTile({ c }: { c: Case }) {
  return (
    <Link href={hrefFor(c)} className={TILE_CLASS}>
      <span className="flex min-w-0 flex-col gap-1">
        <span className="font-mono">{c.code}</span>
        {c.patientName ? <span>{firstName(c.patientName)}</span> : null}
        {c.balanceCents != null && c.dueDate ? (
          <span>
            <span className="font-mono">{formatUsd(c.balanceCents)}</span> due {shortDate(c.dueDate)}
          </span>
        ) : c.balanceCents != null ? (
          <span className="font-mono">{formatUsd(c.balanceCents)}</span>
        ) : c.dueDate ? (
          <span>Bill due {shortDate(c.dueDate)}</span>
        ) : null}
      </span>
    </Link>
  );
}
