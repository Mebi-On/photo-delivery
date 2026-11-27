"use client";

import { useActionState } from "react";
import type { AdminFormState } from "./actions";

/** Wraps a server action form so it can show errors / "Saved". */
export function ActionForm({ action, children, submit }: {
  action: (prev: AdminFormState, form: FormData) => Promise<AdminFormState>;
  children: React.ReactNode;
  submit: string;
}) {
  const [state, formAction, pending] = useActionState(action, undefined);
  return (
    <form action={formAction}>
      {children}
      <p><button disabled={pending}>{pending ? "Working…" : submit}</button></p>
      {state?.error && <p role="alert">{state.error}</p>}
      {state?.ok && <p role="status">{state.ok}</p>}
    </form>
  );
}
