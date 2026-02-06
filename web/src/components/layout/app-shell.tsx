import type { ReactElement } from "react";
import { ActivitySquare, CalendarRange, FileClock, Gauge, GraduationCap, LogOut, PanelLeft } from "lucide-react";
import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/sidebar";
import { useAuth } from "@/app/auth-context";
import { scopeDisplay } from "@/lib/labels";
import { hasSessionPermission } from "@/lib/permissions";

interface NavItem {
  to: string;
  label: string;
  icon: typeof Gauge;
}

export function AppShell(): ReactElement {
  const { session, logout } = useAuth();
  const navigate = useNavigate();

  const navItems: NavItem[] = [];

  if (hasSessionPermission(session, "mes:read")) {
    navItems.push({ to: "/mes", label: "MES", icon: Gauge });
  }

  if (hasSessionPermission(session, "work_instruction:read") || hasSessionPermission(session, "skill:read")) {
    navItems.push({ to: "/training", label: "Training", icon: GraduationCap });
  }

  if (hasSessionPermission(session, "audit:read")) {
    navItems.push({ to: "/audit", label: "Audit", icon: FileClock });
  }

  if (hasSessionPermission(session, "mes:plan")) {
    navItems.push({ to: "/mes/planner", label: "Planner", icon: CalendarRange });
  }

  async function handleLogout(): Promise<void> {
    await logout();
    navigate("/login", { replace: true });
  }

  return (
    <SidebarProvider>
      <Sidebar>
        <SidebarHeader className="border-b border-sidebar-border px-4 py-4">
          <div className="flex items-center gap-3">
            <div className="grid h-9 w-9 place-items-center rounded-lg bg-primary text-primary-foreground">
              <ActivitySquare className="h-4 w-4" />
            </div>
            <div>
              <p className="text-sm font-semibold leading-none">Standalone MES</p>
              <p className="mt-1 text-xs text-muted-foreground">Execution + Training</p>
            </div>
          </div>
        </SidebarHeader>

        <SidebarContent>
          <SidebarGroup>
            <SidebarGroupContent>
              <SidebarMenu>
                {navItems.map(({ to, label, icon: Icon }) => (
                  <SidebarMenuItem key={to}>
                    <SidebarMenuButton asChild>
                      <NavLink
                        to={to}
                        className={({ isActive }) =>
                          isActive ? "bg-sidebar-accent text-sidebar-accent-foreground font-medium" : ""
                        }
                      >
                        <Icon className="h-4 w-4" />
                        <span>{label}</span>
                      </NavLink>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        </SidebarContent>

        <SidebarFooter className="border-t border-sidebar-border px-4 py-4">
          <div className="space-y-3">
            <div>
              <p className="text-sm font-medium">{session?.user.displayName ?? "Signed In"}</p>
              <p className="text-xs text-muted-foreground">{session?.user.role}</p>
              {session?.user.scopes && session.user.scopes.length > 0 && (
                <p className="mt-1 text-xs text-muted-foreground">
                  {scopeDisplay(session.user.scopes)}
                </p>
              )}
            </div>
            <Button
              variant="outline"
              size="sm"
              className="w-full gap-2"
              onClick={() => void handleLogout()}
            >
              <LogOut className="h-4 w-4" />
              Logout
            </Button>
          </div>
        </SidebarFooter>
      </Sidebar>

      <SidebarInset>
        <header className="flex h-12 items-center gap-2 border-b border-zinc-200 bg-white px-4 md:hidden">
          <SidebarTrigger>
            <PanelLeft className="h-5 w-5" />
          </SidebarTrigger>
          <span className="text-sm font-semibold">Standalone MES</span>
        </header>

        <main className="mx-auto w-full max-w-5xl px-4 py-6 md:px-6">
          <Outlet />
        </main>
      </SidebarInset>
    </SidebarProvider>
  );
}
