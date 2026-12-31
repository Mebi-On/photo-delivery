"use client";

import { useActionState } from "react";
import { useBusy } from "@/lib/busy";
import type { AdminFormState } from "./actions";

/** Wraps a server action form so it can show errors / "Saved". */
export function ActionForm({ action, children, submit }: {
  action: (prev: AdminFormState, form: FormData) => Promise<AdminFormState>;
  children: React.ReactNode;
  submit: string;
}) {
  const [state, formAction, pending] = useActionState(action, undefined);
  useBusy(pending);
  return (
    <form action={formAction} className="form">
      {children}
      <p><button className="primary" disabled={pending} aria-busy={pending || undefined}>{pending ? "Working…" : submit}</button></p>
      {state?.error && <p role="alert" className="error">{state.error}</p>}
      {state?.ok && <p role="status" className="ok">{state.ok}</p>}
    </form>
  );
}
