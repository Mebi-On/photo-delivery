"use client";

import { signIn, signOut } from "next-auth/react";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";

function Login() {
  const error = useSearchParams().get("error");
  return (
    <main>
      <h1>Photographer login</h1>
      {error && <p role="alert">That Google account is not allowed to manage this site.</p>}
      <button onClick={() => signIn("google", { callbackUrl: "/admin" })}>Sign in with Google</button>{" "}
      <button onClick={() => signOut({ callbackUrl: "/admin/login" })}>Sign out</button>
    </main>
  );
}

export default function LoginPage() {
  return <Suspense><Login /></Suspense>;
}
