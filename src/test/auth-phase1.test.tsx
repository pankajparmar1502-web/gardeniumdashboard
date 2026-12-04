import { act, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthProvider, useAuth } from "@/hooks/use-auth";

const mock = vi.hoisted(() => {
  const state: { callback: ((event: string, session: unknown) => void) | null; role: string; profileExists: boolean } = { callback: null, role: "admin", profileExists: true };
  const session = { user: { id: "staff-id", email: "staff@example.test" } };
  const writes = vi.fn(async () => ({ error: null }));
  const profile = vi.fn(async () => ({ data: state.profileExists ? { id: "staff-id", email: "staff@example.test" } : null, error: null }));
  const roles = vi.fn(async () => ({ data: [{ role: state.role }], error: null }));
  return { state, session, writes, profile, roles };
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  auth: {
    onAuthStateChange: (cb: (event: string, session: unknown) => void) => { mock.state.callback = cb; return { data: { sub: null, subscription: { unsubscribe: () => {} } } }; },
    getSession: async () => { mock.state.callback?.("INITIAL_SESSION", mock.session); return { data: { session: mock.session } }; },
  },
  from: (table: string) => table === "profiles" ? { select: () => ({ eq: () => ({ maybeSingle: mock.profile }) }), upsert: mock.writes } : { select: () => ({ eq: mock.roles }) },
} }));
function Access() { const a = useAuth(); return <div>{a.loading ? "waiting" : `${a.isStaff}/${a.isAdmin}/${Boolean(a.session)}`}</div>; }

describe("Phase 1 auth read coalescing", () => {
  beforeEach(() => { vi.clearAllMocks(); mock.state.role = "admin"; mock.state.profileExists = true; mock.state.callback = null; });
  it("coalesces simultaneous initial session signals without writing existing profiles", async () => {
    render(<AuthProvider><Access /></AuthProvider>);
    await waitFor(() => expect(screen.getByText("true/true/true")).toBeInTheDocument());
    expect(mock.profile).toHaveBeenCalledTimes(1);
    expect(mock.roles).toHaveBeenCalledTimes(1);
    expect(mock.writes).not.toHaveBeenCalled();
  });
  it("preserves reviewer access, rereads changed roles, and clears permissions on sign-out", async () => {
    mock.state.role = "reviewer";
    render(<AuthProvider><Access /></AuthProvider>);
    await waitFor(() => expect(screen.getByText("true/false/true")).toBeInTheDocument());
    mock.state.role = "admin";
    act(() => mock.state.callback?.("TOKEN_REFRESHED", mock.session));
    await waitFor(() => expect(screen.getByText("true/true/true")).toBeInTheDocument());
    act(() => mock.state.callback?.("SIGNED_OUT", null));
    await waitFor(() => expect(screen.getByText("false/false/false")).toBeInTheDocument());
  });
  it("retains existing new-account profile creation behaviour", async () => {
    mock.state.profileExists = false;
    render(<AuthProvider><Access /></AuthProvider>);
    await waitFor(() => expect(mock.writes).toHaveBeenCalledWith({ id: "staff-id", email: "staff@example.test" }));
  });
});