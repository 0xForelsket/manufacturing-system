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

const TrainingPage = lazy(async () => ({
  default: (await import("@/features/training/training-page")).TrainingPage
}));

const InstructionPage = lazy(async () => ({
  default: (await import("@/features/instructions/instruction-page")).InstructionPage
}));

const SkillsPage = lazy(async () => ({
  default: (await import("@/features/skills/skills-page")).SkillsPage
}));

const AuditPage = lazy(async () => ({
  default: (await import("@/features/audit/audit-page")).AuditPage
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

const HandoverPrintPage = lazy(async () => ({
  default: (await import("@/features/mes/handover-print-page")).HandoverPrintPage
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
                  <Route index element={<Navigate to="/mes" replace />} />
                  <Route path="/mes" element={<MesPage />} />
                  <Route path="/mes/planner" element={<MesPlannerPage />} />
                  <Route path="/mes/planner/handover/:handoverId/print" element={<HandoverPrintPage />} />
                  <Route path="/training" element={<TrainingPage />} />
                  <Route path="/training/skills" element={<SkillsPage />} />
                  <Route path="/training/instructions/:instructionId" element={<InstructionPage />} />
                  <Route path="/audit" element={<AuditPage />} />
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
