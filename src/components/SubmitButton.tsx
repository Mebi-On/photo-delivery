"use client";

import { useFormStatus } from "react-dom";
import { useBusy } from "@/lib/busy";

/**
 * A form's submit button that shows it's working while the form is being sent
 * (spinner, disabled, optional "Saving…" text), so a slow server never looks
 * like a missed click.
 */
export function SubmitButton({ children, pendingText, className, disabled, ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement> & { pendingText?: React.ReactNode }) {
  const { pending } = useFormStatus();
  useBusy(pending);
  return (
    <button {...rest} type="submit" className={className} disabled={disabled || pending} aria-busy={pending || undefined}>
      {pending && pendingText ? pendingText : children}
    </button>
  );
}
