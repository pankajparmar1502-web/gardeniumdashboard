import { Link, useNavigate } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";
import { LayoutDashboard, ShieldAlert, Eye, ListOrdered, History, Upload, Settings, Users, ScrollText, LogOut, Menu, X, FileWarning, FolderTree } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { cn } from "@/lib/utils";

const NAV = [
  { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { to: "/reports", label: "Order Details & Reporting", icon: FolderTree },
  { to: "/orders", label: "High Risk", icon: ShieldAlert, search: { level: "RED" } },
  { to: "/orders", label: "Review", icon: Eye, search: { level: "YELLOW" } },
  { to: "/orders", label: "All Orders", icon: ListOrdered, search: { level: "ALL" } },
  { to: "/extraction", label: "Extraction Review", icon: FileWarning, FolderTree },
  { to: "/history", label: "Analysis History", icon: History },
  { to: "/upload", label: "Manual Upload", icon: Upload },
] as const;
const ADMIN = [
  { to: "/settings", label: "Settings & Rules", icon: Settings },
  { to: "/users", label: "Users", icon: Users },
  { to: "/audit", label: "Audit Logs", icon: ScrollText },
] as const;

export function AppShell({ children }: { children: ReactNode }) {
  const { session, isAdmin } = useAuth();
  const nav = useNavigate();
  const [open, setOpen] = useState(false);
  const items = [...NAV, ...(isAdmin ? ADMIN : [])];
  const side = (
    <nav className="flex h-full flex-col bg-sidebar text-sidebar-foreground">
      <div className="border-b border-sidebar-border px-5 py-5">
        <div className="font-mono text-[11px] uppercase tracking-[0.2em] text-sidebar-primary">Order Risk</div>
        <div className="mt-1 text-lg font-semibold text-sidebar-accent-foreground">Dispatch Desk</div>
      </div>
      <div className="flex-1 space-y-0.5 overflow-y-auto p-3">
        {items.map((it) => (
          <Link
            key={it.label}
            to={it.to}
            search={("search" in it ? it.search : {}) as any}
            onClick={() => setOpen(false)}
            activeOptions={{ includeSearch: true }}
            className="flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
            activeProps={{ className: "bg-sidebar-accent text-sidebar-accent-foreground font-medium" }}
          >
            <it.icon className="h-4 w-4" />
            {it.label}
          </Link>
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
          <span className="font-semibold">Dispatch Desk</span>
        </header>
        <main className={cn("flex-1 p-4 md:p-6 lg:p-8")}>{children}</main>
      </div>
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
