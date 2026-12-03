"use server";

import { redirect } from "next/navigation";
import { env } from "@/lib/env";
import { clientIp } from "@/lib/access";
import { endAdminSession, startAdminSession } from "@/lib/auth";
import { passwordMatches } from "@/lib/admin-auth-rules";
import { passwordAttemptAllowed, recordFailedAttempt } from "@/lib/ratelimit";

export type LoginState = { error?: string } | undefined;

export async function login(_prev: LoginState, form: FormData): Promise<LoginState> {
  const ip = await clientIp();
  if (!(await passwordAttemptAllowed(ip, "admin"))) return { error: "Too many attempts. Please wait 15 minutes." };
  if (!passwordMatches(String(form.get("password") ?? ""), env.ADMIN_PASSWORD)) {
    await recordFailedAttempt(ip, "admin");
    return { error: "Wrong password" };
  }
  await startAdminSession();
  redirect("/admin");
}

export async function logout() {
  await endAdminSession();
  redirect("/admin/login");
}
