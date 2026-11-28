import { inRange, istDate } from './dashboard-stats';
export function receivedInRange(r: { returned_at: string; restored_at?: string | null }, from: string, to: string) {
  return !r.restored_at && inRange(istDate(r.returned_at), from, to);
}
export function receiptTimestamp(day: string, now = new Date()) {
  const today = istDate(now.toISOString());
  const timestamp = Date.parse(`${day}T12:00:00+05:30`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(timestamp) || istDate(new Date(timestamp).toISOString()) !== day || !today || day > today) throw new Error('Choose a valid parcel received date, not a future date.');
  return day === today ? now.toISOString() : new Date(timestamp).toISOString();
}

export type ReceiptOrder = { id: string; sku: string | null; marketplace: string; day: string | null; parcels?: number };
export function receiptSkuStats(orders: ReceiptOrder[], returns: { order_id: string; returned_at: string; restored_at?: string | null }[], resolve: (sku: string) => string, from: string, to: string) {
  const received = new Map<string, number>();
  for (const r of returns) if (receivedInRange(r, from, to)) received.set(r.order_id, (received.get(r.order_id) ?? 0) + 1);
  const agg = new Map<string, Record<string, [number, number]>>();
  for (const order of orders) {
    const raw = order.sku?.trim();
    if (!raw) continue;
    // Duplicate orders: each tracking ID is a dispatched parcel and can be returned separately.
    const dispatched = inRange(order.day, from, to) ? order.parcels ?? 1 : 0;
    const returned = received.get(order.id) ?? 0;
    if (!dispatched && !returned) continue;
    const sku = resolve(raw);
    const platform = ['Meesho','Flipkart','Amazon'].find(p => p.toLowerCase() === order.marketplace.toLowerCase()) ?? 'Other';
    const row = agg.get(sku) ?? {};
    for (const key of ['All', platform]) {
      const counts = row[key] ?? [0, 0];
      counts[0] += dispatched; counts[1] += returned; row[key] = counts;
    }
    agg.set(sku, row);
  }
  return [...agg].map(([sku, r]) => ({ sku, r }));
}
/** Received ÷ dispatched for the period; null when nothing was dispatched. */
export function returnPercent(c?: [number, number]) {
  if (!c || !c[0]) return null;
  return Math.round((c[1] / c[0]) * 1000) / 10;
}
export function formatReturnPercent(c?: [number, number]) {
  if (!c) return '—';
  const p = returnPercent(c);
  return `${p === null ? '—' : `${p}%`} (${c[1]}/${c[0]})`;
}
