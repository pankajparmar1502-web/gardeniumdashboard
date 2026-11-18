import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { RefreshCw, Copy } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ATT_STATUSES, istDate, salaryFor } from "@/lib/attendance";

export const Route = createFileRoute("/_authenticated/attendance")({
  component: AttendancePage,
  head: () => ({ meta: [{ title: "Staff Attendance & Salary — Dispatch Desk" }, { name: "description", content: "Daily staff punch in/out, manual attendance and monthly salary." }, { property: "og:title", content: "Staff Attendance & Salary" }, { property: "og:description", content: "Staff attendance and salary management." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
});

type Member = { name: string; pin: string | null; salary_type: string; salary_rate: number };
type Att = { id: string; staff_name: string; work_date: string; status: string; in_at: string | null; out_at: string | null; in_distance_m: number | null; out_distance_m: number | null; note: string | null };
const t = (s: string | null) => s ? new Date(s).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" }) : "—";
const hrs = (a: Att) => a.in_at && a.out_at ? ((+new Date(a.out_at) - +new Date(a.in_at)) / 3600000).toFixed(1) + " h" : "—";

function AttendancePage() {
  const qc = useQueryClient();
  const members = useQuery({ queryKey: ["team_members_full"], queryFn: async () => { const { data, error } = await supabase.from("team_members").select("name, pin, salary_type, salary_rate").order("name"); if (error) throw error; return data as Member[]; } });
  const [day, setDay] = useState(istDate());
  const [month, setMonth] = useState(istDate().slice(0, 7));
  const daily = useQuery({ queryKey: ["att", day], queryFn: async () => { const { data, error } = await supabase.from("staff_attendance").select("*").eq("work_date", day); if (error) throw error; return data as Att[]; } });
  const [y = 2026, mo = 1] = month.split("-").map(Number); const dim = new Date(y, mo, 0).getDate();
  const monthly = useQuery({ queryKey: ["att-m", month], queryFn: async () => { const { data, error } = await supabase.from("staff_attendance").select("staff_name, status").gte("work_date", `${month}-01`).lte("work_date", `${month}-${dim}`); if (error) throw error; return data as { staff_name: string; status: string }[]; } });
  const refresh = () => { qc.invalidateQueries({ queryKey: ["att"] }); qc.invalidateQueries({ queryKey: ["att-m"] }); qc.invalidateQueries({ queryKey: ["team_members_full"] }); };

  async function setStatus(name: string, status: string) {
    const { error } = await supabase.from("staff_attendance").upsert({ staff_name: name, work_date: day, status, manual: true }, { onConflict: "staff_name,work_date" });
    if (error) toast.error(error.message); else { toast.success(`${name}: ${status}`); refresh(); }
  }
  async function saveMember(m: Member, patch: Partial<Member>) {
    if (patch.pin !== undefined && !/^\d{4}$/.test(patch.pin ?? "")) { toast.error("PIN 4 digit ka hona chahiye"); return; }
    const { error } = await supabase.from("team_members").update(patch).eq("name", m.name);
    if (error) toast.error(error.message); else { toast.success("Saved"); refresh(); }
  }
  const punchUrl = typeof window !== "undefined" ? `${window.location.origin}/punch` : "/punch";

  return <div className="space-y-5">
    <PageHeader title="Staff Attendance" subtitle="Punch in/out, haaziri aur salary" actions={<Button variant="outline" onClick={() => { navigator.clipboard.writeText(punchUrl); toast.success("Punch link copied"); }}><Copy className="mr-1 h-4 w-4" />Copy staff punch link</Button>} />
    <Tabs defaultValue="daily">
      <TabsList><TabsTrigger value="daily">Daily</TabsTrigger><TabsTrigger value="salary">Salary</TabsTrigger><TabsTrigger value="staff">Staff & PIN</TabsTrigger></TabsList>
      <TabsContent value="daily" className="space-y-3">
        <div className="flex gap-2"><Input type="date" className="w-44" value={day} onChange={(e) => setDay(e.target.value)} /><Button variant="outline" size="icon" aria-label="Refresh" onClick={refresh}><RefreshCw className="h-4 w-4" /></Button></div>
        <div className="overflow-x-auto rounded-lg border"><table className="w-full text-sm"><thead className="bg-muted/50 text-left"><tr><th className="p-2">Staff</th><th className="p-2">In</th><th className="p-2">Out</th><th className="p-2">Hours</th><th className="p-2">Distance</th><th className="p-2">Status</th></tr></thead>
          <tbody>{(members.data ?? []).map((m) => { const a = daily.data?.find((x) => x.staff_name === m.name); return <tr key={m.name} className="border-t">
            <td className="p-2 font-medium">{m.name}</td><td className="p-2">{t(a?.in_at ?? null)}</td><td className="p-2">{t(a?.out_at ?? null)}</td><td className="p-2">{a ? hrs(a) : "—"}</td>
            <td className="p-2 text-muted-foreground">{a?.in_distance_m != null ? `${a.in_distance_m}m` : "—"}{a?.out_distance_m != null ? ` / ${a.out_distance_m}m` : ""}</td>
            <td className="p-2"><Select value={a?.status ?? ""} onValueChange={(v) => setStatus(m.name, v)}><SelectTrigger className="w-32" aria-label={`${m.name} status`}><SelectValue placeholder="Not marked" /></SelectTrigger><SelectContent>{ATT_STATUSES.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent></Select></td>
          </tr>; })}</tbody></table></div>
      </TabsContent>
      <TabsContent value="salary" className="space-y-3">
        <Input type="month" className="w-44" value={month} onChange={(e) => setMonth(e.target.value)} />
        <div className="overflow-x-auto rounded-lg border"><table className="w-full text-sm"><thead className="bg-muted/50 text-left"><tr><th className="p-2">Staff</th><th className="p-2">Present</th><th className="p-2">Half day</th><th className="p-2">Absent/Leave</th><th className="p-2">Payable days</th><th className="p-2">Rate</th><th className="p-2 text-right">Salary</th></tr></thead>
          <tbody>{(members.data ?? []).map((m) => { const st = (monthly.data ?? []).filter((r) => r.staff_name === m.name).map((r) => r.status); const s = salaryFor(st, m.salary_type, Number(m.salary_rate), dim); return <tr key={m.name} className="border-t">
            <td className="p-2 font-medium">{m.name}</td><td className="p-2">{st.filter((x) => x === "Present").length}</td><td className="p-2">{st.filter((x) => x === "Half Day").length}</td><td className="p-2">{st.filter((x) => x === "Absent" || x === "Leave").length}</td><td className="p-2">{s.days}</td>
            <td className="p-2 text-muted-foreground">₹{Number(m.salary_rate).toLocaleString("en-IN")}/{m.salary_type === "daily" ? "day" : "month"}</td><td className="p-2 text-right font-semibold">₹{s.amount.toLocaleString("en-IN")}</td></tr>; })}</tbody></table></div>
        <p className="text-xs text-muted-foreground">Monthly salary = rate ÷ {dim} din × payable days. Half day = 0.5 din.</p>
      </TabsContent>
      <TabsContent value="staff">
        <div className="overflow-x-auto rounded-lg border"><table className="w-full text-sm"><thead className="bg-muted/50 text-left"><tr><th className="p-2">Staff</th><th className="p-2">PIN</th><th className="p-2">Salary type</th><th className="p-2">Rate (₹)</th></tr></thead>
          <tbody>{(members.data ?? []).map((m) => <tr key={m.name} className="border-t">
            <td className="p-2 font-medium">{m.name}</td>
            <td className="p-2"><Input className="w-24" inputMode="numeric" maxLength={4} defaultValue={m.pin ?? ""} onBlur={(e) => e.target.value !== (m.pin ?? "") && saveMember(m, { pin: e.target.value })} /></td>
            <td className="p-2"><Select value={m.salary_type} onValueChange={(v) => saveMember(m, { salary_type: v })}><SelectTrigger className="w-32"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="monthly">Monthly</SelectItem><SelectItem value="daily">Daily</SelectItem></SelectContent></Select></td>
            <td className="p-2"><Input className="w-28" type="number" min={0} defaultValue={m.salary_rate} onBlur={(e) => Number(e.target.value) !== Number(m.salary_rate) && saveMember(m, { salary_rate: Number(e.target.value) })} /></td>
          </tr>)}</tbody></table></div>
      </TabsContent>
    </Tabs>
  </div>;
}
