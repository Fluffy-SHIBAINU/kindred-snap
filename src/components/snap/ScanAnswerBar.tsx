import type { AnswerKey } from "@/lib/fastScan/answer";
import { ActionBar } from "./ActionBar";
import { PrimaryAction } from "./PrimaryAction";
import { TalkToPerson } from "./TalkToPerson";
import { TextAction } from "./TextAction";

/**
 * The bar under a Fast Scan answer (6a to 6g), on the answer page and on 4b when the hospital cannot be checked now:
 * 6f offers another hospital, or when Waive did not answer, the same scan again (4b reads the hospital again); every
 * other answer ends with "Done for now".
 */
export function ScanAnswerBar({ id, code, answer }: { id: string; code: string; answer: AnswerKey }) {
  return (
    <ActionBar>
      {answer === "unreachable" ? (
        <>
          <PrimaryAction href={`/case/${id}/ready`}>Try again</PrimaryAction>
          <TextAction href="/scan">Pick another hospital</TextAction>
        </>
      ) : answer === "cant" ? (
        <>
          <PrimaryAction href="/scan">Pick another hospital</PrimaryAction>
          <TextAction href="/">Done for now</TextAction>
        </>
      ) : (
        <PrimaryAction href="/">Done for now</PrimaryAction>
      )}
      <TalkToPerson code={code} />
    </ActionBar>
  );
}
