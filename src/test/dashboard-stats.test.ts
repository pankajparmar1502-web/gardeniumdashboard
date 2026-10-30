import { describe, expect, it } from "vitest";
import { istDate, lastDays, sharePercents, inRange } from "@/lib/dashboard-stats";

describe("dashboard stats", () => {
  it("counts a return made at 11 PM IST on the same IST day, not the UTC day", () => {
    expect(istDate("2026-10-30T17:45:00Z")).toBe("2026-10-30");
    expect(istDate("2026-10-30T18:45:00Z")).toBe("2026-10-31");
  });
  it("7-day trend ends on the chosen date and crosses months", () => {
    expect(lastDays("2026-11-02", 7)).toEqual(["2026-10-27", "2026-10-28", "2026-10-29", "2026-10-30", "2026-10-31", "2026-11-01", "2026-11-02"]);
  });
  it("risk shares add up to 100%", () => {
    expect(sharePercents([1, 1, 1])).toEqual([34, 33, 33]);
    expect(sharePercents([0, 0, 0])).toEqual([0, 0, 0]);
  });
  it("undated items are outside every range", () => {
    expect(inRange(null, "2026-10-01", "2026-10-31")).toBe(false);
  });
});
