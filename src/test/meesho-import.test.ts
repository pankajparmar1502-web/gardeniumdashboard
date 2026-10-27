import { describe, it, expect } from "vitest";
import { mapRows, guessMapping, normalizeStatus } from "@/lib/meesho-import";

describe("meesho import", () => {
  it("never invents price or status when columns are missing", () => {
    const m = guessMapping(["SKU ID"]);
    const r = mapRows([{ "SKU ID": "A1" }], m);
    expect(r.rows[0]).toMatchObject({ sku: "A1", selling_price: null, catalog_status: "Unknown" });
  });
  it("merges duplicate SKUs and reports bad rows", () => {
    const m = guessMapping(["SKU", "Selling Price"]);
    const r = mapRows([{ SKU: "A", "Selling Price": "100" }, { SKU: "A", "Selling Price": "120" }, { SKU: "", "Selling Price": "5" }, { SKU: "B", "Selling Price": "abc" }], m);
    expect(r.rows).toEqual([expect.objectContaining({ sku: "A", selling_price: 120 })]);
    expect(r.duplicates).toBe(1);
    expect(r.errors).toHaveLength(2);
  });
  it("maps unknown status text to Unknown", () => {
    expect(normalizeStatus("Active")).toBe("Live");
    expect(normalizeStatus("weird")).toBe("Unknown");
  });
});
