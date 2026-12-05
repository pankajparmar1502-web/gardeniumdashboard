import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import logo from "@/assets/gardenium-logo.jpg.asset.json";

export const Route = createFileRoute("/auth")({
  component: AuthPage,
  head: () => ({
    meta: [
      { title: "Sign in — Dispatch Desk" },
      { name: "description", content: "Sign in to review flagged orders before dispatch." },
      { property: "og:title", content: "Sign in — Dispatch Desk" },
      { property: "og:description", content: "Sign in to review flagged orders before dispatch." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
});

function AuthPage() {
  const { session } = useAuth();
  const nav = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => { if (session) nav({ to: "/dashboard" }); }, [session, nav]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    setBusy(false);
    if (error) toast.error("Wrong ID or password.");
  };

  const forgot = async () => {
    if (!email.trim()) { toast.error("Type your ID (email) first."); return; }
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: `${window.location.origin}/reset-password` });
    if (error) toast.error(error.message);
    else toast.success("If this ID is registered, a link to set the password was sent to it.");
  };

  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="hidden flex-col justify-between bg-sidebar p-12 text-sidebar-foreground lg:flex">
        <img src={logo.url} alt="Gardenium" className="h-32 w-32 rounded-xl object-cover" />
        <div>
          <h1 className="text-4xl font-semibold leading-tight text-sidebar-accent-foreground">Check every order<br />before it leaves the warehouse.</h1>
          <p className="mt-4 max-w-md text-sidebar-foreground/80">Order PDFs from Google Drive are read every morning. Repeat addresses, names and COD patterns are flagged for your team to decide.</p>
        </div>
        <div className="flex gap-6 text-sm">
          <span className="flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-risk-green" />Normal</span>
          <span className="flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-risk-yellow" />Review</span>
          <span className="flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-risk-red" />High risk</span>
        </div>
      </div>
      <div className="flex items-center justify-center p-6">
        <div className="w-full max-w-sm">
          <h2 className="text-2xl font-semibold">Sign in</h2>
          <p className="mt-1 text-sm text-muted-foreground">Enter your ID and password to open the dashboard.</p>
          <form onSubmit={submit} className="mt-6 space-y-4">
            <div className="space-y-1.5"><Label htmlFor="email">ID (email)</Label><Input id="email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} /></div>
            <div className="space-y-1.5"><Label htmlFor="pw">Password</Label><Input id="pw" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></div>
            <Button type="submit" className="w-full" disabled={busy}>{busy ? "Please wait…" : "Sign in"}</Button>
          </form>
          <button type="button" className="mt-4 text-sm text-primary underline-offset-4 hover:underline" onClick={forgot}>
            Forgot or not set password?
          </button>
        </div>
      </div>
    </div>
  );
}
