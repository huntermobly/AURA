import { describe, expect, it } from "vitest";
import { csvCell, csvLine } from "../src/core/csv.js";
import { balanceAssignments } from "../src/admin/judging/assign.js";
import { weightedTotal } from "../src/admin/judging/scoring.js";

// Small pure helpers.

describe("D22: balanced judge assignment", () => {
  it("gives every team N different judges and keeps loads within one", () => {
    const teams = Array.from({ length: 50 }, (_, i) => `t${i}`);
    const plan = balanceAssignments(teams, ["j1", "j2", "j3", "j4", "j5"], 2);
    const loads = [...plan.values()].map((t) => t.length);
    expect(Math.max(...loads) - Math.min(...loads)).toBeLessThanOrEqual(1);
    expect(loads.reduce((a, b) => a + b, 0)).toBe(100);
    for (const t of teams) {
      const judges = [...plan.entries()].filter(([, ts]) => ts.includes(t)).map(([j]) => j);
      expect(new Set(judges).size).toBe(2);
    }
  });
});

describe("D24: weighted totals", () => {
  it("scales each criterion by its weight", () => {
    const rubric = [
      { id: "a", name: "A", weight: 60, max: 10 },
      { id: "b", name: "B", weight: 40, max: 5 },
    ];
    expect(weightedTotal(rubric, { a: 10, b: 5 })).toBe(100);
    expect(weightedTotal(rubric, { a: 5, b: 0 })).toBe(30);
  });
});

describe("D27: CSV cells", () => {
  it("quotes, escapes, and defuses formulas", () => {
    expect(csvCell('say "hi", ok')).toBe('"say ""hi"", ok"');
    expect(csvCell("=SUM(A1)")).toBe("'=SUM(A1)");
    expect(csvCell(null)).toBe("");
    expect(csvLine(["a", 1, true])).toBe("a,1,true\r\n");
  });
});
