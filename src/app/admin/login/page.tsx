"use client";

import { useActionState } from "react";
import { login } from "./actions";

export default function LoginPage() {
  const [state, action, pending] = useActionState(login, undefined);
  return (
    <main>
      <div className="card-box">
      <h1>Photographer login</h1>
      <form action={action} className="form">
        <label>Admin password <input type="password" name="password" required autoFocus /></label>{" "}
        <button className="primary" disabled={pending}>Log in</button>
        {state?.error && <p role="alert" className="error">{state.error}</p>}
      </form>
      </div>
    </main>
  );
}
