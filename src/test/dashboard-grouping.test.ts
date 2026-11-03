import { describe, expect, it } from "vitest";
import { groupRelated } from "@/lib/dashboard-stats";

describe("review list keeps same customer/address orders together", () => {
  it("places orders of one address next to each other even when another order scores between them", () => {
    const rows = [
      { id: "a1", address_norm: "12 gandhi road", pincode: "380001", risk_score: 90 },
      { id: "x", address_norm: "5 nehru nagar", pincode: "395001", risk_score: 80 },
      { id: "a2", address_norm: "12 gandhi road", pincode: "380001", risk_score: 40 },
    ];
    const flat = groupRelated(rows).flat().map((g) => g.row.id);
    expect(flat).toEqual(["a1", "a2", "x"]);
  });
  it("groups same customer name + pincode when address is missing", () => {
    const rows = [
      { id: "1", customer_name: "Ramesh Patel", pincode: "380001", risk_score: 50 },
      { id: "2", customer_name: "Suresh", pincode: "380001", risk_score: 60 },
      { id: "3", customer_name: "ramesh  patel", pincode: "380001", risk_score: 30 },
    ];
    const groups = groupRelated(rows);
    expect(groups[0]!.map((g) => g.row.id)).toEqual(["1", "3"]);
  });
});
