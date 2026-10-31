import { describe, it, expect } from "vitest";
import { TEAM, waNumber, whatsappLink } from "@/lib/tasks";

describe("tasks", () => {
  it("has the 8 team members", () => {
    expect([...TEAM]).toEqual(["Meghana", "Badal", "Naitry", "Komal", "Ganpat", "Shakil", "Pritesh", "Tisha"]);
  });
  it("normalises mobile numbers", () => {
    expect(waNumber("98765 43210")).toBe("919876543210");
    expect(waNumber("+91 98765-43210")).toBe("919876543210");
    expect(waNumber("12345")).toBeNull();
  });
  it("builds no link without valid phone", () => {
    expect(whatsappLink("", { assigned_to: "Komal", title: "x", priority: "Normal", due_date: null, notes: "" })).toBeNull();
    expect(whatsappLink("9876543210", { assigned_to: "Komal", title: "Pack", priority: "Urgent", due_date: null, notes: "" })).toContain("wa.me/919876543210");
  });
});
