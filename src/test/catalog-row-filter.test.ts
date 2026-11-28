import { describe, expect, it } from "vitest";
import { filterCatalogRows } from "@/lib/catalog-listing";

const masters = [{ code: "(S) BT", category: "Seeds" }];
const rows = [
  { sku: "(S) BT", catalog_status: "Active", catalog_id: "C1", product_name: "Basil" },
  { sku: "(S) *BT*", catalog_status: "Active", catalog_id: "C2", product_name: "Basil twin" },
  { sku: "(S) BT", catalog_status: "Blocked", catalog_id: "C3", product_name: "Basil pot" },
];

describe("catalog row filter", () => {
  it("keeps every status when no filter is on", () => {
    expect(filterCatalogRows(rows, { status: "ALL", mismatchOnly: false, query: "", masters })).toHaveLength(3);
  });

  it("status and SKU mismatch combine instead of replacing each other", () => {
    const got = filterCatalogRows(rows, { status: "Active", mismatchOnly: true, query: "", masters });
    expect(got.map(r => r.sku)).toEqual(["(S) *BT*"]);
  });

  it("a status whose rows all match Master SKUs gives an empty list", () => {
    expect(filterCatalogRows(rows, { status: "Blocked", mismatchOnly: true, query: "", masters })).toEqual([]);
  });

  it("search narrows the combined result", () => {
    expect(filterCatalogRows(rows, { status: "Active", mismatchOnly: true, query: "twin", masters }).map(r => r.sku)).toEqual(["(S) *BT*"]);
    expect(filterCatalogRows(rows, { status: "Active", mismatchOnly: true, query: "pot", masters })).toEqual([]);
  });

  it("does not treat capital/small-letter or spacing differences as mismatch", () => {
    expect(filterCatalogRows([{ sku: " (s)  bt ", catalog_status: "Active" }], { status: "ALL", mismatchOnly: true, query: "", masters })).toEqual([]);
  });

  it("mismatch on with no Master SKUs yet shows nothing", () => {
    expect(filterCatalogRows(rows, { status: "ALL", mismatchOnly: true, query: "", masters: null })).toEqual([]);
  });
});
