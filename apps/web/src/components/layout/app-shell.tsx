import { LogIn } from "lucide-react";
import type { ReactNode } from "react";
import { type NavItem, navigation } from "@/config/site";
import { hasRole, useAuth } from "@/lib/auth";
import { TopNavLayout } from "./top-nav-layout";

/** The links this account may see. */
export function visibleNavigation(user: Parameters<typeof hasRole>[0], items: NavItem[] = navigation): NavItem[] {
  return items.filter((i) => !i.role || hasRole(user, i.role));
}

// The app's one layout: top bar, with the signed-in account and Sign out in its menu.
export function AppShell({ children }: { children: ReactNode }) {
  const { user, signOut } = useAuth();
  return (
    <TopNavLayout
      items={user ? visibleNavigation(user) : [...visibleNavigation(user), { title: "Sign in", href: "/login", icon: LogIn }]}
      user={user ? { user: { name: user.name, email: user.email, role: user.role }, onSignOut: () => void signOut() } : undefined}
    >
      {children}
    </TopNavLayout>
  );
}
