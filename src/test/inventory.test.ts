import { describe, it, expect } from "vitest";
import { computeStock, type InvItem } from "@/lib/inventory";
const leca: InvItem = { id: "a", name: "Leca", unit: "kg", bag_size: 11.5, low_stock: 23, tracking_from: "2026-11-18" };
const links = [{ sku: "L09", item_id: "a", qty_per_unit: 0.9 }, { sku: "L45", item_id: "a", qty_per_unit: 4.5 }];
const moves = [{ item_id: "a", qty: 115, kind: "purchase" as const, movement_date: "2026-11-18" }];
const u = (sku: string, quantity: number, extra = {}) => ({ sku, quantity, date: "2026-11-18", excluded: false, returnCondition: null, ...extra });
describe("inventory", () => {
  it("deducts 10x0.9 + 2x4.5 = 18 kg from 115", () => {
    const r = computeStock([leca], links, moves, [u("L09", 10), u("L45", 2)])[0]!;
    expect(r.stock).toBe(97); expect(r.bags).toBe(8.4);
  });
  it("cancelled and resellable returns restock; damaged returns stay consumed", () => {
    const r = computeStock([leca], links, moves, [u("L45", 1, { excluded: true }), u("L45", 1, { returnCondition: "Intact / Resellable" }), u("L45", 1, { returnCondition: "Damaged" })])[0]!;
    expect(r.stock).toBe(110.5);
  });
  it("ignores orders before tracking start", () => {
    const r = computeStock([leca], links, moves, [u("L45", 2, { date: "2026-11-17" })])[0]!;
    expect(r.stock).toBe(115);
  });
});
