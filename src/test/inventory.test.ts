import { describe, it, expect } from "vitest";
import { computeStock, itemSchema, type InvItem } from "@/lib/inventory";
const leca: InvItem = { id: "a", name: "Leca", unit: "kg", bag_size: 11.5, low_stock: 23, tracking_from: "2026-11-18" };
const links = [{ sku: "L09", item_id: "a", qty_per_unit: 0.9 }, { sku: "L45", item_id: "a", qty_per_unit: 4.5 }];
const moves = [{ item_id: "a", qty: 115, kind: "purchase" as const, movement_date: "2026-11-18" }];
const u = (sku: string, quantity: number, extra = {}) => ({ sku, quantity, date: "2026-11-18", excluded: false, returnCondition: null, returnedOn: null, ...extra });
describe("inventory", () => {
  it('credits stock on receipt, not dispatch day, for orders within tracking', () => {
    const pending = computeStock([leca], links, moves, [u('L45', 1, { returnCondition: 'Intact / Resellable' })])[0];
    const received = computeStock([leca], links, moves, [u('L45', 1, { returnCondition: 'Intact / Resellable', returnedOn: '2026-11-21' })])[0];
    expect(pending?.stock).toBe(110.5);
    expect(pending?.restocked).toBe(0);
    expect(received?.stock).toBe(115);
    expect(received?.used).toBe(4.5);
    expect(received?.restocked).toBe(4.5);
  });
  it('does not credit stock when receipt predates tracking or order is excluded', () => {
    expect(computeStock([leca], links, moves, [u('L45', 1, { returnCondition: 'Intact / Resellable', returnedOn: '2026-11-17' })])[0]?.stock).toBe(110.5);
    expect(computeStock([leca], links, moves, [u('L45', 1, { excluded: true, returnCondition: 'Intact / Resellable', returnedOn: '2026-11-21' })])[0]?.stock).toBe(115);
  });
  it("deducts 10x0.9 + 2x4.5 = 18 kg from 115", () => {
    const r = computeStock([leca], links, moves, [u("L09", 10), u("L45", 2)])[0]!;
    expect(r.stock).toBe(97); expect(r.bags).toBe(8.4);
  });
  it("cancelled and resellable returns restock; damaged returns stay consumed", () => {
    const r = computeStock([leca], links, moves, [u("L45", 1, { excluded: true }), u("L45", 1, { returnCondition: "Intact / Resellable", returnedOn: "2026-11-18" }), u("L45", 1, { returnCondition: "Damaged" })])[0];
    expect(r?.restocked).toBe(4.5);
    if (!r) throw new Error('Stock row missing');
    expect(r.stock).toBe(110.5);
  });
  it("ignores orders before tracking start", () => {
    const r = computeStock([leca], links, moves, [u("L45", 2, { date: "2026-11-17" })])[0]!;
    expect(r.stock).toBe(115);
  });
  it("restocks a resellable return of a pre-tracking order when the return arrives after tracking start", () => {
    const r = computeStock([leca], links, moves, [u("L45", 1, { date: "2026-11-10", returnCondition: "Intact / Resellable", returnedOn: "2026-11-18" })])[0]!;
    expect(r.restocked).toBe(4.5); expect(r.stock).toBe(119.5);
  });
  it("does not restock damaged returns or returns recorded before tracking start", () => {
    const r = computeStock([leca], links, moves, [
      u("L45", 1, { date: "2026-11-10", returnCondition: "Damaged", returnedOn: "2026-11-18" }),
      u("L45", 1, { date: "2026-11-10", returnCondition: "Intact / Resellable", returnedOn: "2026-11-15" }),
    ])[0]!;
    expect(r.restocked).toBe(0); expect(r.stock).toBe(115);
  });
  it("accepts litre and box units, rejects anything else", () => {
    expect(itemSchema.safeParse({ name: "Nutrient", unit: "litre", bag_size: 20, low_stock: 5, tracking_from: "2026-11-18" }).success).toBe(true);
    expect(itemSchema.safeParse({ name: "Pot 5 inch", unit: "box", bag_size: 12, low_stock: 2, tracking_from: "2026-11-18" }).success).toBe(true);
    expect(itemSchema.safeParse({ name: "Sack", unit: "ton", bag_size: null, low_stock: 0, tracking_from: "2026-11-18" }).success).toBe(false);
  });
  it("box item counts cartons and alerts low stock in boxes", () => {
    const pot: InvItem = { id: "b", name: "Pot 5 inch", unit: "box", bag_size: 12, low_stock: 2, tracking_from: "2026-11-18" };
    const r = computeStock([pot], [{ sku: "P5", item_id: "b", qty_per_unit: 1 }], [{ item_id: "b", qty: 48, kind: "purchase", movement_date: "2026-11-18" }], [u("P5", 40)])[0]!;
    expect(r.stock).toBe(8); expect(r.bags).toBe(0.7); expect(r.low).toBe(false);
    const alert: InvItem = { ...pot, low_stock: 10 };
    expect(computeStock([alert], [{ sku: "P5", item_id: "b", qty_per_unit: 1 }], [{ item_id: "b", qty: 48, kind: "purchase", movement_date: "2026-11-18" }], [u("P5", 40)])[0]!.low).toBe(true);
  });
});
