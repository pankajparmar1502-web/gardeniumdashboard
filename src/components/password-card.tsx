import { useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export const MIN_PASSWORD_LENGTH = 8;

export function passwordProblem(password: string, repeat: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) return `Password needs at least ${MIN_PASSWORD_LENGTH} characters.`;
  if (password !== repeat) return "Both passwords must be the same.";
  return null;
}

/** Sets the sign-in password of the account that is signed in right now. */
export function PasswordForm({ onDone }: { onDone?: () => void }) {
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const problem = passwordProblem(password, repeat);
    if (problem) { toast.error(problem); return; }
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (error) { toast.error(error.message); return; }
    setPassword(""); setRepeat("");
    toast.success("Password saved. Use it with your ID to sign in.");
    onDone?.();
  };
  return (
    <form onSubmit={submit} className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
      <div className="space-y-1.5"><Label htmlFor="new-password">New password</Label><Input id="new-password" type="password" autoComplete="new-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></div>
      <div className="space-y-1.5"><Label htmlFor="repeat-password">Type it again</Label><Input id="repeat-password" type="password" autoComplete="new-password" required value={repeat} onChange={(e) => setRepeat(e.target.value)} /></div>
      <Button type="submit" disabled={busy}>{busy ? "Saving…" : "Save password"}</Button>
    </form>
  );
}

export function PasswordCard() {
  return (
    <section className="mb-6 space-y-3 rounded-lg border bg-card p-5" aria-labelledby="password-title">
      <h2 id="password-title" className="font-semibold">Sign-in password</h2>
      <p className="text-sm text-muted-foreground">The dashboard opens only with your ID and this password.</p>
      <PasswordForm />
    </section>
  );
}
