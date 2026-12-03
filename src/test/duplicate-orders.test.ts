import { describe, expect, it } from "vitest";
import { duplicateGroups, type ParcelLabel } from "@/lib/duplicate-orders";

const label = (id: string, order_number: string, awb: string, firm: string): ParcelLabel => ({ id, source_file_id: id, order_number, awb, firm, platform: "Flipkart", sku: "SKU", customer_name: "Customer", page_number: 1, drive_path: "2026 / NOVEMBER / 11-11-2026 / flipkart / labels.pdf" });
const rows = [
  label("1", "OD439108930598721100", "FMPP4453149331", "Baghban Mart"),
  label("2", "OD439108930598721100", "FMPP4453149382", "Vrikshaaa"),
  label("3", "OD438933630683631100", "FMPC6744662052", "Baghban Mart"),
  label("4", "OD438933630683631100", "FMPC6744726748", "Baghban Mart"),
];
describe("duplicate parcel labels", () => {
  it("shows today's two duplicate order groups and all four tracking IDs", () => {
    const groups = duplicateGroups(rows, "2026-11-11", "2026-11-11");
    expect(groups).toHaveLength(2);
    expect(groups.flat().map((row) => row.awb)).toEqual(["FMPP4453149331", "FMPP4453149382", "FMPC6744662052", "FMPC6744726748"]);
  });
  it("does not mark reimporting the same tracking ID as another parcel", () => {
    expect(duplicateGroups([rows[0] as ParcelLabel, { ...rows[0] as ParcelLabel, id: "replay", awb: " FMPP4453149331 " }], "2026-11-11", "2026-11-11")).toHaveLength(0);
  });
  it("excludes duplicate groups outside selected dispatch dates", () => {
    expect(duplicateGroups(rows, "2026-11-10", "2026-11-10")).toHaveLength(0);
  });
});
import { duplicateRiskResolver } from "@/lib/duplicate-orders";
import { ticketRiskResolver } from "@/lib/suspicious-tickets";
describe("duplicate orders are high risk", () => {
  const groups = duplicateGroups(rows, "2026-11-11", "2026-11-11");
  const order = (order_number: string) => ({ order_number, firm: "Baghban Mart", marketplace: "Flipkart", risk_level: "GREEN" as string | null });
  it("puts a duplicate order in high risk and leaves other orders alone", () => {
    expect(duplicateRiskResolver(groups)(order("OD439108930598721100")).risk_level).toBe("RED");
    expect(duplicateRiskResolver(groups)(order("OD000000000000000001")).risk_level).toBe("GREEN");
  });
  it("moves a duplicate order back to normal once its ticket is raised", () => {
    const flagged = duplicateRiskResolver(groups)(order("OD439108930598721100"));
    expect(ticketRiskResolver([{ order_number: "OD439108930598721100", seller: "Baghban Mart", platform: "Flipkart" }])(flagged).risk_level).toBe("GREEN");
  });
});
