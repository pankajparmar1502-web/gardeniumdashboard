import { useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ChevronDown, ChevronRight, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { dispatchMatrix } from "@/lib/dispatch-matrix";
import { groupDispatch, type DispatchOrder } from "@/lib/dispatch-report";

const dateLabel = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString("en-IN", { day: "2-digit", month: "short", timeZone: "UTC" });
const platformColor = (name: string) => /flipkart/i.test(name) ? "var(--dispatch-flipkart)" : /meesho/i.test(name) ? "var(--dispatch-meesho)" : "var(--dispatch-other)";

export function DispatchOverview({ rows }: { rows: DispatchOrder[] }) {
  const matrix = useMemo(() => dispatchMatrix(rows), [rows]);
  const [metric, setMetric] = useState<"orders" | "units">("orders");
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const selected = matrix.daily.find((day) => day.date === selectedDate);
  const breakdown = useMemo(() => groupDispatch(rows, "date").filter((group) => group.date === selectedDate), [rows, selectedDate]);
  const chart = matrix.daily.map((day) => Object.fromEntries([
    ["date", day.date], ...day.platforms.map((platform, index) => [`platform${index}`, platform[metric]]),
  ]));
  if (!matrix.daily.length) return <div className="border-y py-16 text-center text-sm text-muted-foreground">No dispatch orders for the selected folders and dates.</div>;

  return <div className="min-w-0 space-y-6">
    <section className="border-y py-4" aria-label="Daily dispatch trend">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h3 className="font-semibold">Daily dispatch trend</h3>
        <div className="flex gap-1" role="group" aria-label="Chart measure">
          <Button size="sm" variant={metric === "orders" ? "default" : "outline"} onClick={() => setMetric("orders")}>Orders</Button>
          <Button size="sm" variant={metric === "units" ? "default" : "outline"} onClick={() => setMetric("units")}>Units</Button>
        </div>
      </div>
      <div className="mb-4 flex flex-wrap gap-4 text-xs">
        {matrix.platforms.map((platform) => <span key={platform} className="flex items-center gap-2"><span className={`h-2.5 w-2.5 rounded-sm ${/flipkart/i.test(platform) ? "bg-dispatch-flipkart" : /meesho/i.test(platform) ? "bg-dispatch-meesho" : "bg-dispatch-other"}`} />{platform}</span>)}
      </div>
      <div className="overflow-x-auto">
        <div className={matrix.daily.length > 31 ? "h-72 min-w-[1100px]" : matrix.daily.length > 14 ? "h-72 min-w-[700px]" : "h-72 min-w-[300px]"}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chart} margin={{ top: 12, right: 16, left: 0, bottom: 8 }} accessibilityLayer>
              <CartesianGrid stroke="var(--border)" vertical={false} strokeDasharray="3 3" />
              <XAxis dataKey="date" tickFormatter={dateLabel} tick={{ fill: "var(--muted-foreground)", fontSize: 11 }} axisLine={false} tickLine={false} minTickGap={24} />
              <YAxis allowDecimals={false} tick={{ fill: "var(--muted-foreground)", fontSize: 11 }} axisLine={false} tickLine={false} width={46} />
              <Tooltip cursor={{ fill: "var(--muted)" }} content={({ active, label }) => {
                const day = matrix.daily.find((item) => item.date === label);
                if (!active || !day) return null;
                return <div className="rounded-md border bg-popover p-3 text-xs text-popover-foreground shadow-sm">
                  <div className="mb-2 font-semibold">{dateLabel(day.date)} · {day.date.slice(0, 4)}</div>
                  {day.platforms.filter((platform) => platform.orders > 0).map((platform) => <div key={platform.name} className="flex justify-between gap-5 py-1"><span>{platform.name}</span><span>{platform.orders} orders · {platform.units} units</span></div>)}
                  <div className="mt-2 border-t pt-2 font-semibold">Total {day.orders} orders · {day.units} units</div>
                </div>;
              }} />
              {matrix.platforms.map((platform, index) => <Bar key={platform} dataKey={`platform${index}`} name={platform} stackId="dispatch" fill={platformColor(platform)} maxBarSize={48} isAnimationActive={false} onClick={(_data, dayIndex) => { const day = matrix.daily[dayIndex]; if (day) { setSelectedDate(day.date); setDetailOpen(true); } }} />)}
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </section>

    <section aria-label="Daily dispatch summary">
      <h3 className="mb-3 font-semibold">Daily dispatch summary</h3>
      <div className="max-h-[560px] overflow-auto rounded-md border">
        <table className="w-full text-xs">
          <thead className="sticky top-0 z-10 bg-muted text-muted-foreground"><tr>
            {matrix.columns.map((column, index) => <th key={`${index}-${column}`} className={`min-w-24 px-3 py-3 ${index === 0 ? "sticky left-0 z-20 min-w-36 bg-muted text-left" : "text-right"}`}><span className="block max-w-40 whitespace-normal">{column}</span></th>)}
          </tr></thead>
          <tbody>{[...matrix.daily].reverse().map((day) => <tr key={day.date} className={day.date === selectedDate && detailOpen ? "border-b bg-accent" : "border-b hover:bg-muted/40"}>
            <td className="sticky left-0 bg-card px-2 py-2"><Button size="sm" variant="ghost" className="whitespace-nowrap" onClick={() => { setSelectedDate(day.date); setDetailOpen(day.date === selectedDate ? !detailOpen : true); }}>{day.date === selectedDate && detailOpen ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}{dateLabel(day.date)} {day.date.slice(0, 4)}</Button></td>
            {[...day.platforms.map((platform) => platform.orders), ...day.firms.map((firm) => firm.orders), day.orders, day.units].map((value, index) => <td key={index} className={`px-3 py-3 text-right font-mono ${index >= matrix.platforms.length + matrix.firms.length ? "bg-accent/40 font-semibold" : value ? "" : "text-muted-foreground"}`}>{value.toLocaleString("en-IN")}</td>)}
          </tr>)}</tbody>
          <tfoot className="bg-muted font-semibold"><tr><td className="sticky left-0 bg-muted px-3 py-3">Total</td>{matrix.columns.slice(1).map((_column, index) => <td key={index} className="px-3 py-3 text-right font-mono">{matrix.tableRows.reduce((sum, row) => sum + Number(row[index + 1] ?? 0), 0).toLocaleString("en-IN")}</td>)}</tr></tfoot>
        </table>
      </div>
    </section>

    {detailOpen && selected && <section className="border-t pt-4" aria-label="Selected date breakdown">
      <div className="mb-3 flex items-center justify-between gap-2"><h3 className="font-semibold">{dateLabel(selected.date)} {selected.date.slice(0, 4)} · {selected.orders} orders · {selected.units} units</h3><Button size="icon" variant="ghost" aria-label="Close date breakdown" onClick={() => setDetailOpen(false)}><X className="h-4 w-4" /></Button></div>
      <div className="overflow-x-auto"><table className="w-full text-sm"><thead className="border-b text-xs text-muted-foreground"><tr><th className="py-2 text-left">Company / Firm</th><th className="text-left">Platform</th><th className="text-right">Orders</th><th className="text-right">Units</th></tr></thead><tbody>{breakdown.map((group) => <tr key={JSON.stringify([group.firm, group.gstin, group.platform])} className="border-b"><td className="py-3 pr-4">{group.firm}</td><td className="pr-4">{group.platform}</td><td className="text-right font-mono">{group.orders}</td><td className="text-right font-mono">{group.units}</td></tr>)}</tbody></table></div>
    </section>}
  </div>;
}