import { notFound } from "next/navigation";
import { saveAnswers } from "@/app/(caregiver)/scan/actions";
import { ActionBar } from "@/components/snap/ActionBar";
import { CaseView } from "@/components/snap/CaseTile";
import { Field, FieldError, INPUT_CLASS } from "@/components/snap/Field";
import { FlowRow } from "@/components/snap/FlowSteps";
import { FreshOnReturn } from "@/components/snap/FreshOnReturn";
import { ChevronIcon } from "@/components/snap/icons";
import { PrimaryAction } from "@/components/snap/PrimaryAction";
import { FormPending } from "@/components/snap/SubmitButton";
import { TalkToPerson } from "@/components/snap/TalkToPerson";
import { fastScanPagesOn } from "@/lib/server/scan";
import { questionsScreen } from "@/lib/server/screens";
import { STATE_NAMES } from "@/lib/states";

/** Reads the store per request; nothing here can be prerendered. */
export const instant = false;

type Props = { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

const INSURANCE = [
  ["yes", "Yes"],
  ["no", "No"],
  ["not_sure", "Not sure"],
] as const;
const PROGRAMS = [
  ["medicaid", "Medicaid"],
  ["qmb", "A Medicare Savings Program (QMB)"],
  ["snap", "SNAP (food help)"],
  ["none", "None of these"],
] as const;
const STATES = Object.entries(STATE_NAMES).sort((a, b) => a[1].localeCompare(b[1]));

/** A choice drawn as a pill: the whole pill is the 56px target, the focus ring shows on it, a checked one fills. */
const CHOICE =
  "motion-lift relative flex min-h-14 cursor-pointer items-center gap-3 border border-rule bg-glass px-5 font-medium " +
  "has-[:checked]:border-accent-deep has-[:checked]:bg-accent-soft has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus";
const MARK = "size-5 shrink-0 accent-[var(--color-accent-deep)] focus:outline-none";
const LEGEND = "mb-2 font-medium";

/**
 * Mock 3, the questions, about the patient ("the patient", decided 2026-12-12). "Continue" keeps the answers and shows 4a;
 * Medicaid or QMB answers 6g at once (saveAnswers). A wrong answer comes back with its line next to its question (W30 to
 * W34), or above them all when no question owns it (W35).
 */
export default async function QuestionsPage({ params, searchParams }: Props) {
  if (!fastScanPagesOn()) notFound();
  const { id } = await params;
  const q = await questionsScreen(id, await searchParams);
  const err = (key: string) => (q.errorKey === key ? q.error : null);

  return (
    <>
      <CaseView id={id} className="flex flex-col gap-4 px-6 pb-4">
        <FreshOnReturn />
        <FlowRow step={2} />
        <h1 className="my-1">A Few Questions</h1>
        {q.errorKey === "answers" && (
          <p id="answers-error" role="alert" className="status-in text-sm font-medium text-accent-deep">
            {q.error}
          </p>
        )}
        <form id="questions-form" action={saveAnswers} noValidate className="flex flex-col gap-4" aria-describedby={q.errorKey === "answers" ? "answers-error" : undefined}>
          <input type="hidden" name="caseId" value={id} />
          <FormPending />
          <Field
            id="household"
            name="household"
            label="People in the patient’s home"
            type="number"
            inputMode="numeric"
            min={1}
            max={20}
            step={1}
            defaultValue={q.household}
            error={err("household")}
            autoFocus={q.errorKey === "household"}
          />
          <Field
            id="income"
            name="income"
            label="The patient’s yearly household income, about"
            help="Social Security plus pension. A close guess is fine."
            type="text"
            inputMode="numeric"
            autoComplete="off"
            defaultValue={q.income}
            error={err("income")}
            autoFocus={q.errorKey === "income"}
          />
          <div className="flex flex-col gap-2">
            <label htmlFor="state" className="font-medium">
              The patient’s home state
            </label>
            <div className="relative">
              <select
                id="state"
                name="state"
                defaultValue={q.homeState ?? ""}
                aria-invalid={err("state") ? true : undefined}
                aria-describedby={err("state") ? "state-error" : undefined}
                autoFocus={q.errorKey === "state"}
                className={`${INPUT_CLASS} appearance-none pr-12`}
              >
                <option value="" />
                {STATES.map(([code, name]) => (
                  <option key={code} value={code}>
                    {name}
                  </option>
                ))}
              </select>
              <span aria-hidden="true" className="pointer-events-none absolute top-1/2 right-4 -translate-y-1/2 text-gold">
                <ChevronIcon />
              </span>
            </div>
            {err("state") && <FieldError id="state-error">{err("state")!}</FieldError>}
          </div>
          <fieldset className="m-0 flex flex-col border-0 p-0">
            <legend id="insurance-legend" className={LEGEND}>
              Did insurance or Medicare pay part of this bill?
            </legend>
            <div
              role="radiogroup"
              aria-labelledby="insurance-legend"
              aria-invalid={err("insurance") ? true : undefined}
              aria-describedby={err("insurance") ? "insurance-error" : undefined}
              className="flex flex-wrap gap-2"
            >
              {INSURANCE.map(([value, label]) => (
                <label key={value} className={`${CHOICE} rounded-pill`}>
                  <input
                    type="radio"
                    name="insurance"
                    value={value}
                    defaultChecked={q.insurance === value}
                    autoFocus={q.errorKey === "insurance" && value === "yes"}
                    className={MARK}
                  />
                  {label}
                </label>
              ))}
            </div>
            {err("insurance") && (
              <div className="mt-2">
                <FieldError id="insurance-error">{err("insurance")!}</FieldError>
              </div>
            )}
          </fieldset>
          <fieldset className="m-0 flex flex-col border-0 p-0">
            <legend className={LEGEND}>Does the patient get any of these?</legend>
            <div className="flex flex-col gap-2">
              {PROGRAMS.map(([value, label]) => (
                <label key={value} className={`${CHOICE} rounded-card`}>
                  <input
                    type="checkbox"
                    name="program"
                    value={value}
                    defaultChecked={value === "none" ? q.income !== "" && q.programs.length === 0 : q.programs.includes(value)}
                    className={MARK}
                  />
                  {label}
                </label>
              ))}
            </div>
          </fieldset>
          <Field
            id="balance"
            name="balance"
            label="What the bill asks the patient to pay (optional)"
            help="Optional. With it, Case review can show an estimate."
            type="text"
            inputMode="decimal"
            autoComplete="off"
            defaultValue={q.balance}
            error={err("balance")}
            autoFocus={q.errorKey === "balance"}
          />
        </form>
      </CaseView>
      <ActionBar>
        <PrimaryAction form="questions-form">Continue</PrimaryAction>
        <TalkToPerson code={q.code} />
      </ActionBar>
    </>
  );
}
