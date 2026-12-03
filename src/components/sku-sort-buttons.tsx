import { Button } from "@/components/ui/button";
import type { SkuSort } from "@/lib/sku-sort";

/** Orders high/low buttons, plus the table's own value (average, units, returns) when valueLabel is given. */
export function SkuSortButtons({ value, onChange, valueLabel }: { value: SkuSort; onChange: (sort: SkuSort) => void; valueLabel?: string }) {
  const options: [SkuSort, string][] = [["orders-high", "Orders: High → Low"], ["orders-low", "Orders: Low → High"], ...(valueLabel ? [["value-high", `${valueLabel}: High → Low`], ["value-low", `${valueLabel}: Low → High`]] as [SkuSort, string][] : [])];
  return <div role="group" aria-label="Sort" className="flex flex-wrap items-center gap-2"><span className="text-xs text-muted-foreground">Sort</span>{options.map(([k, label]) => <Button key={k} size="sm" aria-pressed={value === k} variant={value === k ? "default" : "outline"} onClick={() => onChange(k)}>{label}</Button>)}</div>;
}
