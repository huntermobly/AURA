import type { Request, RequestHandler } from "express";
import type { Me, Role } from "@aura/shared";
import { accountForToken } from "./accounts.js";
import { decrypt } from "./crypto.js";
import { forbidden, HttpError } from "./http.js";

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: Me;
    }
  }
}

/** The sign-in token from `Authorization: Bearer <token>`, or "". */
export function bearer(req: Request): string {
  const header = req.headers.authorization ?? "";
  return header.startsWith("Bearer ") ? header.slice(7) : "";
}

/** Finds the account behind the sign-in token. Its role and event come from the database. */
export const requireAuth: RequestHandler = async (req, _res, next) => {
  const token = bearer(req);
  if (!token) throw new HttpError(401, "UNAUTHENTICATED", "Not signed in");
  const account = await accountForToken(token);
  if (!account) throw new HttpError(401, "UNAUTHENTICATED", "Your sign-in has ended. Sign in again.");
  if (!account.get("role") || !account.get("eventId")) throw forbidden("This account has no role yet. Ask an organizer.");
  const emailEnc = account.get("emailEnc") as string | undefined;
  req.user = {
    uid: account.id,
    name: account.get("name") ?? null,
    email: emailEnc ? decrypt(emailEnc) : null,
    role: account.get("role"),
    eventId: account.get("eventId"),
  };
  next();
};

/** Allows only the listed roles. The super admin is always allowed. */
export function requireRole(...roles: Role[]): RequestHandler {
  return (req, _res, next) => {
    const role = req.user?.role;
    if (!role) throw new HttpError(401, "UNAUTHENTICATED", "Not signed in");
    if (role !== "superadmin" && !roles.includes(role)) {
      throw forbidden(`Requires role: ${roles.join(" or ")}`);
    }
    next();
  };
}

/** For routes under /events/:eventId: the account must belong to that event. */
export const requireEventAccess: RequestHandler = (req, _res, next) => {
  const { user } = req;
  const eventId = param(req, "eventId");
  if (!user) throw new HttpError(401, "UNAUTHENTICATED", "Not signed in");
  if (user.role !== "superadmin" && user.eventId !== eventId) {
    throw forbidden("This account belongs to a different event");
  }
  next();
};

/** A route parameter as a single string. */
export function param(req: Request, name: string): string {
  const v = req.params[name];
  const s = Array.isArray(v) ? v[0] : v;
  if (!s) throw new HttpError(400, "BAD_REQUEST", `Missing ${name}`);
  return s;
}

/** The event a request acts on, from the route. */
export const eventIdOf = (req: Request) => param(req, "eventId");
