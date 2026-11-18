import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { MapPin, LogIn, LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { listPunchStaff, punch } from "@/lib/attendance.functions";

export const Route = createFileRoute("/punch")({
  component: PunchPage,
  head: () => ({ meta: [{ title: "Staff Punch In — Gardenium" }, { name: "description", content: "Staff attendance punch in and out at the shop." }, { property: "og:title", content: "Staff Punch In — Gardenium" }, { property: "og:description", content: "Location-verified staff attendance." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }, { name: "robots", content: "noindex" }] }),
});

function PunchPage() {
  const [names, setNames] = useState<string[]>([]);
  const [name, setName] = useState(""); const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => { listPunchStaff().then(setNames).catch(() => setMsg({ ok: false, text: "Staff list load nahi hui." })); }, []);

  function go(action: "in" | "out") {
    if (!name || !/^\d{4}$/.test(pin)) { setMsg({ ok: false, text: "Naam chunein aur 4-digit PIN daalein." }); return; }
    if (!navigator.geolocation) { setMsg({ ok: false, text: "Is phone mein location support nahi hai." }); return; }
    setBusy(true); setMsg({ ok: true, text: "Location check ho rahi hai…" });
    navigator.geolocation.getCurrentPosition(async (p) => {
      try {
        const r = await punch({ data: { name, pin, lat: p.coords.latitude, lng: p.coords.longitude, action } });
        setMsg(r.ok ? { ok: true, text: `${action === "in" ? "Punch In" : "Punch Out"} ho gaya — ${new Date(r.at).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" })} (${r.dist}m)` } : { ok: false, text: r.error });
        if (r.ok) setPin("");
      } catch { setMsg({ ok: false, text: "Network error, dobara try karein." }); }
      setBusy(false);
    }, () => { setBusy(false); setMsg({ ok: false, text: "Location permission dein aur GPS on karein." }); }, { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
  }

  return <main className="flex min-h-screen items-center justify-center bg-background p-4">
    <div className="w-full max-w-sm space-y-4 rounded-xl border bg-card p-6 shadow-sm">
      <div className="text-center"><MapPin className="mx-auto h-8 w-8 text-primary" /><h1 className="mt-2 text-xl font-semibold">Staff Attendance</h1><p className="text-sm text-muted-foreground">Shop par pahunch kar punch karein</p></div>
      <Select value={name} onValueChange={setName}><SelectTrigger aria-label="Naam"><SelectValue placeholder="Apna naam chunein" /></SelectTrigger><SelectContent>{names.map((n) => <SelectItem key={n} value={n}>{n}</SelectItem>)}</SelectContent></Select>
      <Input aria-label="PIN" inputMode="numeric" maxLength={4} placeholder="4-digit PIN" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} />
      <div className="grid grid-cols-2 gap-2">
        <Button size="lg" disabled={busy} onClick={() => go("in")}><LogIn className="mr-1 h-4 w-4" />Punch In</Button>
        <Button size="lg" variant="outline" disabled={busy} onClick={() => go("out")}><LogOut className="mr-1 h-4 w-4" />Punch Out</Button>
      </div>
      {msg && <p className={`rounded-md p-3 text-sm ${msg.ok ? "bg-primary/10 text-primary" : "bg-destructive/10 text-destructive"}`}>{msg.text}</p>}
    </div>
  </main>;
}
