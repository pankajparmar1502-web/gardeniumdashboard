import { dispatchDate } from "./dispatch-report";
import { firmOf, firmForGstin } from "./firms";
import { sellerGstin, type ParsedOrder } from "./parser";

export type ParcelLabel = {
  id: string; source_file_id: string; order_number: string; awb: string;
  platform: string; firm: string | null; sku: string | null;
  customer_name: string | null; page_number: number; drive_path: string | null;
};
const normalized = (value: string) => value.replace(/\s+/g, "").toUpperCase();

export function duplicateGroups(labels: ParcelLabel[], from: string, to: string) {
  const groups = new Map<string, Map<string, ParcelLabel>>();
  for (const label of labels) {
    const day = dispatchDate({ id: label.id, order_number: label.order_number, drive_path: label.drive_path });
    if (!day || day < from || day > to || !label.awb.trim()) continue;
    const key = JSON.stringify([day, normalized(label.platform), normalized(label.order_number)]);
    const parcels = groups.get(key) ?? new Map<string, ParcelLabel>();
    parcels.set(normalized(label.awb), label);
    groups.set(key, parcels);
  }
  return [...groups.values()].filter((group) => group.size > 1).map((group) => [...group.values()]);
}

/** An order sent as several parcels is HIGH RISK - MANUAL REVIEW on the dashboard until staff raise its ticket. */
export function duplicateRiskResolver(groups: ParcelLabel[][]) {
  const numbers = new Set(groups.flatMap((group) => group[0] ? [normalized(group[0].order_number)] : []));
  return <T extends { order_number: string; risk_level: string | null }>(order: T): T & { duplicate?: true } =>
    numbers.has(normalized(order.order_number)) ? { ...order, risk_level: "RED", duplicate: true } : order;
}

export function parcelLabels(orders: ParsedOrder[], sourceId: string, path: string | null) {
  return orders.filter((order) => order.awb?.trim()).map((order) => ({
    source_file_id: sourceId, order_number: order.order_number,
    awb: normalized(order.awb ?? ""), platform: order.marketplace,
    firm: firmForGstin(sellerGstin(order.raw_pdf_text)) ?? firmOf(order.raw_pdf_text),
    sku: order.sku, customer_name: order.customer_name,
    page_number: order.page_number, drive_path: path,
  }));
}