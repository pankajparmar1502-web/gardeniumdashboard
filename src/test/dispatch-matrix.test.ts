import { describe, expect, it } from "vitest";
import { dispatchMatrix } from "@/lib/dispatch-matrix";

describe("dispatch matrix", () => {
  it("keeps one row per day with separate parcel counts, quantity totals and amounts", () => {
    const result = dispatchMatrix([
      { id: "1", order_number: "same", parcel_awb: "A", firm: "Baghban Mart", marketplace: "Meesho", quantity: 10, amount: 500, drive_path: "2026 / 28-11-2026 / a.pdf" },
      { id: "1", order_number: "same", parcel_awb: "B", firm: "Baghban Mart", marketplace: "Meesho", quantity: 5, amount: 250, drive_path: "2026 / 28-11-2026 / a.pdf" },
      { id: "2", order_number: "same", parcel_awb: "C", firm: "Vrikshaaa", marketplace: "Flipkart", quantity: 2, amount: 300, drive_path: "2026 / 28-11-2026 / b.pdf" },
    ]);
    expect(result.daily).toHaveLength(1);
    expect(result.daily[0]?.orders).toBe(3);
    expect(result.daily[0]?.units).toBe(17);
    expect(result.daily[0]?.amount).toBe(1050);
    expect(result.daily[0]?.platforms).toEqual([
      { name: "Flipkart", orders: 1, units: 2, amount: 300 },
      { name: "Meesho", orders: 2, units: 15, amount: 750 },
    ]);
    expect(result.daily[0]?.firms).toEqual([
      { name: "Baghban Mart", orders: 2, amount: 750 },
      { name: "Vrikshaaa", orders: 1, amount: 300 },
    ]);
    expect(result.columns).toEqual(["Dispatch date", "Flipkart", "Meesho", "Baghban Mart", "Vrikshaaa", "Total Orders", "Total Units", "Total Amount"]);
    expect(result.tableRows).toEqual([["2026-11-28", 1, 2, 2, 1, 3, 17, 1050]]);
  });
  it("excludes undated rows, keeps unknown firms visible and ends columns with Total Amount", () => {
    const result = dispatchMatrix([
      { id: "1", order_number: "one", quantity: 2, amount: 100, drive_path: "2026 / 27-11-2026 / a.pdf" },
      { id: "2", order_number: "two", quantity: 100, amount: 9999 },
    ]);
    expect(result.daily[0]?.orders).toBe(1);
    expect(result.daily[0]?.units).toBe(2);
    expect(result.daily[0]?.amount).toBe(100);
    expect(result.firms).toEqual(["Unknown firm"]);
    expect(result.columns).toEqual(["Dispatch date", "Unknown platform", "Unknown firm", "Total Orders", "Total Units", "Total Amount"]);
    expect(result.tableRows).toEqual([["2026-11-27", 1, 1, 1, 2, 100]]);
  });
});
