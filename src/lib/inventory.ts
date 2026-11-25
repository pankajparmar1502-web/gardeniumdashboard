import { z } from "zod";

export type InvUnit = "kg" | "litre" | "pcs" | "box";
export type InvItem = { id: string; name: string; unit: InvUnit; bag_size: number | null; low_stock: number; tracking_from: string };
export type InvLink = { sku: string; item_id: string; qty_per_unit: number };
export type InvMovement = { item_id: string; qty: number; kind: "purchase" | "adjust" | "damage"; movement_date: string };
/** One dispatched order line already mapped to its Master SKU. returnedOn = date the RTO/customer return was recorded. */
export type InvUsage = { sku: string; quantity: number; date: string | null; excluded: boolean; returnCondition: string | null; returnedOn: string | null };

export const DAMAGED_RETURN = ["Damaged", "Missing parts"];

export const itemSchema = z.object({
  name: z.string().trim().min(1).max(100),
  unit: z.enum(["kg", "litre", "pcs", "box"]),
  bag_size: z.number().positive().max(100000).nullable(),
  low_stock: z.number().min(0).max(1000000),
  tracking_from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});
export const movementSchema = z.object({
  item_id: z.string().uuid(), qty: z.number().refine(n => n !== 0 && Math.abs(n) <= 1000000),
  kind: z.enum(["purchase", "adjust", "damage"]), movement_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  note: z.string().trim().max(300).nullable(),
});

/** Whether a dispatched line consumed stock: cancelled orders and resellable returns give stock back; damaged returns stay consumed. */
export function consumes(u: InvUsage) {
  if (u.excluded) return false;
  if (u.returnCondition === null) return true;
  return DAMAGED_RETURN.includes(u.returnCondition);
}

export type StockRow = InvItem & { added: number; damaged: number; used: number; restocked: number; stock: number; bags: number | null; low: boolean };

export function computeStock(items: InvItem[], links: InvLink[], moves: InvMovement[], usage: InvUsage[]): StockRow[] {
  const linkBySku = new Map<string, InvLink[]>();
  for (const l of links) linkBySku.set(l.sku, [...(linkBySku.get(l.sku) ?? []), l]);
  const itemById = new Map(items.map(i => [i.id, i]));
  const used = new Map<string, number>();
  const restocked = new Map<string, number>();
  for (const u of usage) {
    if (u.excluded) continue;
    // A Master SKU may consume several stock items (combos); each one moves independently.
    for (const l of linkBySku.get(u.sku) ?? []) {
    const it = itemById.get(l.item_id);
    if (!it) continue;
    const qty = l.qty_per_unit * (u.quantity || 1);
    // Keep dispatch debit and physical receipt credit as distinct dated events.
    if (u.date && u.date >= it.tracking_from)
      used.set(it.id, (used.get(it.id) ?? 0) + qty);
    if (u.returnCondition !== null && !DAMAGED_RETURN.includes(u.returnCondition) && u.returnedOn && u.returnedOn >= it.tracking_from)
      restocked.set(it.id, (restocked.get(it.id) ?? 0) + qty);
    }
  }
  return items.map(it => {
    const mine = moves.filter(m => m.item_id === it.id);
    const added = mine.filter(m => m.kind !== "damage").reduce((s, m) => s + m.qty, 0);
    const damaged = mine.filter(m => m.kind === "damage").reduce((s, m) => s + Math.abs(m.qty), 0);
    const u = Math.round((used.get(it.id) ?? 0) * 1000) / 1000;
    const r = Math.round((restocked.get(it.id) ?? 0) * 1000) / 1000;
    const stock = Math.round((added - damaged - u + r) * 1000) / 1000;
    return { ...it, added, damaged, used: u, restocked: r, stock, bags: it.bag_size ? Math.round(stock / it.bag_size * 10) / 10 : null, low: stock <= it.low_stock };
  });
}
