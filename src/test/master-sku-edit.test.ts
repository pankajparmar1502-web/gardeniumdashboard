import { describe, expect, it } from "vitest";
import { matchesSkuAccount, validateMasterEdit } from "../lib/master-sku-edit";

describe("Master SKU editing", () => {
  it("normalizes the edited name and accepts a category change", () => {
    expect(validateMasterEdit(" (C)  PROGAN NEW ", "Chemicals", "(C) PROGAN", [])).toEqual({ code: "(C) PROGAN NEW", category: "Chemicals" });
  });
  it("rejects duplicate SKU names without merging masters", () => {
    expect(() => validateMasterEdit("(C) progan", "Chemicals", "(C) OTHER", [{ code: "(C) PROGAN" }])).toThrow("pehle se");
  });
  it("allows changing only the category of the original SKU", () => {
    expect(validateMasterEdit("(C) PROGAN", "Tools", "(C) PROGAN", [{ code: "(C) PROGAN" }]).category).toBe("Tools");
  });
  it("rejects empty names and invalid categories", () => {
    expect(() => validateMasterEdit(" ", "Tools", "OLD", [])).toThrow();
    expect(() => validateMasterEdit("NEW", "Unknown", "OLD", [])).toThrow();
  });
});

describe("SKU firm and platform filters", () => {
  const order = { firm: "Evergreen Agro And Gardening Mall", marketplace: "Flipkart" };
  it("filters by selected firm", () => {
    expect(matchesSkuAccount(order, "Evergreen Agro And Gardening Mall", "All")).toBe(true);
    expect(matchesSkuAccount(order, "Krishivanta", "All")).toBe(false);
  });
  it("filters by selected platform", () => {
    expect(matchesSkuAccount(order, "All", "flipkart")).toBe(true);
    expect(matchesSkuAccount(order, "All", "Meesho")).toBe(false);
  });
  it("combines both filters and preserves unknown firms under All", () => {
    expect(matchesSkuAccount(order, "Krishivanta", "Flipkart")).toBe(false);
    expect(matchesSkuAccount({ firm: null, marketplace: "Amazon" }, "All", "All")).toBe(true);
  });
});