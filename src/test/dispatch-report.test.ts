import { describe, it, expect } from "vitest";
import { dispatchDate, groupDispatch, orderCount, type DispatchOrder } from "@/lib/dispatch-report";
const base: DispatchOrder = { id: "1", order_number: "ORDER1", drive_year: "2026", drive_month: "October", drive_path: "2026 / OCTOBER / MEESHO / 18/10/2026 / Krishivanta.pdf", firm: "Krishivanta", marketplace: "Meesho", sku: "LEKA250", quantity: 2 };
describe("Dispatch reporting rules", () => {
  it("uses the exact Drive folder date", () => {
    expect(dispatchDate(base)).toBe("2026-10-18");
    expect(dispatchDate({ ...base, drive_path: "2026 / OCTOBER / MEESHO / 19 / label.pdf" })).toBe("2026-10-19");
    expect(dispatchDate({ ...base, drive_path: "2026 / OCTOBER / MEESHO / 2026-10-20 / label.pdf" })).toBe("2026-10-20");
  });
  it("does not infer missing or invalid dispatch dates", () => {
    expect(dispatchDate({ ...base, drive_path: "2026 / OCTOBER / FLIPKART / LB-22.pdf" })).toBeNull();
    expect(dispatchDate({ ...base, drive_path: "2026 / OCTOBER / MEESHO / 31/02/2026 / label.pdf" })).toBeNull();
  });
  it("keeps the same SKU separate for each company and platform/account", () => {
    const rows = [base, { ...base, id: "2", order_number: "ORDER2", firm: "Vrikshaaa" }, { ...base, id: "3", marketplace: "Flipkart" }, { ...base, id: "4", seller_gstin: "OTHER_ACCOUNT" }];
    expect(groupDispatch(rows, "sku")).toHaveLength(4);
  });
  it("counts unique orders separately from product lines and quantity", () => {
    const rows = [base, { ...base, id: "2", quantity: 3 }, { ...base, id: "3", order_number: "ORDER2", quantity: 1 }];
    expect(groupDispatch(rows, "sku")[0]).toMatchObject({ orders: 2, lines: 3, units: 6 });
    expect(orderCount(rows)).toBe(2);
  });
  it("separates dispatch quantities by exact day", () => {
    const rows = [base, { ...base, id: "2", drive_path: "2026 / OCTOBER / MEESHO / 19/10/2026 / label.pdf", quantity: 4 }];
    expect(groupDispatch(rows, "date").map((r) => [r.date, r.units])).toEqual([["2026-10-18", 2], ["2026-10-19", 4]]);
  });
});