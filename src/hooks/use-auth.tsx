import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";

type AuthState = { session: Session | null; loading: boolean; roles: string[]; isAdmin: boolean; isStaff: boolean };
const Ctx = createContext<AuthState>({ session: null, loading: true, roles: [], isAdmin: false, isStaff: false });

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [roles, setRoles] = useState<string[]>([]);
  const pendingAccount = useRef<string | null>(null);

  useEffect(() => {
    let disposed = false;
    const load = async (s: Session | null) => {
      setSession(s);
      if (s) {
        // Coalesce concurrent INITIAL_SESSION/getSession signals, not later access checks.
        if (pendingAccount.current === s.user.id) return;
        pendingAccount.current = s.user.id;
        setTimeout(async () => {
          const profile = await supabase.from("profiles").select("id, email").eq("id", s.user.id).maybeSingle();
          // Existing accounts do not need a write just to open the dashboard.
          if (!profile.error && (!profile.data || profile.data.email !== (s.user.email ?? null))) {
            await supabase.from("profiles").upsert({ id: s.user.id, email: s.user.email ?? null });
          }
          const { data } = await supabase.from("user_roles").select("role").eq("user_id", s.user.id);
          if (disposed || pendingAccount.current !== s.user.id) return;
          pendingAccount.current = null;
          setRoles((data ?? []).map((r) => r.role));
          setLoading(false);
        }, 0);
      } else {
        pendingAccount.current = null;
        setRoles([]);
        setLoading(false);
      }
    };
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => { void load(s); });
    supabase.auth.getSession().then(({ data }) => load(data.session));
    return () => { disposed = true; pendingAccount.current = null; sub.subscription.unsubscribe(); };
  }, []);

  return (
    <Ctx.Provider value={{ session, loading, roles, isAdmin: roles.includes("admin"), isStaff: roles.length > 0 }}>
      {children}
    </Ctx.Provider>
  );
}

export const useAuth = () => useContext(Ctx);
