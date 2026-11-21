import { describe, expect, it } from "vitest";
import { istDate, lastDays, sharePercents, inRange, riskRows } from "@/lib/dashboard-stats";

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
  it("includes approved, held and cancel-recommended active orders in their risk classification", () => {
    const rows = [
      { id: "approved", risk_level: "RED", review_status: "APPROVED", risk_score: 65 },
      { id: "held", risk_level: "RED", review_status: "ON_HOLD", risk_score: 75 },
      { id: "cancel", risk_level: "YELLOW", review_status: "CANCEL_RECOMMENDED", risk_score: 50 },
      { id: "pending", risk_level: "GREEN", review_status: "PENDING", risk_score: 0 },
    ];
    expect(riskRows(rows, "RED").map((row) => row.id)).toEqual(["approved", "held"]);
    expect(riskRows(rows, "YELLOW").map((row) => row.id)).toEqual(["cancel"]);
    expect(riskRows(rows, "GREEN").map((row) => row.id)).toEqual(["pending"]);
    expect(riskRows(rows, "DONE")).toEqual([]);
  });
});
