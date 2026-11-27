import type { NextAuthOptions } from "next-auth";
import GoogleProvider from "next-auth/providers/google";
import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { env } from "./env";

/** Admin login: Google sign-in, only ADMIN_EMAIL is let in. */
export const authOptions: NextAuthOptions = {
  providers: [
    GoogleProvider({
      clientId: process.env.GOOGLE_CLIENT_ID ?? "",
      clientSecret: process.env.GOOGLE_CLIENT_SECRET ?? "",
    }),
  ],
  session: { strategy: "jwt", maxAge: 30 * 24 * 3600 },
  callbacks: {
    signIn: ({ user }) => (user.email ?? "").toLowerCase() === env.ADMIN_EMAIL,
  },
  pages: { signIn: "/admin/login", error: "/admin/login" },
};

export async function isAdmin(): Promise<boolean> {
  try {
    const session = await getServerSession(authOptions);
    return (session?.user?.email ?? "").toLowerCase() === env.ADMIN_EMAIL;
  } catch {
    return false;
  }
}

export async function requireAdmin(): Promise<void> {
  if (!(await isAdmin())) redirect("/admin/login");
}
