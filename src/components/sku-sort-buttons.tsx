import { Button } from "@/components/ui/button";
import type { SkuSort } from "@/lib/sku-sort";

/** Orders high/low buttons, plus the table's own value (average, units, returns) when valueLabel is given. */
export function SkuSortButtons({ value, onChange, valueLabel, amountLabel, ordersLabel = "Orders", showOrders = true }: { value: SkuSort; onChange: (sort: SkuSort) => void; valueLabel?: string; amountLabel?: string; ordersLabel?: string; showOrders?: boolean }) {
  const options: [SkuSort, string][] = [];
  if (showOrders) options.push(["orders-high", `${ordersLabel}: High → Low`], ["orders-low", `${ordersLabel}: Low → High`]);
  if (valueLabel) options.push(["value-high", `${valueLabel}: High → Low`], ["value-low", `${valueLabel}: Low → High`]);
  if (amountLabel) options.push(["amount-high", `${amountLabel}: High → Low`], ["amount-low", `${amountLabel}: Low → High`]);
  return <div role="group" aria-label="Sort" className="flex flex-wrap items-center gap-2"><span className="text-xs text-muted-foreground">Sort</span>{options.map(([k, label]) => <Button key={k} size="sm" aria-pressed={value === k} variant={value === k ? "default" : "outline"} onClick={() => onChange(k)}>{label}</Button>)}</div>;
}
