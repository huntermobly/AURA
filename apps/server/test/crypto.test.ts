import { describe, expect, it } from "vitest";
import { hashPassword, passwordMatches } from "../src/core/accounts.js";
import { decrypt, encrypt, hashEmail, mask, sha256Hex } from "../src/core/crypto.js";

describe("stored contact details", () => {
  it("encrypts, and reads back what it wrote", () => {
    const stored = encrypt("asha@x.test");
    expect(stored).not.toContain("asha");
    expect(decrypt(stored)).toBe("asha@x.test");
    expect(encrypt("asha@x.test")).not.toBe(stored); // a new nonce every time
  });

  it("refuses a value that was changed", () => {
    const stored = encrypt("asha@x.test");
    const at = stored.length - 3;
    expect(() => decrypt(stored.slice(0, at) + (stored[at] === "A" ? "B" : "A") + stored.slice(at + 1))).toThrow();
  });

  it("finds the same email in any spelling, without storing it", () => {
    expect(hashEmail(" Asha@X.test ")).toBe(hashEmail("asha@x.test"));
    expect(hashEmail("asha@x.test")).not.toBe(sha256Hex("asha@x.test")); // keyed
    expect(mask("9876")).not.toBe("9876");
  });
});

describe("passwords", () => {
  it("accepts the right one only, and salts every hash", async () => {
    const stored = await hashPassword("a long password");
    expect(stored).not.toContain("password");
    expect(await passwordMatches("a long password", stored)).toBe(true);
    expect(await passwordMatches("a long passworD", stored)).toBe(false);
    expect(await hashPassword("a long password")).not.toBe(stored);
  });

  it("never accepts an account without a password", async () => {
    expect(await passwordMatches("", undefined)).toBe(false);
    expect(await passwordMatches("anything", undefined)).toBe(false);
  });
});
