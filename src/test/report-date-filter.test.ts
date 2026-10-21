import { describe, expect, it } from "vitest";
import { inDispatchRange } from "@/lib/report-date-filter";
import { groupDispatch, orderCount } from "@/lib/dispatch-report";
const row = { id: "1", order_number: "1", drive_path: "2026 / OCTOBER / 20/10/2026 / FLIPKART / label.pdf", drive_year: "2026", drive_month: "October", firm: "Baghban Mart", sku: "SKU", quantity: 1 };
describe("Strict dispatch-date reporting", () => {
  it("excludes undated historical orders from today's dispatch", () => {
    expect(inDispatchRange({ ...row, drive_path: "2026 / OCTOBER / FLIPKART / old.pdf" }, "2026-10-20", "2026-10-20")).toBe(false);
    expect(inDispatchRange({ ...row, drive_path: null }, "2026-10-20", "2026-10-20")).toBe(false);
  });
  it("uses folder date rather than a previous PDF order date and includes both boundaries", () => {
    const previousOrder = { ...row, order_date: "2026-10-19" };
    expect(inDispatchRange(previousOrder, "2026-10-20", "2026-10-20")).toBe(true);
    expect(inDispatchRange(row, "2026-10-19", "2026-10-20")).toBe(true);
    expect(inDispatchRange(row, "2026-10-20", "2026-10-21")).toBe(true);
    expect(inDispatchRange(row, "2026-10-21", "2026-10-22")).toBe(false);
  });
  it("keeps the 17 undated orders out of the 106 daily and master packing orders", () => {
    const dated = Array.from({ length: 106 }, (_, i) => ({ ...row, id: `d${i}`, order_number: `d${i}` }));
    const undated = Array.from({ length: 17 }, (_, i) => ({ ...row, id: `u${i}`, order_number: `u${i}`, drive_path: "2026 / OCTOBER / FLIPKART / old.pdf" }));
    const filtered = [...dated, ...undated].filter((r) => inDispatchRange(r, "2026-10-20", "2026-10-20"));
    expect(orderCount(filtered)).toBe(106);
    expect(groupDispatch(filtered, "master")[0]?.orders).toBe(106);
  });
});