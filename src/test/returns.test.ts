import { describe, expect, it } from "vitest";
import { activeOrderIds, returnInput, splitReturnRefs, unmatchedReturnRefs } from "@/lib/returns";

describe("parcel return rules", () => {
  it("accepts only RTO and CUSTOMER_RETURN categories", () => {
    for (const return_type of ["RTO", "CUSTOMER_RETURN"]) expect(returnInput.parse({ refs: ["AWB1"], return_type, reason: "Missing" }).return_type).toBe(return_type);
    expect(returnInput.safeParse({ return_type: "CANCELLED", reason: "Other" }).success).toBe(false);
  });
  it("offers Missing and Used product reasons and drops old ones", () => {
    expect(returnInput.parse({ refs: ["A"], return_type: "RTO", reason: "Used product" }).reason).toBe("Used product");
    expect(returnInput.parse({ refs: ["A"], return_type: "RTO", reason: "Missing" }).reason).toBe("Missing");
    expect(returnInput.safeParse({ refs: ["A"], return_type: "RTO", reason: "Other" }).success).toBe(false);
  });
  it("deduplicates barcode and comma separated references", () => {
    expect(splitReturnRefs("AWB1\nORDER2,AWB1;ORDER2")).toEqual(["AWB1", "ORDER2"]);
  });
  it("counts unmatched references not matched rows when AWB and order both identify one parcel", () => {
    expect(unmatchedReturnRefs(["AWB1", "ORDER1", "MISSING", "MISSING"], [{ order_number: "ORDER1", awb: "AWB1" }])).toEqual(["MISSING"]);
  });
  it("removes RTO and customer returns from dispatch while restored returns rejoin", () => {
    const blocked = activeOrderIds([{ order_id: "cancel" }], [{ order_id: "rto", restored_at: null }, { order_id: "customer", restored_at: null }, { order_id: "restored", restored_at: "2026-10-22" }]);
    expect(["cancel", "rto", "customer", "restored", "active"].filter((id) => !blocked.has(id))).toEqual(["restored", "active"]);
  });
});