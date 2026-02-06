import { Suspense, lazy, type ReactElement } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AuthProvider } from "@/app/auth-context";
import { ProtectedRoute } from "@/app/protected-route";
import { AppShell } from "@/components/layout/app-shell";
import { Toaster } from "@/components/ui/sonner";

const LoginPage = lazy(async () => ({
  default: (await import("@/features/auth/login-page")).LoginPage
}));

const ScanPage = lazy(async () => ({
  default: (await import("@/features/scan/scan-page")).ScanPage
}));

const InstructionPage = lazy(async () => ({
  default: (await import("@/features/instructions/instruction-page")).InstructionPage
}));

const AuditPage = lazy(async () => ({
  default: (await import("@/features/audit/audit-page")).AuditPage
}));

const FeedPage = lazy(async () => ({
  default: (await import("@/features/feed/feed-page")).FeedPage
}));

const SkillsPage = lazy(async () => ({
  default: (await import("@/features/skills/skills-page")).SkillsPage
}));

const HuddlePage = lazy(async () => ({
  default: (await import("@/features/huddle/huddle-page")).HuddlePage
}));

const MesPage = lazy(async () => ({
  default: (await import("@/features/mes/mes-page")).MesPage
}));

const MesTabletPage = lazy(async () => ({
  default: (await import("@/features/mes/mes-tablet-page")).MesTabletPage
}));

const MesPlannerPage = lazy(async () => ({
  default: (await import("@/features/mes/mes-planner-page")).MesPlannerPage
}));

const NotFoundPage = lazy(async () => ({
  default: (await import("@/pages/not-found-page")).NotFoundPage
}));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: false
    }
  }
});

export default function App(): ReactElement {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AuthProvider>
          <Suspense fallback={<div className="flex min-h-screen items-center justify-center"><div className="space-y-3 text-center"><div className="mx-auto h-8 w-8 animate-spin rounded-full border-2 border-zinc-300 border-t-zinc-900" /><p className="text-sm text-zinc-500">Loading...</p></div></div>}>
            <Routes>
              <Route path="/login" element={<LoginPage />} />

              <Route element={<ProtectedRoute />}>
                <Route path="/mes/tablet" element={<MesTabletPage />} />
                <Route element={<AppShell />}>
                  <Route index element={<Navigate to="/scan" replace />} />
                  <Route path="/scan" element={<ScanPage />} />
                  <Route path="/instructions/:instructionId" element={<InstructionPage />} />
                  <Route path="/audit" element={<AuditPage />} />
                  <Route path="/feed" element={<FeedPage />} />
                  <Route path="/skills" element={<SkillsPage />} />
                  <Route path="/huddle" element={<HuddlePage />} />
                  <Route path="/mes" element={<MesPage />} />
                  <Route path="/mes/planner" element={<MesPlannerPage />} />
                </Route>
              </Route>

              <Route path="*" element={<NotFoundPage />} />
            </Routes>
          </Suspense>
          <Toaster richColors position="top-right" />
        </AuthProvider>
      </BrowserRouter>
    </QueryClientProvider>
  );
}
