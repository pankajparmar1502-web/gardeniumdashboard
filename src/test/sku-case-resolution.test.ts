import { describe, expect, it } from "vitest";
import { createSkuResolver } from "@/lib/sku-resolution";

describe("global case and spacing SKU resolution", () => {
  const masters = [{ code: "(S) Zade", category: "Seeds" }, { code: "(M) LEKA 250", category: "Media" }];
  it("returns the canonical Master SKU and category for capital/small-letter differences", () => {
    expect(createSkuResolver(masters, [])("(s) zade")).toEqual({ code: "(S) Zade", category: "Seeds" });
  });
  it("ignores repeated and leading/trailing spaces everywhere", () => {
    expect(createSkuResolver(masters, [])("  (s)   zade ")).toEqual({ code: "(S) Zade", category: "Seeds" });
  });
  it("applies staff mappings despite letter-case and spacing differences", () => {
    expect(createSkuResolver(masters, [{ raw_sku: "LEKA 250#", master_code: "(M) LEKA 250" }])(" leka   250# "))
      .toEqual({ code: "(M) LEKA 250", category: "Media" });
  });
  it("does not merge suffixes or different sizes", () => {
    const resolve = createSkuResolver(masters, []);
    expect(resolve("(S) ZADE*").code).toBe("(S) ZADE*");
    expect(resolve("(M) LEKA 450").code).toBe("(M) LEKA 450");
  });
});

import { resolveListingSku } from "@/lib/catalog-listing";
import { describe as d2, it as i2, expect as e2 } from "vitest";
d2("missing space", () => {
  i2("(S)TVR matches (S) TVR", () => {
    e2(resolveListingSku("(S)TVR", [{ code: "(S) TVR", category: "Seeds" }]).valid).toBe(true);
  });
});
