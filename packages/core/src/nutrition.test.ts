import { describe, it, expect } from "vitest";
import { scaleNutrition, totalNutrition, localDate } from "./index";
describe("nutrition accounting", () => {
  it("scales a label precisely and keeps missing nutrients unknown", () => {
    expect(
      scaleNutrition({ calories: 59, protein: 10, carbs: 3.6, fat: null }, 150),
    ).toEqual({ calories: 88.5, protein: 15, carbs: 5.4, fat: null });
  });
  it("returns known subtotals with completeness flags", () => {
    const result = totalNutrition([
      { calories: 100, protein: 10, carbs: 20, fat: null },
      { calories: 50, protein: 5, carbs: 2, fat: 1 },
    ]);
    expect(result.nutrition.fat).toBe(1);
    expect(result.incomplete.fat).toBe(true);
    expect(result.incomplete.calories).toBe(false);
  });
  it("assigns diary dates in the user timezone across UTC midnight", () => {
    expect(
      localDate("America/Los_Angeles", new Date("2026-12-02T02:00:00Z")),
    ).toBe("2026-12-01");
  });
});
