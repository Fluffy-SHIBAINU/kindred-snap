"use client";

import { useActionState } from "react";
import { saveAnswers, type QuestionsState } from "@/app/(caregiver)/scan/actions";
import { Field, FieldError, INPUT_CLASS } from "@/components/snap/Field";
import { ChevronIcon } from "@/components/snap/icons";
import { FormPending } from "@/components/snap/SubmitButton";
import { STATE_NAMES } from "@/lib/states";

/** What the page opens with: the case's stored answers, and a line when the URL names one (the API's ?error=). */
export type QuestionsInitial = {
  household: string;
  income: string;
  homeState: string | null;
  insurance: string | null;
  programs: string[];
  balance: string;
  errorKey: string | null;
  error: string | null;
};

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
 * Mock 3's form. A rejected Continue comes back as action state (saveAnswers): the line next to its question, and every
 * value the person entered still in place; nothing is stored and nothing goes in the URL. Without JavaScript the same
 * action posts the form and the page renders with that state.
 */
export function QuestionsForm({ id, initial }: { id: string; initial: QuestionsInitial }) {
  const [state, action] = useActionState<QuestionsState, FormData>(saveAnswers, null);
  const v = state?.values;
  const q = {
    household: v?.household ?? initial.household,
    income: v?.income ?? initial.income,
    homeState: v ? v.state : initial.homeState,
    insurance: v ? v.insurance : initial.insurance,
    programs: v ? v.programs.filter((p) => p !== "none") : initial.programs,
    none: v ? v.programs.includes("none") : initial.income !== "" && initial.programs.length === 0,
    balance: v?.balance ?? initial.balance,
    errorKey: state ? state.errorKey : initial.errorKey,
    error: state ? state.error : initial.error,
  };
  const err = (key: string) => (q.errorKey === key ? q.error : null);

  return (
    <>
      {q.errorKey === "answers" && (
        <p id="answers-error" role="alert" className="status-in text-sm font-medium text-accent-deep">
          {q.error}
        </p>
      )}
      <form
        id="questions-form"
        action={action}
        noValidate
        className="flex flex-col gap-4"
        aria-describedby={q.errorKey === "answers" ? "answers-error" : undefined}
      >
        <input type="hidden" name="caseId" value={id} />
        <FormPending />
        {/* a new key per rejection remounts the fields (not the form: the Continue outside it watches the form), so they
            take the returned values and the field in error its focus */}
        <div key={state?.n ?? 0} className="contents">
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
                    defaultChecked={value === "none" ? q.none : q.programs.includes(value)}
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
        </div>
      </form>
    </>
  );
}
