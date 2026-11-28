import { describe, it, expect } from "vitest";
import { dispatchDate, groupDispatch, orderCount, type DispatchOrder } from "@/lib/dispatch-report";
const base: DispatchOrder = { id: "1", order_number: "ORDER1", drive_year: "2026", drive_month: "October", drive_path: "2026 / OCTOBER / MEESHO / 18/10/2026 / Krishivanta.pdf", firm: "Krishivanta", marketplace: "Meesho", sku: "LEKA250", quantity: 2 };
describe("Dispatch reporting rules", () => {
  it("consolidates 64 + 1 + 2 BETTLELEAF orders across firms into 67 orders and units", () => {
    const rows = [
      ...Array.from({ length: 64 }, (_, i) => ({ ...base, id: `b${i}`, order_number: `B${i}`, firm: "Baghban Mart", sku: "BETTLELEAF", quantity: 1 })),
      { ...base, id: "k", order_number: "K1", firm: "Krishivanta", sku: "BETTLELEAF", quantity: 1 },
      ...Array.from({ length: 2 }, (_, i) => ({ ...base, id: `v${i}`, order_number: `V${i}`, firm: "Vrikshaaa", sku: "BETTLELEAF", quantity: 1 })),
    ];
    expect(groupDispatch(rows, "master")).toHaveLength(1);
    expect(groupDispatch(rows, "master")[0]).toMatchObject({ sku: "BETTLELEAF", orders: 67, units: 67 });
  });
  it("merges exact SKU across platforms but preserves distinct account order identities", () => {
    const rows = [base, { ...base, id: "2", marketplace: "Amazon", quantity: 3 }, { ...base, id: "3", seller_gstin: "OTHER", quantity: 4 }];
    expect(groupDispatch(rows, "master")[0]).toMatchObject({ orders: 3, units: 9 });
  });
  it("counts repeated product rows as one order and sums packing units", () => {
    expect(groupDispatch([base, { ...base, id: "2", quantity: 3 }], "master")[0]).toMatchObject({ orders: 1, units: 5 });
  });
  it("never combines different SKU codes in the master list", () => {
    expect(groupDispatch([base, { ...base, id: "2", sku: "OTHER" }], "master")).toHaveLength(2);
  });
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
});import { applySkuMapping } from "@/lib/dispatch-report";
describe("Merged SKUs in packing list", () => {
  it("combines (M) LEKA 250# (50) and (M) LEKA 250 (30) into one 80-unit row", () => {
    const rows = [
      ...Array.from({ length: 50 }, (_, i) => ({ ...base, id: `a${i}`, order_number: `A${i}`, sku: "(M) LEKA 250#", quantity: 1 })),
      ...Array.from({ length: 30 }, (_, i) => ({ ...base, id: `c${i}`, order_number: `C${i}`, sku: "(M) LEKA 250", quantity: 1 })),
    ];
    const g = groupDispatch(applySkuMapping(rows, new Map([["(M) LEKA 250#", "(M) LEKA 250"]])), "master");
    expect(g).toHaveLength(1);
    expect(g[0]).toMatchObject({ sku: "(M) LEKA 250", orders: 80, units: 80 });
  });
  it("applies mappings and canonical Master SKU codes despite letter-case and spacing differences", () => {
    expect(applySkuMapping([{ ...base, sku: " (m)  leka 250# " }], new Map([["(M) LEKA 250#", "(M) LEKA 250"]]))[0]!.sku).toBe("(M) LEKA 250");
    expect(applySkuMapping([{ ...base, sku: " (m)  leka 250 " }], new Map(), [{ code: "(M) LEKA 250", category: "Media" }])[0]!.sku).toBe("(M) LEKA 250");
  });
  it("leaves unmapped SKUs unchanged", () => {
    expect(applySkuMapping([base], new Map([["OTHER", "X"]]))[0]!.sku).toBe("LEKA250");
  });
});
