import { describe, it, expect } from "vitest";
import { mapRows, guessMapping, normalizeStatus, stockStatus, importUpdate, validateManual } from "@/lib/meesho-import";

describe("meesho import", () => {
  it("never invents price or status when columns are missing", () => {
    const m = { ...guessMapping(["SKU ID"]), sku: "SKU ID" };
    const r = mapRows([{ "SKU ID": "A1" }], m);
    expect(r.rows[0]).toMatchObject({ sku: "A1", catalog_status: "Review Required" });
    expect(r.rows[0]).not.toHaveProperty("selling_price");
  });
  it("merges duplicate SKUs and reports bad rows", () => {
    const m = { ...guessMapping(["SKU", "Selling Price"]), sku: "SKU" };
    const r = mapRows([{ SKU: "A", "Selling Price": "100" }, { SKU: "A", "Selling Price": "120" }, { SKU: "", "Selling Price": "5" }, { SKU: "B", "Selling Price": "abc" }], m);
    expect(r.rows).toEqual([expect.objectContaining({ sku: "A", selling_price: 120 })]);
    expect(r.duplicates).toBe(1);
    expect(r.errors).toHaveLength(2);
  });
  it("maps unknown status text to Unknown", () => {
    expect(normalizeStatus("Active")).toBe("Active");
    expect(normalizeStatus("weird")).toBe("Unknown");
  });
  it.each(["Active", "Out of Stock", "Blocked", "Review Required", "Permanent Pause"])("allows manually selecting %s", catalog_status => {
    expect(validateManual({ settlement_price: "250", purchase_price: "100", customer_return_percent: "8", catalog_status })).toMatchObject({ catalog_status, is_manual_status: true, settlement_price: 250, purchase_price: 100, customer_return_percent: 8 });
  });
  it("preserves manually paused status on stock-only reimport", () => {
    const mapping = guessMapping(["SKU", "Your Stock Count"]);
    const row = mapRows([{ SKU: "(P)SINGWHITE", "Your Stock Count": 0 }], mapping).rows[0];
    if (!row) throw new Error("Missing mapped row");
    const saved = { catalog_status: "Permanent Pause", ...importUpdate(row, mapping, { is_manual_status: true }) };
    expect(saved.catalog_status).toBe("Permanent Pause");
    expect(saved.your_stock_count).toBe(0);
  });
  it.each([[0, "Out of Stock"], [51, "Blocked"], [31, "Active"], [12, "Active"]])("stock %s gives %s", (count, status) => {
    expect(stockStatus(count, null).catalog_status).toBe(status);
  });
  it("uses Your Stock Count before System Stock Count including zero", () => {
    expect(stockStatus(0, 51)).toEqual({ catalog_status: "Out of Stock", stock_quantity_used: "Your Stock Count" });
  });
  it("falls back to valid system stock", () => {
    expect(stockStatus("invalid", 51)).toEqual({ catalog_status: "Blocked", stock_quantity_used: "System Stock Count" });
  });
  it("requires review when no valid stock is supplied", () => {
    expect(stockStatus("", -1).catalog_status).toBe("Review Required");
  });
  it("auto-detects Seller SKU but never Style ID or Product ID", () => {
    const mapping = guessMapping(["Seller SKU", "Style ID", "Product ID"]);
    expect(mapping.sku).toBe("Seller SKU");
    expect(mapping.style_id).toBe("Style ID");
    expect(mapping.product_id).toBe("Product ID");
  });
  it("uses the combined Product ID/Style ID column as Seller SKU, separate from Product Name", () => {
    const m = guessMapping(["Product ID/Style ID", "Product Name", "Catalog ID"]);
    expect(m.sku).toBe("Product ID/Style ID");
    expect(m.product_name).toBe("Product Name");
    expect(m.product_id).toBe("");
    expect(m.style_id).toBe("");
    const r = mapRows([{ "Product ID/Style ID": "(P)SINGWHITE", "Product Name": "Singonium" }, { "Product ID/Style ID": "VEGSEEDCOMBO" }], m);
    expect(r.rows.map(x => x.sku)).toEqual(["(P)SINGWHITE", "VEGSEEDCOMBO"]);
  });
  it("leaves SKU unselected when two columns look like SKU", () => {
    expect(guessMapping(["SKU", "Seller SKU"]).sku).toBe("");
    expect(mapRows([{ SKU: "A" }], guessMapping(["SKU", "Seller SKU"])).rows).toEqual([]);
  });
  it("reuses a saved mapping including columns marked not in file", () => {
    const m = guessMapping(["Code", "Settlement Price"], { sku: "Code", settlement_price: "" });
    expect(m.sku).toBe("Code");
    expect(m.settlement_price).toBe("");
  });
  it("omits absent manual price and percentage fields on reimport", () => {
    const mapping = { ...guessMapping(["SKU"]), sku: "SKU" };
    const row = mapRows([{ SKU: "A" }], mapping).rows[0];
    expect(row).toBeDefined();
    if (!row) throw new Error("Missing mapped row");
    const saved = { settlement_price: 250, purchase_price: 100, customer_return_percent: 8, catalog_status: "Blocked", ...importUpdate(row, mapping, { is_manual_status: true }) };
    expect(saved).toMatchObject({ settlement_price: 250, purchase_price: 100, customer_return_percent: 8, catalog_status: "Blocked" });
  });
  it("updates manual status only when an explicit status column is supplied", () => {
    const mapping = { ...guessMapping(["SKU", "Status"]), sku: "SKU" };
    const row = mapRows([{ SKU: "A", Status: "Active" }], mapping).rows[0];
    if (!row) throw new Error("Missing mapped row");
    expect(importUpdate(row, mapping, { is_manual_status: true })).toHaveProperty("catalog_status", "Active");
  });
  it("preserves manual values when mapped cells are blank", () => {
    const mapping = { ...guessMapping(["SKU", "Settlement Price", "Status"]), sku: "SKU" };
    const row = mapRows([{ SKU: "A", "Settlement Price": "", Status: "" }], mapping).rows[0];
    if (!row) throw new Error("Missing mapped row");
    const patch = importUpdate(row, mapping, { is_manual_status: true });
    expect(patch).not.toHaveProperty("settlement_price");
    expect(patch).not.toHaveProperty("catalog_status");
  });
  it.each(["settlement_price", "purchase_price"] as const)("rejects negative %s", key => {
    expect(() => validateManual({ settlement_price: "0", purchase_price: "0", customer_return_percent: "0", catalog_status: "Active", [key]: "-1" })).toThrow();
  });
  it("accepts return percentages 0 and 100 but rejects outside the range", () => {
    for (const v of ["0", "100"]) expect(validateManual({ settlement_price: "", purchase_price: "", customer_return_percent: v, catalog_status: "Active" }).customer_return_percent).toBe(Number(v));
    for (const v of ["-1", "101"]) expect(() => validateManual({ settlement_price: "", purchase_price: "", customer_return_percent: v, catalog_status: "Active" })).toThrow();
  });
});

