import { createFileRoute, Outlet, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { useAuth } from "@/hooks/use-auth";
import { AppShell } from "@/components/app-shell";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  component: Gate,
});

function Gate() {
  const { session, loading, isStaff } = useAuth();
  const nav = useNavigate();
  useEffect(() => { if (!loading && !session) nav({ to: "/auth" }); }, [loading, session, nav]);
  if (loading || !session) return <div className="flex min-h-screen items-center justify-center text-sm text-muted-foreground">Loading…</div>;
  if (!isStaff)
    return (
      <div className="flex min-h-screen items-center justify-center p-6">
        <div className="max-w-md text-center">
          <h1 className="text-xl font-semibold">Waiting for access</h1>
          <p className="mt-2 text-sm text-muted-foreground">You're signed in as {session.user.email}. An administrator needs to give you access from the Users page.</p>
          <button className="mt-4 text-sm text-primary underline" onClick={() => supabase.auth.signOut()}>Sign out</button>
        </div>
      </div>
    );
  return <AppShell><Outlet /></AppShell>;
}
