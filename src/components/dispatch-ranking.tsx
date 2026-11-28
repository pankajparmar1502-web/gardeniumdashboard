import { useMemo, useState } from "react";
import { Bar, BarChart, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { inr } from "@/lib/finance";

export type RankingRow = { name: string; orders: number; qty: number; amount: number };
type Metric = "orders" | "qty" | "amount";
const metricLabel: Record<Metric, string> = { orders: "Orders", qty: "Units", amount: "Amount" };

export function DispatchRanking({ title, subtitle, rows, color = "var(--primary)", empty = "No data for the selected dates." }: {
  title: string; subtitle?: string; rows: RankingRow[]; color?: string; empty?: string;
}) {
  const [metric, setMetric] = useState<Metric>("orders");
  const top = useMemo(() => rows.slice(0, 10), [rows]);
  const max = Math.max(1, ...top.map((r) => r[metric]));
  const chart = useMemo(() => top.map((r) => ({ ...r, label: r.name.length > 22 ? `${r.name.slice(0, 22)}…` : r.name })), [top]);
  return <section className="rounded-lg border bg-card p-4" aria-label={title}>
    <div className="mb-1 flex flex-wrap items-center justify-between gap-3">
      <div>
        <h3 className="text-sm font-semibold">{title}</h3>
        {subtitle && <p className="text-xs text-muted-foreground">{subtitle}</p>}
      </div>
      <div className="flex gap-1" role="group" aria-label={`${title} measure`}>
        {(["orders", "qty", "amount"] as Metric[]).map((m) => <button key={m} type="button" className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${metric === m ? "bg-primary text-primary-foreground" : "border text-muted-foreground hover:bg-muted"}`} onClick={() => setMetric(m)}>{metricLabel[m]}</button>)}
      </div>
    </div>
    {!top.length ? <div className="py-10 text-center text-sm text-muted-foreground">{empty}</div> : <>
      <div className="my-3 h-64">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={chart} layout="vertical" margin={{ top: 4, right: 16, left: 0, bottom: 4 }} accessibilityLayer>
            <XAxis type="number" allowDecimals={false} tick={{ fill: "var(--muted-foreground)", fontSize: 10 }} axisLine={false} tickLine={false} />
            <YAxis type="category" dataKey="label" width={130} tick={{ fill: "var(--foreground)", fontSize: 10 }} axisLine={false} tickLine={false} />
            <Tooltip cursor={{ fill: "var(--muted)" }} content={({ active, payload }) => {
              const r = payload?.[0]?.payload as RankingRow & { label: string } | undefined;
              if (!active || !r) return null;
              return <div className="max-w-64 rounded-md border bg-popover p-3 text-xs text-popover-foreground shadow-sm"><div className="mb-1 font-semibold break-words">{r.name}</div><div className="flex justify-between gap-4"><span>Orders</span><span className="font-mono">{r.orders.toLocaleString("en-IN")}</span></div><div className="flex justify-between gap-4"><span>Units</span><span className="font-mono">{r.qty.toLocaleString("en-IN")}</span></div><div className="flex justify-between gap-4"><span>Amount</span><span className="font-mono">{inr(r.amount)}</span></div></div>;
            }} />
            <Bar dataKey={metric} radius={[0, 4, 4, 0]} maxBarSize={22} isAnimationActive={false}>
              {chart.map((_, i) => <Cell key={i} fill={color} fillOpacity={1 - i * 0.06} />)}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      <ol className="divide-y border-t">
        {top.map((r, i) => <li key={r.name} className="flex items-center gap-3 py-2 text-sm">
          <span className="w-5 shrink-0 text-center font-mono text-xs text-muted-foreground">{i + 1}</span>
          <span className="min-w-0 flex-1 truncate font-medium">{r.name}</span>
          <span className="h-1.5 w-24 shrink-0 overflow-hidden rounded-full bg-muted"><span className="block h-full rounded-full" style={{ width: `${(r[metric] / max) * 100}%`, background: color }} /></span>
          <span className="w-28 shrink-0 whitespace-nowrap text-right font-mono text-xs">{metric === "amount" ? inr(r.amount) : r[metric].toLocaleString("en-IN")}</span>
        </li>)}
      </ol>
    </>}
  </section>;
}
