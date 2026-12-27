import { describe, expect, it } from "vitest";
import { retryDelay } from "../src/messages/delivery.js";
import { inviteCode } from "../src/participant/team.js";

describe("message retries", () => {
  it("waits longer after every failed try", () => {
    expect(retryDelay(1)).toBe(2_000);
    expect(retryDelay(5)).toBe(32_000);
    expect(retryDelay(99)).toBe(15 * 60_000);
  });
});

describe("team invite codes", () => {
  it("are different and easy to type", () => {
    const codes = new Set(Array.from({ length: 100 }, inviteCode));
    expect(codes.size).toBe(100);
    for (const code of codes) expect(code).toMatch(/^[A-Z0-9_-]{8}$/);
  });
});
