import { describe, it, expect } from "vitest";
import { galleryState, passwordVersion, isValidEmail, normaliseEmail } from "@/lib/access-rules";
import { sign, verify } from "@/lib/signed";
import { isLimited } from "@/lib/ratelimit-rules";

const now = new Date("2026-06-01T12:00:00Z");
const base = { type: "GALLERY" as const, passwordHash: null, expiresAt: null };
const anon = { now, passwordOk: false, hasVisitor: false, isAdmin: false };

describe("galleryState", () => {
  it("not found for missing or portfolio albums", () => {
    expect(galleryState(null, anon)).toBe("not_found");
    expect(galleryState({ ...base, type: "ALBUM" }, anon)).toBe("not_found");
  });
  it("asks for identity when there is no password", () => {
    expect(galleryState(base, anon)).toBe("needs_identity");
  });
  it("asks for the password before identity", () => {
    expect(galleryState({ ...base, passwordHash: "x" }, anon)).toBe("needs_password");
    expect(galleryState({ ...base, passwordHash: "x" }, { ...anon, passwordOk: true })).toBe("needs_identity");
  });
  it("ok with password + visitor", () => {
    expect(galleryState({ ...base, passwordHash: "x" }, { ...anon, passwordOk: true, hasVisitor: true })).toBe("ok");
  });
  it("expired beats everything except admin", () => {
    const g = { ...base, expiresAt: new Date("2026-05-31T00:00:00Z") };
    expect(galleryState(g, { ...anon, passwordOk: true, hasVisitor: true })).toBe("expired");
    expect(galleryState(g, { ...anon, isAdmin: true })).toBe("ok");
  });
  it("future expiry is fine", () => {
    expect(galleryState({ ...base, expiresAt: new Date("2026-07-01") }, { ...anon, hasVisitor: true })).toBe("ok");
  });
});

describe("password version", () => {
  it("changes when the password changes, invalidating old cookies", () => {
    expect(passwordVersion("a")).not.toBe(passwordVersion("b"));
    expect(passwordVersion("a")).toBe(passwordVersion("a"));
  });
});

describe("signed cookies", () => {
  it("round-trips", () => {
    expect(verify(sign("visitor-1", "s", 1000, 0), "s", 500)).toBe("visitor-1");
  });
  it("rejects tampering, wrong secret and expiry", () => {
    const t = sign("visitor-1", "s", 1000, 0);
    const forged = Buffer.from("visitor-2").toString("base64url") + t.slice(t.indexOf("."));
    expect(verify(forged, "s", 500)).toBeNull();
    expect(verify(t, "other", 500)).toBeNull();
    expect(verify(t, "s", 2000)).toBeNull();
    expect(verify("garbage", "s")).toBeNull();
    expect(verify(undefined, "s")).toBeNull();
  });
});

describe("rate limit", () => {
  it("blocks at 10 attempts", () => {
    expect(isLimited(9)).toBe(false);
    expect(isLimited(10)).toBe(true);
  });
});

describe("email", () => {
  it("normalises and validates", () => {
    expect(normaliseEmail("  Ada@Example.COM ")).toBe("ada@example.com");
    expect(isValidEmail("ada@example.com")).toBe(true);
    expect(isValidEmail("ada")).toBe(false);
  });
});
