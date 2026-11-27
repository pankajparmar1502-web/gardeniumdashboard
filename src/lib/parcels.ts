// Duplicate orders: same order number, different tracking (AWB) = separate dispatched parcels.
// Each distinct AWB counts as one dispatched order; returns remove only their own parcel.
type Label = { order_number: string; awb: string };
type Ret = { order_id: string | null; awb?: string | null; restored_at?: string | null };
const norm = (v: string | null | undefined) => (v ?? "").replace(/\s+/g, "").toUpperCase();

export function parcelAwbMap(labels: Label[]) {
  const map = new Map<string, Set<string>>();
  for (const l of labels) {
    const awb = norm(l.awb);
    if (!awb) continue;
    const key = norm(l.order_number);
    (map.get(key) ?? map.set(key, new Set()).get(key)!).add(awb);
  }
  return map;
}

export function expandParcels<T extends { id: string; order_number: string; awb?: string | null }>(orders: T[], awbs: Map<string, Set<string>>, returns: Ret[] = []) {
  const byOrder = new Map<string, (string | null)[]>();
  for (const r of returns) if (!r.restored_at && r.order_id) (byOrder.get(r.order_id) ?? byOrder.set(r.order_id, []).get(r.order_id)!).push(norm(r.awb) || null);
  const out: (T & { parcel_awb: string | null; parcel_key: string })[] = [];
  for (const o of orders) {
    const own = norm(o.awb);
    const set = new Set<string>(own ? [own] : []);
    for (const a of awbs.get(norm(o.order_number)) ?? []) set.add(a);
    let list: (string | null)[] = set.size ? [...set] : [null];
    for (const ret of byOrder.get(o.id) ?? []) {
      const i = ret && list.includes(ret) ? list.indexOf(ret) : 0;
      if (list.length) list = list.filter((_, j) => j !== i);
    }
    for (const a of list) out.push({ ...o, awb: a ?? o.awb ?? null, parcel_awb: a, parcel_key: `${o.id}:${a ?? ""}` });
  }
  return out;
}
