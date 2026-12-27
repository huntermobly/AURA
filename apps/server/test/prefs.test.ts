import { describe, expect, it } from "vitest";
import { wantsMessage } from "../src/core/prefs.js";

describe("notification preferences", () => {
  it("sends when the person never set preferences", () => {
    expect(wantsMessage(undefined, "announcement", 1, "app")).toBe(true);
  });
  it("skips only the category that was turned off", () => {
    const prefs = { announcements_App: false, results_App: true };
    expect(wantsMessage(prefs, "announcement", 1, "app")).toBe(false);
    expect(wantsMessage(prefs, "results_published", 1, "app")).toBe(true);
    expect(wantsMessage(prefs, "schedule_changed", 1, "app")).toBe(true);
  });
  it("always sends emergencies, receipts and confirmations", () => {
    const off = { announcements_App: false, results_App: false, team_App: false, schedule_App: false };
    expect(wantsMessage(off, "announcement", 0, "app")).toBe(true);
    expect(wantsMessage(off, "submission_receipt", 1, "app")).toBe(true);
    expect(wantsMessage(off, "registration_confirmed", 1, "app")).toBe(true);
  });
});
