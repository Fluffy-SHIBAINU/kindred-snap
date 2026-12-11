import { ActionBar } from "@/components/snap/ActionBar";
import { Field } from "@/components/snap/Field";
import { FlowRow } from "@/components/snap/FlowSteps";
import { FreshOnReturn } from "@/components/snap/FreshOnReturn";
import { DocumentIcon } from "@/components/snap/icons";
import { PrimaryAction } from "@/components/snap/PrimaryAction";
import { FormPending } from "@/components/snap/SubmitButton";
import { TalkToPerson } from "@/components/snap/TalkToPerson";
import { TILE_CLASS } from "@/components/snap/classes";
import { UploadForm } from "@/components/snap/UploadForm";
import { flowStep } from "@/lib/motion";
import { incomeScreen } from "@/lib/server/screens";
import { addIncomeDocument, setIncomeAndStart } from "./actions";
import { CaseView } from "@/components/snap/CaseTile";

/** The server action runs the whole investigation (four 400ms pauses plus work) inside the request. */
export const maxDuration = 60;
/** Reads the store per request; nothing here can be prerendered. */
export const instant = false;

type Props = { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

/** Mock M02: income once, household size, the consent sentence, "Start the case". */
export default async function IncomePage({ params, searchParams }: Props) {
  const { id } = await params;
  const { firstName: first, income, household, error, code } = await incomeScreen(id, await searchParams);

  return (
    <>
      <CaseView id={id} className="flex flex-col px-6 pb-4">
        <FreshOnReturn />
        <FlowRow step={flowStep("income")} />
        <h1 className="my-1">Your Income</h1>
        <p role="status" className={"status-in mt-1 text-sm" + (error ? "" : " hidden")}>
          {error ?? ""}
        </p>
        <Field
          id="income"
          name="income"
          form="income-form"
          label={`${first}’s yearly household income, about`}
          help="Social Security plus pension. A close guess is fine."
          type="text"
          inputMode="numeric"
          defaultValue={income}
          autoComplete="off"
          required
        />
        <UploadForm action={addIncomeDocument} hidden={{ caseId: id }} className={TILE_CLASS + " !min-h-0"} pendingText="Reading the document…">
          <DocumentIcon />
          <span className="flex flex-col">
            <span className="font-medium">Snap a document instead</span>
            <span className="text-sm text-muted">A tax form or benefit letter</span>
          </span>
        </UploadForm>
        <div className="mt-1">
          <Field id="household" name="household" form="income-form" label={`People in ${first}’s home`} type="number" inputMode="numeric" min={1} max={20} step={1} defaultValue={household} required />
        </div>
        <p className="mt-1 text-sm text-muted">
          By continuing you let Kindred handle this bill for {first} and prepare the letters. Nothing is sent until you tap Send.
        </p>
        <form id="income-form" className="mt-1" action={setIncomeAndStart}>
          <input type="hidden" name="caseId" value={id} />
          <FormPending />
        </form>
        <TalkToPerson code={code} />
      </CaseView>
      <ActionBar>
        <PrimaryAction form="income-form">Start the case</PrimaryAction>
      </ActionBar>
    </>
  );
}
