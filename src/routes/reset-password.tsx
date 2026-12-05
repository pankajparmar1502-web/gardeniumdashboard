import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useAuth } from "@/hooks/use-auth";
import { PasswordForm } from "@/components/password-card";

export const Route = createFileRoute("/reset-password")({
  ssr: false,
  component: ResetPassword,
  head: () => ({ meta: [{ title: "Set password — Dispatch Desk" }, { name: "robots", content: "noindex" }] }),
});

function ResetPassword() {
  const { session, loading } = useAuth();
  const nav = useNavigate();
  return (
    <div className="flex min-h-screen items-center justify-center p-6">
      <div className="w-full max-w-xl">
        <h1 className="text-2xl font-semibold">Set your password</h1>
        {loading ? (
          <p className="mt-2 text-sm text-muted-foreground">Loading…</p>
        ) : session ? (
          <>
            <p className="mt-1 mb-6 text-sm text-muted-foreground">For {session.user.email}</p>
            <PasswordForm onDone={() => nav({ to: "/dashboard" })} />
          </>
        ) : (
          <p className="mt-2 text-sm text-muted-foreground">This link has expired or was already used. <Link to="/auth" className="text-primary underline">Go back to sign in</Link> and ask for a new one.</p>
        )}
      </div>
    </div>
  );
}
