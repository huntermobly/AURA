import { describe, expect, it } from "vitest";
import { otpDigest, otpMatches, OTP_MAX_ATTEMPTS, OTP_TTL_MS } from "../src/participant/auth.js";
import { inviteCode } from "../src/participant/team.js";
import { retryDelay } from "../src/messages/delivery.js";

describe("M3 outbox policy", () => {
  it("waits longer after every failed try", () => {
    expect(retryDelay(1)).toBe(2_000);
    expect(retryDelay(5)).toBe(32_000);
    expect(retryDelay(99)).toBe(15 * 60_000);
  });
});

describe("M5 OTP", () => {
  it("hashes codes with the phone and compares safely", () => {
    const digest = otpDigest("phone-hash", "123456");
    expect(otpMatches(digest, otpDigest("phone-hash", "123456"))).toBe(true);
    expect(otpMatches(digest, otpDigest("other-phone", "123456"))).toBe(false);
    expect(OTP_TTL_MS).toBe(300_000);
    expect(OTP_MAX_ATTEMPTS).toBe(5);
  });
});

describe("M7 teams", () => {
  it("generates usable invite codes", () => {
    const codes = new Set(Array.from({ length: 100 }, inviteCode));
    expect(codes.size).toBe(100);
    for (const code of codes) expect(code).toMatch(/^[A-Z0-9_-]{8}$/);
  });
});
