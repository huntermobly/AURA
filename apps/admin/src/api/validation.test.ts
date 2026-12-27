import { describe, expect, it } from "vitest";
import { validateRequestBody } from "./validation";

describe("forms are checked before they are sent", () => {
  it("check-in, undo and meals", () => {
    expect(validateRequestBody("/events/e1/checkins", { participantId: "p1" })).toEqual({ participantId: "p1" });
    expect(() => validateRequestBody("/events/e1/checkins", {})).toThrow(/participantId/);
    expect(() => validateRequestBody("/events/e1/checkins/c1/undo", { reason: "x" })).toThrow(/reason/);
    expect(() => validateRequestBody("/events/e1/food/claim", { participantId: "p1" })).toThrow(/mealId/);
  });

  it("leaves routes without a rule alone", () => {
    expect(validateRequestBody("/events/e1/stats/recompute", {})).toEqual({});
  });
});
