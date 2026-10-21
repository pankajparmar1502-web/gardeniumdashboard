import { expect, it } from "vitest";
import { parseFlipkartSection } from "@/lib/parser";

it("reads Flipkart SKU and quantity when the description wraps onto the next line", () => {
  const order = parseFlipkartSection("OD338849039869964100 COD\nSKU ID | Description QTY\n1 5 QTY - VARMI5 | RADHUFEB Natural Vermicompost 5kg\nManure for Home 5\nFMPC6634881173\nTax Invoice Order Id:", 1);
  expect(order?.sku).toBe("5 QTY - VARMI5");
  expect(order?.quantity).toBe(5);
});