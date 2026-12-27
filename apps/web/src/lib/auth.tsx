import type { CurrentUser, Role } from "@scaffold/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useMemo, type ReactNode } from "react";
import { EmptyState, ErrorState, LoadingState } from "@/components/layout/states";
import { api } from "@/lib/api";

type Auth = {
  user: CurrentUser | null;
  loading: boolean;
  error: Error | null;
  signOut: () => Promise<void>;
  /** Re-read the session after signing in, or after deleting the account. */
  refresh: () => Promise<void>;
};

const AuthContext = createContext<Auth | null>(null);
const ME_KEY = ["me"];

export function AuthProvider({ children }: { children: ReactNode }) {
  const client = useQueryClient();
  const me = useQuery({ queryKey: ME_KEY, queryFn: api.me, retry: false, staleTime: 30_000 });
  const signOut = useCallback(async () => {
    await api.signOut();
    client.setQueryData(ME_KEY, null);
    client.removeQueries({ predicate: (q) => q.queryKey[0] !== "me" });
  }, [client]);
  const refresh = useCallback(async () => {
    await client.invalidateQueries({ queryKey: ME_KEY });
  }, [client]);
  const value = useMemo<Auth>(
    () => ({ user: me.data ?? null, loading: me.isLoading, error: me.error, signOut, refresh }),
    [me.data, me.isLoading, me.error, signOut, refresh],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): Auth {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}

/** "member" admits any signed-in account (staff included); "staff" admits staff only. */
export function hasRole(user: CurrentUser | null, role: Role): boolean {
  if (!user) return false;
  return role === "member" || user.role === "staff";
}

export function RequireRole({ role, children }: { role: Role; children: ReactNode }) {
  const { user, loading, error } = useAuth();
  if (loading) return <LoadingState rows={3} label="Checking your session" />;
  if (error) return <ErrorState message="We could not check your sign-in. Please reload the page." />;
  if (!user) {
    return <EmptyState title="Sign in required" description="Sign in to see this page." />;
  }
  if (!hasRole(user, role)) {
    return <EmptyState title="Staff only" description="This page is only available to library staff." />;
  }
  return <>{children}</>;
}