import { guessMapping as gm2 } from "@/lib/meesho-import";
import { it as it2, expect as ex2 } from "vitest";
it2("combined Product ID/Style ID beats a saved numeric Product id SKU", () => {
  const h = ["Catalog id", "Product id", "Product name", "Product ID/Style ID"];
  const m = gm2(h, { sku: "Product id", style_id: "Product ID/Style ID", product_id: "Product id" });
  ex2(m.sku).toBe("Product ID/Style ID");
  ex2(m.style_id).toBe("");
  ex2(m.product_id).toBe("Product id");
  ex2(m.product_name).toBe("Product name");
});
import { detectCategory, catalogSummary, categoryOf } from "@/lib/meesho-import";
describe("categories and summary", () => {
  it("detects prefixes", () => {
    expect(detectCategory("  (s) TOMATO")).toBe("Seeds");
    expect(detectCategory("(P)MADHU")).toBe("Plants");
    expect(detectCategory("(T) 6\" NR")).toBe("Tools");
    expect(detectCategory("VEGSEEDCOMBO")).toBe("Uncategorized");
    expect(detectCategory("(I) 16 MM HOLD 25")).toBe("Irrigation");
    expect(categoryOf({ sku: "(I) 2 LPH 50", category: "Tools", is_manual_category: true })).toBe("Tools");
    expect(categoryOf({ sku: "(S)X", category: "Media", is_manual_category: true })).toBe("Media");
  });
  it("counts unique catalogs per account with Mixed", () => {
    const s = catalogSummary([
      { firm_name: "A", sku: "1", catalog_id: "C1", catalog_status: "Active" },
      { firm_name: "A", sku: "2", catalog_id: "C1", catalog_status: "Active" },
      { firm_name: "B", sku: "3", catalog_id: "C1", catalog_status: "Blocked" },
      { firm_name: "A", sku: "4", catalog_id: "C2", catalog_status: "Active" },
      { firm_name: "A", sku: "5", catalog_id: "C2", catalog_status: "Out of Stock" },
    ]);
    expect(s).toMatchObject({ Total: 3, Active: 1, Blocked: 1, Mixed: 1 });
  });
});
it("Style ID beats a saved numeric Product id as SKU", () => {
  const m = guessMapping(["Product id", "Style ID", "Catalog id"], { sku: "Product id" });
  expect(m.sku).toBe("Style ID");
});
