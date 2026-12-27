import type { Request } from "express";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import { bearer } from "./auth.js";
import { config } from "./config.js";
import { sha256Hex } from "./crypto.js";

const json = { error: "RATE_LIMITED", message: "Too many tries. Wait a few minutes and try again." };

/**
 * Whose requests are counted together: a signed-in person's, or an address's.
 * Everyone uses AURA on the same computer, so counting by address alone would make
 * all of them share one limit.
 */
export function requester(req: Request): string {
  const token = bearer(req);
  return token ? sha256Hex(token) : ipKeyGenerator(req.ip ?? "");
}

/** Everything under /api. */
export const apiLimiter = rateLimit({
  windowMs: 60_000,
  limit: config.isTest ? 100_000 : 1200,
  keyGenerator: requester,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: json,
});

/** What a sign-in is aimed at: one email address, or one event's PINs. */
export function signInTarget(req: Request): string {
  const b = (req.body ?? {}) as { email?: unknown; eventCode?: unknown };
  return `${req.path}|${String(b.email ?? b.eventCode ?? "").trim().toLowerCase()}`;
}

/**
 * Sign-in routes: guessing a password or a 6-digit PIN must be slow. Only failed
 * tries count, and per account rather than per computer, so one person's typing
 * mistakes don't lock out everyone else.
 */
export const strictLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: config.isTest ? 100_000 : 10,
  skipSuccessfulRequests: true,
  keyGenerator: signInTarget,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: json,
});
