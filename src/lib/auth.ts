/** Admin login: a single password from ADMIN_PASSWORD, kept in a signed cookie for 30 days. */
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { env } from "./env";
import { sign, verify } from "./signed";
import { adminTokenPayload } from "./admin-auth-rules";

export const ADMIN_COOKIE = "admin_session";
const TTL_DAYS = 30;

export async function isAdmin(): Promise<boolean> {
  try {
    const token = (await cookies()).get(ADMIN_COOKIE)?.value;
    return verify(token, env.SESSION_SECRET) === adminTokenPayload(env.ADMIN_PASSWORD);
  } catch {
    return false;
  }
}

export async function requireAdmin(): Promise<void> {
  if (!(await isAdmin())) redirect("/admin/login");
}

export async function startAdminSession() {
  (await cookies()).set(ADMIN_COOKIE, sign(adminTokenPayload(env.ADMIN_PASSWORD), env.SESSION_SECRET, TTL_DAYS * 86400_000), {
    httpOnly: true, sameSite: "lax", path: "/", maxAge: TTL_DAYS * 86400,
    secure: (process.env.APP_URL ?? "").startsWith("https://"),
  });
}

export async function endAdminSession() {
  (await cookies()).delete(ADMIN_COOKIE);
}
