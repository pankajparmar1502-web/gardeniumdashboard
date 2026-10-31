import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { Plus, CheckCircle2, MessageCircle, Trash2, Phone, RotateCcw } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PRIORITIES, STATUSES, waNumber, whatsappLink } from "@/lib/tasks";

export const Route = createFileRoute("/_authenticated/tasks")({
  component: TasksPage,
  head: () => ({ meta: [{ title: "Team Tasks — Dispatch Desk" }, { name: "description", content: "Assign work to team members, send it on WhatsApp and mark it complete." }, { property: "og:title", content: "Team Tasks — Dispatch Desk" }, { property: "og:description", content: "Team task assignment and completion tracking." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
});

type Task = { id: string; title: string; assigned_to: string; priority: string; status: string; due_date: string | null; notes: string; created_at: string; completed_at: string | null };
type Member = { name: string; phone: string };

function TasksPage() {
  const qc = useQueryClient();
  const members = useQuery({ queryKey: ["team_members"], queryFn: async () => { const { data, error } = await supabase.from("team_members").select("name, phone").order("name"); if (error) throw error; return data as Member[]; } });
  const tasks = useQuery({ queryKey: ["tasks"], queryFn: async () => { const { data, error } = await supabase.from("tasks").select("*").order("created_at", { ascending: false }); if (error) throw error; return data as Task[]; } });
  const [who, setWho] = useState("All"); const [status, setStatus] = useState("Open");
  const [adding, setAdding] = useState(false); const [phones, setPhones] = useState(false);
  const phoneOf = (n: string) => members.data?.find((m) => m.name === n)?.phone ?? "";
  const refresh = () => qc.invalidateQueries({ queryKey: ["tasks"] });

  const list = (tasks.data ?? []).filter((t) => (who === "All" || t.assigned_to === who) && (status === "All" || (status === "Open" ? t.status !== "Completed" : t.status === status)));
  const pending = (tasks.data ?? []).filter((t) => t.status !== "Completed");

  async function setTaskStatus(t: Task, s: string) {
    const { error } = await supabase.from("tasks").update({ status: s, completed_at: s === "Completed" ? new Date().toISOString() : null }).eq("id", t.id);
    if (error) { toast.error(error.message); return; }
    toast.success(s === "Completed" ? "Task completed" : "Status updated"); refresh();
  }
  async function remove(t: Task) {
    if (!confirm(`Delete task "${t.title}"?`)) return;
    const { error } = await supabase.from("tasks").delete().eq("id", t.id);
    if (error) { toast.error(error.message); return; } refresh();
  }
  function sendWa(t: Task) {
    const link = whatsappLink(phoneOf(t.assigned_to), t);
    if (!link) { toast.error(`${t.assigned_to} ka mobile number save nahi hai`); setPhones(true); return; }
    openLink(link);
  }

  return <div className="space-y-5">
    <PageHeader title="Team Tasks" subtitle={`${pending.length} open tasks`} />
    <div className="flex flex-wrap gap-2">
      <Button onClick={() => setAdding(true)}><Plus className="mr-1 h-4 w-4" />New task</Button>
      <Button variant="outline" onClick={() => setPhones(true)}><Phone className="mr-1 h-4 w-4" />Team mobile numbers</Button>
    </div>
    <div className="flex flex-wrap gap-2">
      {["All", ...(members.data ?? []).map((m) => m.name)].map((n) => { const c = pending.filter((t) => n === "All" || t.assigned_to === n).length; return <Button key={n} size="sm" variant={who === n ? "default" : "outline"} onClick={() => setWho(n)}>{n}{c ? ` (${c})` : ""}</Button>; })}
    </div>
    <div className="flex flex-wrap gap-2">
      {["Open", ...STATUSES, "All"].map((s) => <Button key={s} size="sm" variant={status === s ? "secondary" : "ghost"} onClick={() => setStatus(s)}>{s}</Button>)}
    </div>
    {tasks.isLoading ? <div className="py-12 text-center text-muted-foreground">Loading…</div> : !list.length ? <div className="rounded-lg border py-12 text-center text-muted-foreground">No tasks here.</div> :
      <div className="grid gap-3 md:grid-cols-2">{list.map((t) => <div key={t.id} className="space-y-2 rounded-lg border bg-card p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0"><div className={t.status === "Completed" ? "font-medium text-muted-foreground line-through" : "font-medium"}>{t.title}</div>
            <div className="text-sm text-muted-foreground">{t.assigned_to}{t.due_date ? ` · Due ${t.due_date}` : ""}</div></div>
          <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${t.priority === "Urgent" ? "bg-destructive text-destructive-foreground" : "bg-muted text-muted-foreground"}`}>{t.priority}</span>
        </div>
        {t.notes && <p className="whitespace-pre-wrap text-sm">{t.notes}</p>}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <Select value={t.status} onValueChange={(s) => setTaskStatus(t, s)}><SelectTrigger className="h-8 w-36"><SelectValue /></SelectTrigger><SelectContent>{STATUSES.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent></Select>
          {t.status !== "Completed" ? <Button size="sm" onClick={() => setTaskStatus(t, "Completed")}><CheckCircle2 className="mr-1 h-4 w-4" />Complete</Button>
            : <Button size="sm" variant="outline" onClick={() => setTaskStatus(t, "Pending")}><RotateCcw className="mr-1 h-4 w-4" />Reopen</Button>}
          {(() => { const link = whatsappLink(phoneOf(t.assigned_to), t); return link
            ? <Button size="sm" variant="outline" asChild><a href={link} target="_blank" rel="noopener noreferrer"><MessageCircle className="mr-1 h-4 w-4" />WhatsApp</a></Button>
            : <Button size="sm" variant="outline" onClick={() => sendWa(t)}><MessageCircle className="mr-1 h-4 w-4" />WhatsApp</Button>; })()}
          <Button size="icon" variant="ghost" aria-label="Delete task" onClick={() => remove(t)}><Trash2 className="h-4 w-4" /></Button>
        </div>
      </div>)}</div>}
    {adding && <NewTask members={members.data ?? []} onClose={() => setAdding(false)} onSaved={(t) => { setAdding(false); refresh(); const link = whatsappLink(phoneOf(t.assigned_to), t); if (link) toast.success("Task saved", { action: { label: "Send WhatsApp", onClick: () => openLink(link) } }); else toast.success("Task saved"); }} />}
    {phones && <Phones members={members.data ?? []} onClose={() => setPhones(false)} onSaved={() => qc.invalidateQueries({ queryKey: ["team_members"] })} />}
  </div>;
}

/** Open via a real link click — works in more browsers/frames than window.open. */
function openLink(url: string) {
  const a = document.createElement("a"); a.href = url; a.target = "_blank"; a.rel = "noopener noreferrer";
  document.body.appendChild(a); a.click(); a.remove();
}

function NewTask({ members, onClose, onSaved }: { members: Member[]; onClose: () => void; onSaved: (t: Task) => void }) {
  const [f, setF] = useState({ title: "", assigned_to: "", priority: "Normal", due_date: "", notes: "" }); const [busy, setBusy] = useState(false);
  async function save() {
    if (!f.title.trim() || !f.assigned_to) { toast.error("Task aur team member dono chahiye"); return; }
    setBusy(true);
    const { data: u } = await supabase.auth.getUser();
    const { data, error } = await supabase.from("tasks").insert({ ...f, title: f.title.trim(), due_date: f.due_date || null, created_by: u.user?.id ?? null }).select().single();
    setBusy(false);
    if (error) { toast.error(error.message); return; }
    onSaved(data as Task);
  }
  return <Dialog open onOpenChange={(o) => !o && onClose()}><DialogContent><DialogHeader><DialogTitle>New task</DialogTitle></DialogHeader>
    <div className="space-y-3">
      <label className="block space-y-1 text-sm">Task<Input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="e.g. Meesho 200 parcels packing" /></label>
      <label className="block space-y-1 text-sm">Assign to<Select value={f.assigned_to} onValueChange={(v) => setF({ ...f, assigned_to: v })}><SelectTrigger><SelectValue placeholder="Select member" /></SelectTrigger><SelectContent>{members.map((m) => <SelectItem key={m.name} value={m.name}>{m.name}</SelectItem>)}</SelectContent></Select></label>
      <div className="grid grid-cols-2 gap-3">
        <label className="block space-y-1 text-sm">Priority<Select value={f.priority} onValueChange={(v) => setF({ ...f, priority: v })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{PRIORITIES.map((p) => <SelectItem key={p} value={p}>{p}</SelectItem>)}</SelectContent></Select></label>
        <label className="block space-y-1 text-sm">Due date<Input type="date" value={f.due_date} onChange={(e) => setF({ ...f, due_date: e.target.value })} /></label>
      </div>
      <label className="block space-y-1 text-sm">Notes<Textarea value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></label>
    </div>
    <DialogFooter><Button variant="outline" onClick={onClose}>Cancel</Button><Button disabled={busy} onClick={save}>Save task</Button></DialogFooter>
  </DialogContent></Dialog>;
}

function Phones({ members, onClose, onSaved }: { members: Member[]; onClose: () => void; onSaved: () => void }) {
  const [vals, setVals] = useState<Record<string, string>>(() => Object.fromEntries(members.map((m) => [m.name, m.phone])));
  async function save() {
    const bad = Object.entries(vals).find(([, p]) => p.trim() && !waNumber(p));
    if (bad) { toast.error(`${bad[0]} ka number sahi nahi hai (10 digit)`); return; }
    for (const m of members) if ((vals[m.name] ?? "") !== m.phone) {
      const { error } = await supabase.from("team_members").update({ phone: (vals[m.name] ?? "").trim() }).eq("name", m.name);
      if (error) { toast.error(error.message); return; }
    }
    toast.success("Numbers saved"); onSaved(); onClose();
  }
  return <Dialog open onOpenChange={(o) => !o && onClose()}><DialogContent><DialogHeader><DialogTitle>Team WhatsApp numbers</DialogTitle></DialogHeader>
    <div className="space-y-2">{members.map((m) => <label key={m.name} className="flex items-center gap-3 text-sm"><span className="w-20">{m.name}</span><Input inputMode="tel" placeholder="10-digit mobile" value={vals[m.name] ?? ""} onChange={(e) => setVals({ ...vals, [m.name]: e.target.value })} /></label>)}</div>
    <DialogFooter><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={save}>Save</Button></DialogFooter>
  </DialogContent></Dialog>;
}
