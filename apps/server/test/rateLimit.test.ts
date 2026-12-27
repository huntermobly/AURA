import type { Request } from "express";
import { describe, expect, it } from "vitest";
import { requester, signInTarget } from "../src/core/rateLimit.js";

const req = (token?: string, body: unknown = {}) => ({ headers: token ? { authorization: `Bearer ${token}` } : {}, ip: "127.0.0.1", path: "/password", body }) as unknown as Request;

describe("request limits", () => {
  it("are counted per signed-in person, although everyone has the same address", () => {
    expect(requester(req("a"))).not.toBe(requester(req("b")));
    expect(requester(req("a"))).toBe(requester(req("a")));
    expect(requester(req("a"))).not.toContain("Bearer");
    expect(requester(req())).toBe(requester(req()));
  });

  it("for sign-in are counted per account", () => {
    expect(signInTarget(req(undefined, { email: " A@x.test" }))).toBe(signInTarget(req(undefined, { email: "a@X.test" })));
    expect(signInTarget(req(undefined, { email: "a@x.test" }))).not.toBe(signInTarget(req(undefined, { email: "b@x.test" })));
  });
});
