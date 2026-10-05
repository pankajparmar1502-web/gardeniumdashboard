import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";

type AuthState = { session: Session | null; loading: boolean; roles: string[]; isAdmin: boolean; isStaff: boolean };
const Ctx = createContext<AuthState>({ session: null, loading: true, roles: [], isAdmin: false, isStaff: false });

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [roles, setRoles] = useState<string[]>([]);

  useEffect(() => {
    const load = async (s: Session | null) => {
      setSession(s);
      if (s) {
        setTimeout(async () => {
          await supabase.from("profiles").upsert({ id: s.user.id, email: s.user.email ?? null });
          await supabase.rpc("claim_first_admin");
          const { data } = await supabase.from("user_roles").select("role").eq("user_id", s.user.id);
          setRoles((data ?? []).map((r) => r.role));
          setLoading(false);
        }, 0);
      } else {
        setRoles([]);
        setLoading(false);
      }
    };
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => { void load(s); });
    supabase.auth.getSession().then(({ data }) => load(data.session));
    return () => sub.subscription.unsubscribe();
  }, []);

  return (
    <Ctx.Provider value={{ session, loading, roles, isAdmin: roles.includes("admin"), isStaff: roles.length > 0 }}>
      {children}
    </Ctx.Provider>
  );
}

export const useAuth = () => useContext(Ctx);
