import { describe, expect, it } from "vitest";
import { dispatchMatrix } from "@/lib/dispatch-matrix";

describe("dispatch matrix", () => {
  it("keeps one row per day with separate parcel counts and quantity totals", () => {
    const result = dispatchMatrix([
      { id: "1", order_number: "same", parcel_awb: "A", firm: "Baghban Mart", marketplace: "Meesho", quantity: 10, drive_path: "2026 / 28-11-2026 / a.pdf" },
      { id: "1", order_number: "same", parcel_awb: "B", firm: "Baghban Mart", marketplace: "Meesho", quantity: 5, drive_path: "2026 / 28-11-2026 / a.pdf" },
      { id: "2", order_number: "same", parcel_awb: "C", firm: "Vrikshaaa", marketplace: "Flipkart", quantity: 2, drive_path: "2026 / 28-11-2026 / b.pdf" },
    ]);
    expect(result.daily).toHaveLength(1);
    expect(result.daily[0]?.orders).toBe(3);
    expect(result.daily[0]?.units).toBe(17);
    expect(result.daily[0]?.platforms).toEqual([{ name: "Flipkart", orders: 1, units: 2 }, { name: "Meesho", orders: 2, units: 15 }]);
    expect(result.daily[0]?.firms).toEqual([{ name: "Baghban Mart", orders: 2 }, { name: "Vrikshaaa", orders: 1 }]);
  });
  it("excludes undated rows and keeps unknown firms visible", () => {
    const result = dispatchMatrix([
      { id: "1", order_number: "one", quantity: 2, drive_path: "2026 / 27-11-2026 / a.pdf" },
      { id: "2", order_number: "two", quantity: 100 },
    ]);
    expect(result.daily[0]?.orders).toBe(1);
    expect(result.daily[0]?.units).toBe(2);
    expect(result.firms).toEqual(["Unknown firm"]);
    expect(result.tableRows).toEqual([["2026-11-27", 1, 1, 1, 2]]);
  });
});