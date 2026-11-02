import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { parseSettlement, settlementFirm, totals } from "@/lib/settlements";

function book(sheets: Record<string, unknown[][]>) {
  const wb = XLSX.utils.book_new();
  for (const [n, d] of Object.entries(sheets)) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(d), n);
  return new Uint8Array(XLSX.write(wb, { type: "array", bookType: "xlsx" }));
}

describe("marketplace settlements", () => {
  it("reads Meesho order payments and ads cost into net settlement", () => {
    const p = parseSettlement(book({
      "Order Payments": [["Order Related Details"], ["Sub Order No", "Payment Date", "Supplier SKU", "Live Order Status", "Final Settlement Amount", "Total Sale Amount (Incl. Shipping & GST)", "Return Shipping Charge (Incl. GST)", "TCS", "Recovery"], [], ["111_1", "2026-11-02", "(S) MOGR", "Delivered", "80", "100", "0", "-1", "-5"], ["222_1", "2026-11-02", "(S) DHA", "RTO", "-40", "0", "-40", "0", "0"]],
      "Ads Cost": [["Ads Cost"], ["Deduction Duration", "Deduction Date", "Campaign ID", "Total Ads Cost"], [], ["2026-10-31", "2026-11-02", "1", "-115.85"]],
    }))!;
    expect(p.platform).toBe("Meesho");
    const t = totals(p.lines);
    expect(t.settlement).toBe(-75.85);
    expect(t.ads).toBe(-115.85);
    expect(t.return_charges).toBe(-40);
    expect(t.recovery).toBe(-5);
    expect(t.other).toBe(-14); // unexplained remainder keeps parts equal to settlement
  });
  it("identifies the firm from the Drive folder path", () => {
    expect(settlementFirm(["2026", "NOVEMBER", "MEESHO", "BAGHBAN MART"], "3432900.xlsx")).toBe("Baghban Mart");
    expect(settlementFirm(["2026", "NOVEMBER"], "x.xlsx")).toBe("Unknown firm");
  });
});

describe("payment folder and zip files", () => {
  it("matches the Drive folder 'PAYMENT DATA' with extra spaces or plural", async () => {
    const { sameFolderName } = await import("@/lib/drive.server");
    expect(sameFolderName("PAYMENT DATA                ", "PAYMENT DATA")).toBe(true);
    expect(sameFolderName("Payments Data", "PAYMENT DATA")).toBe(true);
    expect(sameFolderName("ORDER DATA", "PAYMENT DATA")).toBe(false);
  });
  it("reads a Meesho payment xlsx packed inside a zip", async () => {
    const { zipSync } = await import("fflate");
    const { parseSettlementFile } = await import("@/lib/settlements");
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["x"], ["Sub Order No", "Payment Date", "Final Settlement Amount"], [], ["1_1", "2026-11-02", "50"]]), "Order Payments");
    const zip = zipSync({ "pay.xlsx": new Uint8Array(XLSX.write(wb, { type: "array", bookType: "xlsx" })) });
    const p = parseSettlementFile(zip, "meesho.zip");
    expect(p?.platform).toBe("Meesho");
    expect(p?.lines[0]?.settlement).toBe(50);
  });
});
