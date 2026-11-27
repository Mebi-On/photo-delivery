import { createHmac, timingSafeEqual } from "node:crypto";

/** Tamper-proof cookie values: payload.expiry.signature */
export function sign(payload: string, secret: string, ttlMs: number, now = Date.now()): string {
  const body = `${Buffer.from(payload).toString("base64url")}.${(now + ttlMs).toString(36)}`;
  return `${body}.${createHmac("sha256", secret).update(body).digest("base64url")}`;
}

export function verify(token: string | undefined, secret: string, now = Date.now()): string | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const body = `${parts[0]}.${parts[1]}`;
  const expected = createHmac("sha256", secret).update(body).digest();
  const given = Buffer.from(parts[2], "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  if (parseInt(parts[1], 36) < now) return null;
  return Buffer.from(parts[0], "base64url").toString();
}
