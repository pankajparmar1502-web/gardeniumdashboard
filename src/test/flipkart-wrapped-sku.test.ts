import { expect, it } from "vitest";
import { parseFlipkartSection } from "@/lib/parser";

it("reads Flipkart SKU and quantity when the description wraps onto the next line", () => {
  const order = parseFlipkartSection("OD338849039869964100 COD\nSKU ID | Description QTY\n1 5 QTY - VARMI5 | RADHUFEB Natural Vermicompost 5kg\nManure for Home 5\nFMPC6634881173\nTax Invoice Order Id:", 1);
  expect(order?.sku).toBe("VARMI5");
  expect(order?.quantity).toBe(5);
});

it("removes a Flipkart quantity prefix and uses it when the QTY column says one", () => {
  const order = parseFlipkartSection("OD338849039869964101 PREPAID\nSKU ID | Description QTY\n1 10 QTY - 6INCH10* | 6 Inch Pot 1\nFMPC6634881174\nTax Invoice Order Id:", 1);
  expect(order?.sku).toBe("6INCH10*");
  expect(order?.quantity).toBe(10);
});

it("leaves an ordinary Flipkart SKU unchanged", () => {
  const order = parseFlipkartSection("OD338849039869964102 COD\nSKU ID | Description QTY\n1 6INCH10* | 6 Inch Pot 2\nFMPC6634881175\nTax Invoice Order Id:", 1);
  expect(order?.sku).toBe("6INCH10*");
  expect(order?.quantity).toBe(2);
});