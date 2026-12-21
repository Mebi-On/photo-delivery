"use client";

import { useActionState } from "react";
import type { FormState } from "./actions";

type Action = (prev: FormState, form: FormData) => Promise<FormState>;

export function PasswordForm({ action, what = "This gallery is" }: { action: Action; what?: string }) {
  const [state, formAction, pending] = useActionState(action, undefined);
  return (
    <form action={formAction} className="form">
      <p className="muted">{what} password protected.</p>
      <p><input type="password" name="password" placeholder="Password" required autoFocus aria-label="Password" style={{ width: "100%" }} /></p>
      <button className="primary" disabled={pending} style={{ width: "100%" }}>Open</button>
      {state?.error && <p role="alert" className="error">{state.error}</p>}
    </form>
  );
}
