import type { Ref } from "react";
import { NOT_A_GUARANTEE, type Lines } from "@/lib/fastScan/lines";

type Props = {
  lines: Lines;
  hospitalName: string;
  /** The policy's own words the answer rests on, word for word (the stored evidence's quotes). */
  quotes?: string[];
  /** The picker's 6f moves focus here when it replaces the list. */
  headingRef?: Ref<HTMLHeadingElement>;
};

/**
 * One Fast Scan answer (mocks 6a to 6g): the title, the answer, then what it rests on: the policy's quoted words and the
 * policy named, or for 6g the law. Every line comes from src/lib/fastScan/lines.ts. No hooks and no server code, so the
 * picker (a client component) shows its 6f with the same markup. The content arrives on the reveal spring ([data-reveal]).
 */
export function FastScanAnswer({ lines, hospitalName, quotes = [], headingRef }: Props) {
  return (
    <div data-reveal className="flex flex-col gap-3">
      <h1 ref={headingRef} tabIndex={-1} className="my-1 outline-none">
        {lines.title}
      </h1>
      {lines.body.map((line, i) => (
        <p key={i} className="text-lg">
          {line}
        </p>
      ))}
      {lines.action && <p className="font-medium">{lines.action}</p>}
      {lines.foot && <p className="text-muted">{lines.foot}</p>}
      {lines.fromPolicy && quotes.length > 0 && (
        <figure className="m-0 flex flex-col gap-2 rounded-card border border-accent/40 bg-accent-soft px-5 py-4">
          {quotes.map((q) => (
            <blockquote key={q} className="m-0 font-medium">
              “{q}”
            </blockquote>
          ))}
          <figcaption className="text-sm text-muted">{hospitalName} policy, financial assistance section</figcaption>
        </figure>
      )}
      {lines.fromPolicy && (
        <section aria-labelledby="rests-on" className="flex flex-col gap-2 rounded-card border border-rule bg-glass px-5 py-4 shadow-card backdrop-blur-[10px]">
          <h2 id="rests-on">What This Rests On</h2>
          <p className="font-medium">{hospitalName} Financial Assistance Policy</p>
          <p className="text-sm text-muted">{NOT_A_GUARANTEE}</p>
        </section>
      )}
      {lines.law && (
        <>
          <div className="flex flex-col gap-1 rounded-card border border-rule bg-glass px-5 py-4 shadow-card backdrop-blur-[10px]">
            <p className="font-medium">{lines.law.citation}</p>
            <p className="text-sm text-muted">{lines.law.label}</p>
          </div>
          <p className="text-lg">{lines.law.next}</p>
          <p className="text-sm text-muted">{NOT_A_GUARANTEE}</p>
        </>
      )}
    </div>
  );
}
