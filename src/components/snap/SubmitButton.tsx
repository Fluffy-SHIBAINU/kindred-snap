"use client";

import { useEffect, useRef, useState, type ButtonHTMLAttributes, type MouseEvent, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { SpinnerIcon } from "./icons";

type Props = { className: string; children: ReactNode } & Omit<ButtonHTMLAttributes<HTMLButtonElement>, "type" | "className" | "children">;

/**
 * A submit button that shows its form is on its way and ignores a second press until the answer comes. Inside its form it
 * reads useFormStatus; a button that names its form with `form=` (the form sits elsewhere on the page) reads the
 * `data-pending` mark that <FormPending /> keeps on that form. It stays focusable while pending (aria-disabled, not disabled).
 */
export function SubmitButton({ className, children, onClick, ...rest }: Props) {
  const { pending: inside } = useFormStatus();
  const ref = useRef<HTMLButtonElement>(null);
  const [outside, setOutside] = useState(false);

  useEffect(() => {
    const form = ref.current?.form;
    if (!form || form.contains(ref.current)) return;
    const read = () => setOutside(form.dataset.pending === "1");
    const watch = new MutationObserver(read);
    watch.observe(form, { attributes: true, attributeFilter: ["data-pending"] });
    read();
    return () => watch.disconnect();
  }, []);

  const pending = inside || outside;
  const press = (e: MouseEvent<HTMLButtonElement>) => {
    if (pending) {
      e.preventDefault();
      return;
    }
    onClick?.(e);
  };

  return (
    <button ref={ref} type="submit" aria-disabled={pending || undefined} aria-busy={pending || undefined} data-pending={pending ? "" : undefined} className={className} onClick={press} {...rest}>
      {children}
      {pending ? <SpinnerIcon /> : null}
    </button>
  );
}

/** Put inside a form whose submit button sits outside it (`form="…"`): marks the form while its action runs. */
export function FormPending() {
  const { pending } = useFormStatus();
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const form = ref.current?.closest("form");
    if (!form) return;
    if (pending) form.dataset.pending = "1";
    else delete form.dataset.pending;
  }, [pending]);
  return <span ref={ref} hidden />;
}
