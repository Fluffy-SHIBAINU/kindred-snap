import type { InputHTMLAttributes } from "react";

/** 56px glass field, rule hairline, gold focus, 18px text. Add `font-mono` for amounts. */
export const INPUT_CLASS =
  "min-h-14 w-full rounded-input border border-rule bg-glass px-4 text-[length:var(--text-md)] text-ink " +
  "placeholder:text-muted focus:border-gold focus:outline-3 focus:outline-offset-2 focus:outline-focus";

type Props = { id: string; label: string; help?: string; error?: string | null } & Omit<InputHTMLAttributes<HTMLInputElement>, "id" | "className">;

/** A labelled input with optional helper text (kit.css `.field`), and an error line tied to it when `error` is set. */
export function Field({ id, label, help, error, ...input }: Props) {
  const helpId = help ? id + "-help" : undefined;
  const errorId = error ? id + "-error" : undefined;
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="font-medium">
        {label}
      </label>
      <input
        id={id}
        aria-describedby={[errorId, helpId].filter(Boolean).join(" ") || undefined}
        aria-invalid={error ? true : undefined}
        className={INPUT_CLASS + (input.inputMode === "numeric" ? " font-mono" : "")}
        {...input}
      />
      {error && <FieldError id={errorId!}>{error}</FieldError>}
      {help && (
        <p id={helpId} className="text-sm text-muted">
          {help}
        </p>
      )}
    </div>
  );
}

/** An error line under the field it belongs to; the field names it in aria-describedby. */
export function FieldError({ id, children }: { id: string; children: string }) {
  return (
    <p id={id} className="status-in text-sm font-medium text-accent-deep">
      {children}
    </p>
  );
}
