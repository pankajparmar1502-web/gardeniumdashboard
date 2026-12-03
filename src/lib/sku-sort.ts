/** Shared SKU-table ordering: by number of orders or by the table's own value (average, units, return %). */
export type SkuSort = 'orders-high' | 'orders-low' | 'value-high' | 'value-low' | 'amount-high' | 'amount-low';
export function sortSkuRows<T>(rows: T[], sort: SkuSort, orders: (row: T) => number, value: (row: T) => number, name: (row: T) => string, amount: (row: T) => number = value): T[] {
  const pick = sort.startsWith('orders') ? orders : sort.startsWith('amount') ? amount : value;
  const dir = sort.endsWith('high') ? -1 : 1;
  return [...rows].sort((a, b) => dir * (pick(a) - pick(b)) || name(a).localeCompare(name(b)));
}
