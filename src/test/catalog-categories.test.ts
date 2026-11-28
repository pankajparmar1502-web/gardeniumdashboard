import { describe, expect, it } from "vitest";
import { autoCategoryChanges, categoryPatch, selectedCategoryChanges } from "@/lib/catalog-categories";
import { pendingMasters, resolveListingSku } from "@/lib/catalog-listing";

const masters = [{ code: "(M) COCO 4.5", category: "Media" }, { code: "(T) TR", category: "Tools" }];
describe("Meesho category changes", () => {
  it("marks category edits as manual and rejects unsupported categories", () => {
    expect(categoryPatch("Seeds")).toEqual({ category: "Seeds", is_manual_category: true });
    expect(() => categoryPatch("Other")).toThrow();
  });
  it("bulk shifts only selected rows in the visible filtered set", () => {
    expect(selectedCategoryChanges([{ id: "a", sku: "A" }, { id: "b", sku: "B" }], new Set(["a", "hidden"]), "Tools"))
      .toEqual([{ id: "a", sku: "A", category: "Tools" }]);
  });
  it("uses explicit staff mappings and valid listing suffixes for uncategorized rows", () => {
    expect(autoCategoryChanges([{ id: "a", sku: "COCOCHP4.5" }, { id: "b", sku: "(T) TR*", category: null }, { id: "c", sku: "Unknown" }], masters, [{ raw_sku: "COCOCHP4.5", master_code: "(M) COCO 4.5" }]))
      .toEqual([{ id: "a", sku: "COCOCHP4.5", category: "Media" }]);
    expect(autoCategoryChanges([{ id: "d", sku: "(TR) FFTV*" }], [{ code: "(TR) FFT", category: "Tools" }], []))
      .toEqual([{ id: "d", sku: "(TR) FFTV*", category: "Tools" }]);
  });
  it("preserves manual categories and already detected categories", () => {
    expect(autoCategoryChanges([{ id: "a", sku: "COCOCHP4.5", is_manual_category: true, category: "Plants" }, { id: "b", sku: "(S) X" }], masters, [{ raw_sku: "COCOCHP4.5", master_code: "(M) COCO 4.5" }])).toEqual([]);
  });
  it("uses explicit aliases without changing other mismatch and Pending naming rules", () => {
    const rows = [{ id: "a", sku: "COCOCHP4.5", firm_name: "Baghban Mart" }];
    const changes = autoCategoryChanges(rows, masters, [{ raw_sku: "COCOCHP4.5", master_code: "(M) COCO 4.5" }]);
    expect(changes).toHaveLength(1);
    expect(resolveListingSku(rows[0]?.sku ?? "", masters).valid).toBe(false);
    expect(pendingMasters(masters, rows, "Baghban Mart")).toEqual(masters);
    expect(autoCategoryChanges([{ id: "x", sku: " cocochp4.5  " }], masters, [{ raw_sku: "COCOCHP4.5", master_code: "(M) COCO 4.5" }]))
      .toEqual([{ id: "x", sku: " cocochp4.5  ", category: "Media" }]);
  });
});