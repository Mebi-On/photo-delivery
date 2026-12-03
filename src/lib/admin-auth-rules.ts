/** Pure helpers for the admin password (tested in tests/admin-auth.test.ts). */
import { createHash, timingSafeEqual } from "node:crypto";

export function passwordMatches(given: string, expected: string): boolean {
  // Hash both so the comparison is constant-time regardless of length.
  const a = createHash("sha256").update(given).digest();
  const b = createHash("sha256").update(expected).digest();
  return expected.length > 0 && timingSafeEqual(a, b);
}

/** Changes when ADMIN_PASSWORD changes, so old admin cookies stop working. */
export function adminTokenPayload(adminPassword: string): string {
  return "admin:" + createHash("sha256").update("admin-session:" + adminPassword).digest("hex").slice(0, 16);
}
