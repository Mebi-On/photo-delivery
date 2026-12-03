"use client";

import { useActionState } from "react";
import { login } from "./actions";

export default function LoginPage() {
  const [state, action, pending] = useActionState(login, undefined);
  return (
    <main>
      <h1>Photographer login</h1>
      <form action={action}>
        <label>Admin password <input type="password" name="password" required autoFocus /></label>{" "}
        <button disabled={pending}>Log in</button>
        {state?.error && <p role="alert">{state.error}</p>}
      </form>
    </main>
  );
}
