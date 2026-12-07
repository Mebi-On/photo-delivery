"use client";

import { useActionState } from "react";
import type { FormState } from "./actions";

type Action = (prev: FormState, form: FormData) => Promise<FormState>;

export function PasswordForm({ action }: { action: Action }) {
  const [state, formAction, pending] = useActionState(action, undefined);
  return (
    <form action={formAction} className="form">
      <label>Password <input type="password" name="password" required autoFocus /></label>{" "}
      <button className="primary" disabled={pending}>Open gallery</button>
      {state?.error && <p role="alert" className="error">{state.error}</p>}
    </form>
  );
}

export function IdentityForm({ action }: { action: Action }) {
  const [state, formAction, pending] = useActionState(action, undefined);
  return (
    <form action={formAction} className="form">
      <p>Tell us who you are so your stars and comments are saved. Use the same email on other devices to get them back.</p>
      <p><label>Name <input name="name" required autoFocus /></label></p>
      <p><label>Email <input type="email" name="email" required /></label></p>
      <button className="primary" disabled={pending}>Continue</button>
      {state?.error && <p role="alert" className="error">{state.error}</p>}
    </form>
  );
}
