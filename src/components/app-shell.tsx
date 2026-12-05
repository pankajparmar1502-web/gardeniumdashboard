import { Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { LayoutDashboard, Settings, LogOut, Menu, X, FolderTree, Wallet, Store, ListTodo, Link2, Package, Boxes } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { cn } from "@/lib/utils";
import { dispatchDate } from "@/lib/dispatch-report";
import { istDate } from "@/lib/dashboard-stats";
import { dispatchScope, orderScopeFilter } from "@/lib/dispatch-scope";
import { readAllPages } from "@/lib/paged-read";
import logo from "@/assets/gardenium-logo.jpg.asset.json";
import { AssistantChat } from "@/components/assistant-chat";

type Item = { to: "/dashboard" | "/reports" | "/flipkart-catalog" | "/meesho-catalog" | "/sku-mapping" | "/packaging" | "/inventory" | "/finance" | "/tasks" | "/attendance" | "/settings"; label: string; icon: typeof LayoutDashboard; badge?: "review" };
const GROUPS: { title: string; items: Item[]; admin?: boolean }[] = [
  { title: "Orders", items: [
    { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard, badge: "review" },
    { to: "/reports", label: "Order Details & Reporting", icon: FolderTree },
  ] },
  { title: "Catalog", items: [
    { to: "/flipkart-catalog", label: "Flipkart Catalog", icon: Store },
    { to: "/meesho-catalog", label: "Meesho Catalog", icon: Store },
    { to: "/sku-mapping", label: "SKU's", icon: Link2 },
    { to: "/packaging", label: "Packaging", icon: Package },
    { to: "/inventory", label: "Inventory", icon: Boxes },
  ] },
  { title: "Accounts", items: [{ to: "/finance", label: "Finance", icon: Wallet }] },
  { title: "Team", items: [{ to: "/tasks", label: "Tasks", icon: ListTodo }, { to: "/attendance", label: "Attendance & Salary", icon: ListTodo }] },
  { title: "Admin", admin: true, items: [{ to: "/settings", label: "Settings", icon: Settings }] },
];

/** Today's RED/YELLOW dispatch orders that are not cancelled or returned. */
function useReviewCount(enabled: boolean) {
  return useQuery({
    queryKey: ["nav-review-count"],
    enabled,
    staleTime: 5 * 60e3,
    queryFn: async () => {
      const today = istDate(new Date().toISOString());
      const scope = today ? dispatchScope(today, today) : null;
      const rows = await readAllPages<any>((from, to) => {
        const query = supabase.from("orders").select("id, drive_path, drive_year, drive_month", { count: "exact" }).in("risk_level", ["RED", "YELLOW"]);
        return (scope ? query.or(orderScopeFilter(scope)) : query).order("id").range(from, to);
      });
      const todays = rows.filter((o) => dispatchDate(o) === today);
      if (!todays.length) return 0;
      const [ex, ret] = await Promise.all([
        supabase.from("order_exclusions").select("order_id").is("restored_at", null),
        supabase.from("order_returns").select("order_id").is("restored_at", null),
      ]);
      const gone = new Set([...(ex.data ?? []), ...(ret.data ?? [])].map((r) => r.order_id));
      return todays.filter((o) => !gone.has(o.id)).length;
    },
  });
}

export function AppShell({ children }: { children: ReactNode }) {
  const { session, isAdmin } = useAuth();
  const nav = useNavigate();
  const [open, setOpen] = useState(false);
  const { data: review } = useReviewCount(!!session);
  const side = (
    <nav className="flex h-full flex-col bg-sidebar text-sidebar-foreground">
      <div className="border-b border-sidebar-border px-5 py-5">
        <img src={logo.url} alt="Gardenium" className="mx-auto h-24 w-24 rounded-lg object-cover" />
        <div className="mt-2 text-center font-mono text-[11px] uppercase tracking-[0.2em] text-sidebar-primary">Dispatch Desk</div>
      </div>
      <div className="flex-1 space-y-4 overflow-y-auto p-3">
        {GROUPS.filter((g) => !g.admin || isAdmin).map((g) => (
          <div key={g.title}>
            <div className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-sidebar-foreground/50">{g.title}</div>
            <div className="space-y-0.5">
              {g.items.map((it) => (
                <Link
                  key={it.label}
                  to={it.to}
                  onClick={() => setOpen(false)}
                  className="flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                  activeProps={{ className: "bg-sidebar-accent text-sidebar-accent-foreground font-medium" }}
                >
                  <it.icon className="h-4 w-4 shrink-0" />
                  <span className="flex-1 truncate">{it.label}</span>
                  {it.badge === "review" && !!review && (
                    <span title="Orders to review today" className="rounded-full bg-sidebar-primary px-1.5 py-0.5 font-mono text-[10px] font-semibold text-sidebar-primary-foreground">Review {review}</span>
                  )}
                </Link>
              ))}
            </div>
          </div>
        ))}
      </div>
      <div className="border-t border-sidebar-border p-3">
        <div className="truncate px-3 pb-2 text-xs text-sidebar-foreground/70">{session?.user.email}</div>
        <button
          onClick={async () => { await supabase.auth.signOut(); nav({ to: "/auth" }); }}
          className="flex w-full items-center gap-3 rounded-md px-3 py-2 text-sm hover:bg-sidebar-accent"
        >
          <LogOut className="h-4 w-4" /> Sign out
        </button>
      </div>
    </nav>
  );
  return (
    <div className="flex min-h-screen">
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 lg:block">{side}</aside>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-foreground/40" onClick={() => setOpen(false)} />
          <aside className="relative h-full w-64">{side}</aside>
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-3 border-b bg-card px-4 py-3 lg:hidden">
          <button onClick={() => setOpen(!open)} aria-label="Menu">{open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}</button>
          <img src={logo.url} alt="" className="h-8 w-8 rounded object-cover" /><span className="font-semibold">Gardenium</span>
          {!!review && <span className="ml-auto rounded-full bg-risk-red-soft px-2 py-0.5 text-xs font-semibold text-risk-red">Review {review}</span>}
        </header>
        <main className={cn("flex-1 p-3 md:p-6 lg:p-8")}>{children}</main>
      </div>
      {!!session && <AssistantChat />}
    </div>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {subtitle && <div className="mt-1 text-sm text-muted-foreground">{subtitle}</div>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}
