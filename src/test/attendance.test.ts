import { describe, it, expect } from "vitest";
import { distanceM, salaryFor, SHOP } from "@/lib/attendance";
describe("attendance", () => {
  it("shop location is inside the 150m radius", () => { expect(distanceM(SHOP.lat, SHOP.lng, SHOP.lat, SHOP.lng)).toBe(0); expect(SHOP.radiusM).toBe(150); });
  it("~450m away is outside", () => { expect(distanceM(SHOP.lat, SHOP.lng, SHOP.lat + 0.004, SHOP.lng)).toBeGreaterThan(150); });
  it("half day counts 0.5, monthly prorated", () => { expect(salaryFor(["Present", "Half Day", "Absent"], "monthly", 15000, 30)).toEqual({ days: 1.5, amount: 750 }); expect(salaryFor(["Present", "Present"], "daily", 500, 30).amount).toBe(1000); });
});
