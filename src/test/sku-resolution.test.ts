import { describe, expect, it } from "vitest";
import { createSkuResolver } from "@/lib/sku-resolution";

describe("settlement SKU resolution", () => {
  const masters = [{ code: "(C) PROGAN", category: "Chemicals" }, { code: "(M) LEKA 250", category: "Media" }];
  it("resolves Evergreen's double-space PROGAN to the existing Chemicals master", () => {
    expect(createSkuResolver(masters, [])("(C)  PROGAN")).toEqual({ code: "(C) PROGAN", category: "Chemicals" });
  });
  it("applies staff mappings despite cosmetic spacing and case differences", () => {
    const resolve = createSkuResolver(masters, [{ raw_sku: "LEKA 250#", master_code: "(M) LEKA 250" }]);
    expect(resolve(" leka   250# ")).toEqual({ code: "(M) LEKA 250", category: "Media" });
  });
  it("does not automatically merge different suffixes or sizes", () => {
    expect(createSkuResolver(masters, [])("(M) LEKA 250#")).toEqual({ code: "(M) LEKA 250#", category: undefined });
    expect(createSkuResolver(masters, [])("(M) LEKA 450").code).toBe("(M) LEKA 450");
  });
  it("preserves exact staff decisions and avoids ambiguous normalized aliases", () => {
    const resolve = createSkuResolver(masters, [{ raw_sku: "A  B", master_code: "(C) PROGAN" }, { raw_sku: "A B", master_code: "(M) LEKA 250" }]);
    expect(resolve("A  B").code).toBe("(C) PROGAN");
    expect(resolve("a b").code).toBe("a b");
  });
});