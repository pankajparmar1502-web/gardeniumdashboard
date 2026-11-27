import { describe, it, expect } from "vitest";
import { expandParcels, parcelAwbMap } from "@/lib/parcels";

const labels = [{ order_number: "A1", awb: "X1" }, { order_number: "A1", awb: "X2" }, { order_number: "B1", awb: "Y1" }];
const orders = [{ id: "a", order_number: "A1", awb: "X1" }, { id: "b", order_number: "B1", awb: "Y1" }];

describe("duplicate parcels", () => {
  it("counts one order per distinct tracking ID", () => {
    expect(expandParcels(orders, parcelAwbMap(labels))).toHaveLength(3);
  });
  it("a return removes only its own parcel", () => {
    const rows = expandParcels(orders, parcelAwbMap(labels), [{ order_id: "a", awb: "X2" }]);
    expect(rows.filter((r) => r.id === "a").map((r) => r.parcel_awb)).toEqual(["X1"]);
  });
  it("both duplicate parcels can be returned", () => {
    expect(expandParcels(orders, parcelAwbMap(labels), [{ order_id: "a", awb: "X1" }, { order_id: "a", awb: "X2" }]).filter((r) => r.id === "a")).toHaveLength(0);
  });
  it("restored returns count as dispatched again", () => {
    expect(expandParcels(orders, parcelAwbMap(labels), [{ order_id: "a", awb: "X1", restored_at: "2026-01-01" }])).toHaveLength(3);
  });
});
