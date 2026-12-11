import Link from "next/link";
import { ViewTransition, type ReactNode } from "react";
import { formatUsd } from "@/lib/money";
import type { CaseTileData } from "@/lib/server/screens";
import { LinkPending } from "./SubmitButton";
import { TILE_CLASS } from "./UploadForm";

/** One name per case, shared by its tile and its screen, so the tile can grow into the screen it opens. */
const caseViewName = (id: string) => `case-${id.replace(/[^A-Za-z0-9_-]/g, "")}`;

/** One case as a tile that opens at its current screen: the code, the patient's first name, the amount and due date when known, and where the case stands. */
export function CaseTile({ c }: { c: CaseTileData }) {
  // c.href is /case/<id>/<screen>
  const id = c.href.split(/[/?]/)[2] ?? "";
  return (
    <ViewTransition name={caseViewName(id)} share="case-open" default="none">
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
          {c.status ? <span>{c.status}</span> : null}
        </span>
        <LinkPending />
      </Link>
    </ViewTransition>
  );
}

/**
 * A case screen's content column ([data-enter]). Opened from its tile, the tile grows into it on the settle spring where
 * the browser has View Transitions; elsewhere, and under Reduce Motion, the screen simply arrives.
 */
export function CaseView({ id, className, children }: { id: string; className: string; children: ReactNode }) {
  return (
    <ViewTransition name={caseViewName(id)} share="case-open" default="none">
      <div data-enter className={className}>
        {children}
      </div>
    </ViewTransition>
  );
}
