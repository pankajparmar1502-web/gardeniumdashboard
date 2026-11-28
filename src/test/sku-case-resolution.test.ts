import { describe, expect, it } from "vitest";
import { createCaseSkuResolver } from "@/lib/sku-resolution";

describe("global case-insensitive SKU resolution", () => {
  const masters = [{ code: "(S) Zade", category: "Seeds" }, { code: "(M) LEKA 250", category: "Media" }];
  it("returns the canonical Master SKU and category for capital/small-letter differences", () => {
    expect(createCaseSkuResolver(masters, [])("(s) zade")).toEqual({ code: "(S) Zade", category: "Seeds" });
  });
  it("applies staff mappings despite letter-case differences", () => {
    expect(createCaseSkuResolver(masters, [{ raw_sku: "LEKA 250#", master_code: "(M) LEKA 250" }])("leka 250#"))
      .toEqual({ code: "(M) LEKA 250", category: "Media" });
  });
  it("does not merge extra spaces, suffixes or different sizes", () => {
    const resolve = createCaseSkuResolver(masters, []);
    expect(resolve("(S)  ZADE").code).toBe("(S)  ZADE");
    expect(resolve("(S) ZADE*").code).toBe("(S) ZADE*");
    expect(resolve("(M) LEKA 450").code).toBe("(M) LEKA 450");
  });
});
