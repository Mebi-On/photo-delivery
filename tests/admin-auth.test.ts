import { describe, it, expect } from "vitest";
import { passwordMatches, adminTokenPayload } from "@/lib/admin-auth-rules";
import { sign, verify } from "@/lib/signed";

describe("admin password", () => {
  it("matches only the exact password", () => {
    expect(passwordMatches("hunter2", "hunter2")).toBe(true);
    expect(passwordMatches("hunter", "hunter2")).toBe(false);
    expect(passwordMatches("", "hunter2")).toBe(false);
  });
  it("an empty ADMIN_PASSWORD never matches", () => {
    expect(passwordMatches("", "")).toBe(false);
  });
  it("changing the password logs out existing admin sessions", () => {
    const cookie = sign(adminTokenPayload("old"), "secret", 60_000);
    expect(verify(cookie, "secret")).toBe(adminTokenPayload("old"));
    expect(verify(cookie, "secret")).not.toBe(adminTokenPayload("new"));
  });
});
