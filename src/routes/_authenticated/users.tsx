import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { PageHeader } from "@/components/app-shell";
import { listUsers, setUserRole } from "@/lib/api.functions";
import { fmtIST } from "@/components/risk";
import { useAuth } from "@/hooks/use-auth";

export const Route = createFileRoute("/_authenticated/users")({
  component: UsersPage,
  head: () => ({ meta: [{ title: "Users — Dispatch Desk" }, { name: "description", content: "Manage who can review orders." }, { property: "og:title", content: "Users — Dispatch Desk" }, { property: "og:description", content: "Manage who can review orders." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
});

function UsersPage() {
  const { isAdmin } = useAuth();
  const list = useServerFn(listUsers);
  const setRole = useServerFn(setUserRole);
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ["users"], queryFn: () => list(), enabled: isAdmin });
  if (!isAdmin) return <p className="text-sm text-muted-foreground">Only administrators can manage users.</p>;
  const change = async (userId: string, role: "admin" | "reviewer" | "none") => {
    try { await setRole({ data: { userId, role } }); toast.success("Access updated"); qc.invalidateQueries({ queryKey: ["users"] }); } catch (e) { toast.error((e as Error).message); }
  };
  return (
    <>
      <PageHeader title="Users" subtitle="New staff sign up on the sign-in page, then appear here. Give them Reviewer or Admin access." />
      <div className="overflow-x-auto rounded-lg border bg-card">
        <table className="w-full text-sm">
          <thead className="border-b bg-muted/50 text-left text-xs uppercase text-muted-foreground"><tr><th className="px-4 py-2.5">Email</th><th className="px-4">Joined</th><th className="px-4">Access</th></tr></thead>
          <tbody>
            {data?.map((u) => (
              <tr key={u.id} className="border-b last:border-0">
                <td className="px-4 py-2.5">{u.email}</td><td className="px-4 text-muted-foreground">{fmtIST(u.created_at, false)}</td>
                <td className="px-4">
                  <select className="rounded-md border bg-card px-2 py-1 text-sm" value={u.roles.includes("admin") ? "admin" : u.roles.includes("reviewer") ? "reviewer" : "none"} onChange={(e) => change(u.id, e.target.value as any)}>
                    <option value="none">No access</option><option value="reviewer">Reviewer</option><option value="admin">Admin</option>
                  </select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
