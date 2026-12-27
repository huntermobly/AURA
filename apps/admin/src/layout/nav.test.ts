import { describe, expect, it } from "vitest";
import type { Role } from "@aura/shared";
import app from "../App.tsx?raw";
import { canSee, homeFor, navFor } from "./nav";

const ROLES: Role[] = ["superadmin", "organizer", "volunteer", "mentor", "judge"];

describe("menus", () => {
  it("every role can open its own home screen, and every menu item has a page", () => {
    for (const role of ROLES) {
      expect(canSee(role, homeFor(role)), role).toBe(true);
      for (const item of navFor(role)) expect(app, item.path).toContain(`["${item.path}",`);
    }
  });

  it("roles see only their own screens", () => {
    expect(navFor("volunteer").map((n) => n.path)).toEqual(["/checkin", "/my-work", "/food", "/participants"]);
    expect(navFor("judge").map((n) => n.path)).toEqual(["/judge"]);
    expect(canSee("judge", "/dashboard")).toBe(false);
    expect(canSee("participant", "/dashboard")).toBe(false);
    expect(canSee(null, "/dashboard")).toBe(false);
  });
});
