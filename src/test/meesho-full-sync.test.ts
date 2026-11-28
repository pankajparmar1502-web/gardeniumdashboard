import { describe, it, expect } from "vitest";
import { staleCatalogIds } from "@/lib/meesho-import";

describe("Meesho full-account sync", () => {
  it("removes SKUs missing from the latest file (renamed old SKU)", () => {
    expect(staleCatalogIds([{ id: "a", sku: "(S) *BT*" }, { id: "b", sku: "(S) BT*" }], ["(S) BT*"])).toEqual(["a"]);
  });
  it("keeps every SKU present in the file", () => {
    expect(staleCatalogIds([{ id: "a", sku: "(S) BT" }, { id: "b", sku: "(C) HMC 100" }], ["(S) BT", "(C) HMC 100"])).toEqual([]);
  });
});
