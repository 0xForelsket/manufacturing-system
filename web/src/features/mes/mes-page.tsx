import { useMemo, useState, type FormEvent, type ReactElement } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Gauge,
  Minus,
  Play,
  RefreshCw,
  SignalHigh,
  ShieldAlert,
  TrendingDown,
  TrendingUp
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/app/auth-context";
import { isApiRequestError } from "@/lib/api-error";
import {
  mesKpiStatusLabel,
  mesKpiTrendLabel,
  mesWorkOrderOperationStatusLabel,
  mesWorkOrderStatusLabel
} from "@/lib/labels";
import { hasAnySessionPermission, hasSessionPermission } from "@/lib/permissions";
import type {
  MesDispatchBoardResponse,
  MesExceptionCreateResponse,
  MesExceptionItem,
  MesExceptionListResponse,
  MesExceptionUpdateResponse,
  MesKpiItem,
  MesKpiSnapshotResponse,
  MesWorkOrderCreateResponse,
  MesWorkOrderStatusUpdateResponse
} from "@/lib/api-types";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";

function getLineScopes(scopes: Array<{ scopeType: string; scopeValue: string }> | undefined): string[] {
  if (!scopes) {
    return [];
  }
  const lines = scopes.filter((scope) => scope.scopeType === "line").map((scope) => scope.scopeValue);
  return Array.from(new Set(lines));
}

function formatKpiValue(value: number, unit: string): string {
  if (unit === "percent") {
    return `${value.toFixed(1)}%`;
  }
  if (unit === "units_per_hour") {
    return `${Math.round(value)}`;
  }
  return String(value);
}

function formatKpiUnit(unit: string): string {
  if (unit === "percent") {
    return "%";
  }
  if (unit === "units_per_hour") {
    return "units/hr";
  }
  return unit;
}

function statusBadgeClass(status: MesKpiItem["status"]): string {
  if (status === "on_track") {
    return "border-emerald-200 bg-emerald-50 text-emerald-700";
  }
  if (status === "watch") {
    return "border-amber-200 bg-amber-50 text-amber-700";
  }
  return "border-red-200 bg-red-50 text-red-700";
}

function workOrderStatusBadgeClass(status: string): string {
  if (status === "planned") {
    return "border-zinc-300 bg-zinc-100 text-zinc-700";
  }
  if (status === "in_progress") {
    return "border-blue-300 bg-blue-50 text-blue-700";
  }
  if (status === "completed") {
    return "border-emerald-300 bg-emerald-50 text-emerald-700";
  }
  return "border-red-300 bg-red-50 text-red-700";
}

function exceptionStatusBadgeClass(status: string): string {
  if (status === "open") {
    return "border-red-300 bg-red-50 text-red-700";
  }
  if (status === "acknowledged") {
    return "border-amber-300 bg-amber-50 text-amber-700";
  }
  return "border-emerald-300 bg-emerald-50 text-emerald-700";
}

function formatSlaCountdown(targetIso: string | null): string {
  if (!targetIso) {
    return "n/a";
  }

  const diffMinutes = dayjs(targetIso).diff(dayjs(), "minute");
  if (diffMinutes < 0) {
    return `${Math.abs(diffMinutes)}m overdue`;
  }

  const hours = Math.floor(diffMinutes / 60);
  const minutes = diffMinutes % 60;
  if (hours > 0) {
    return `${hours}h ${minutes}m remaining`;
  }

  return `${minutes}m remaining`;
}

function exceptionSlaBadgeClass(targetIso: string | null): string {
  if (!targetIso) {
    return "border-zinc-300 bg-zinc-100 text-zinc-700";
  }

  const overdue = dayjs(targetIso).isBefore(dayjs());
  if (overdue) {
    return "border-red-300 bg-red-50 text-red-700";
  }

  const remainingMinutes = dayjs(targetIso).diff(dayjs(), "minute");
  if (remainingMinutes <= 30) {
    return "border-amber-300 bg-amber-50 text-amber-700";
  }

  return "border-emerald-300 bg-emerald-50 text-emerald-700";
}

function currentExceptionSla(item: MesExceptionItem): { label: string; dueAt: string | null } {
  if (item.status === "resolved") {
    return {
      label: "Resolved",
      dueAt: null
    };
  }

  if (item.status === "open") {
    return {
      label: "Ack SLA",
      dueAt: item.ackDueAt ?? item.resolveDueAt
    };
  }

  return {
    label: "Resolve SLA",
    dueAt: item.resolveDueAt
  };
}

function progressClass(status: MesKpiItem["status"]): string {
  if (status === "on_track") {
    return "bg-emerald-500";
  }
  if (status === "watch") {
    return "bg-amber-500";
  }
  return "bg-red-500";
}

function TrendIcon({ trend }: { trend: MesKpiItem["trend"] }): ReactElement {
  if (trend === "up") {
    return <TrendingUp className="h-3.5 w-3.5 text-emerald-600" />;
  }
  if (trend === "down") {
    return <TrendingDown className="h-3.5 w-3.5 text-red-600" />;
  }
  return <Minus className="h-3.5 w-3.5 text-zinc-500" />;
}

export function MesPage(): ReactElement {
  const { apiFetch, session } = useAuth();
  const queryClient = useQueryClient();

  const lineOptions = useMemo(() => getLineScopes(session?.user.scopes), [session?.user.scopes]);
  const [selectedLineState, setSelectedLineState] = useState("");
  const selectedLine = selectedLineState || lineOptions[0] || "";

  const canPlan = useMemo(() => hasSessionPermission(session, "mes:plan"), [session]);
  const canExecute = useMemo(() => hasSessionPermission(session, "mes:execute"), [session]);
  const canManage = useMemo(() => hasSessionPermission(session, "mes:manage"), [session]);
  const canUseTablet = useMemo(
    () => hasAnySessionPermission(session, ["mes:execute", "mes:manage"]),
    [session]
  );

  const [machineDraft, setMachineDraft] = useState("");
  const [machineFilter, setMachineFilter] = useState("");
  const [windowMinutesDraft, setWindowMinutesDraft] = useState("60");
  const [windowMinutes, setWindowMinutes] = useState("60");
  const [autoRefreshSeconds, setAutoRefreshSeconds] = useState("30");

  const [newOrderCode, setNewOrderCode] = useState("");
  const [newPartNumber, setNewPartNumber] = useState("");
  const [newTargetQuantity, setNewTargetQuantity] = useState("120");
  const [newPriority, setNewPriority] = useState("3");
  const [newDurationMinutes, setNewDurationMinutes] = useState("120");
  const [newDueAt, setNewDueAt] = useState("");
  const [newSchedulerNote, setNewSchedulerNote] = useState("");
  const [newMachineId, setNewMachineId] = useState("M-100");

  const [completionCredentials, setCompletionCredentials] = useState<Record<string, string>>({});
  const [scheduleDrafts, setScheduleDrafts] = useState<Record<string, string>>({});
  const [durationDrafts, setDurationDrafts] = useState<Record<string, string>>({});
  const [dueAtDrafts, setDueAtDrafts] = useState<Record<string, string>>({});
  const [priorityDrafts, setPriorityDrafts] = useState<Record<string, string>>({});
  const [scheduleNoteDrafts, setScheduleNoteDrafts] = useState<Record<string, string>>({});

  const [exceptionType, setExceptionType] = useState("schedule");
  const [exceptionSeverity, setExceptionSeverity] = useState("medium");
  const [exceptionTitle, setExceptionTitle] = useState("");
  const [exceptionDescription, setExceptionDescription] = useState("");
  const [exceptionWorkOrderId, setExceptionWorkOrderId] = useState("");
  const [ackNoteByException, setAckNoteByException] = useState<Record<string, string>>({});
  const [resolveNoteByException, setResolveNoteByException] = useState<Record<string, string>>({});

  const snapshotQuery = useQuery({
    queryKey: ["mes-kpi", selectedLine, machineFilter, windowMinutes],
    enabled: selectedLine.length > 0,
    refetchInterval: autoRefreshSeconds === "off" ? false : Number(autoRefreshSeconds) * 1000,
    refetchIntervalInBackground: true,
    queryFn: () => {
      const params = new URLSearchParams({
        line: selectedLine,
        windowMinutes
      });
      if (machineFilter) {
        params.set("machineId", machineFilter);
      }
      return apiFetch<MesKpiSnapshotResponse>(`/mes/kpis?${params.toString()}`);
    }
  });

  const dispatchQuery = useQuery({
    queryKey: ["mes-dispatch-board", selectedLine],
    enabled: selectedLine.length > 0,
    queryFn: () => {
      const params = new URLSearchParams({
        line: selectedLine
      });
      return apiFetch<MesDispatchBoardResponse>(`/mes/dispatch/board?${params.toString()}`);
    }
  });

  const exceptionsQuery = useQuery({
    queryKey: ["mes-exceptions", selectedLine],
    enabled: selectedLine.length > 0,
    queryFn: () => {
      const params = new URLSearchParams({
        line: selectedLine,
        limit: "25"
      });
      return apiFetch<MesExceptionListResponse>(`/mes/exceptions?${params.toString()}`);
    }
  });

  const createOrderMutation = useMutation({
    mutationFn: () => {
      const parsedTarget = Number.parseInt(newTargetQuantity, 10);
      const targetQuantity = Number.isFinite(parsedTarget) ? Math.max(1, parsedTarget) : 1;
      const parsedPriority = Number.parseInt(newPriority, 10);
      const priority = Number.isFinite(parsedPriority) ? Math.min(5, Math.max(1, parsedPriority)) : 3;
      const parsedDuration = Number.parseInt(newDurationMinutes, 10);
      const plannedDurationMinutes = Number.isFinite(parsedDuration)
        ? Math.min(1_440, Math.max(5, parsedDuration))
        : undefined;
      return apiFetch<MesWorkOrderCreateResponse>("/mes/work-orders", {
        method: "POST",
        body: {
          line: selectedLine,
          machineId: newMachineId.trim() || undefined,
          orderCode: newOrderCode.trim(),
          partNumber: newPartNumber.trim(),
          targetQuantity,
          priority,
          plannedDurationMinutes,
          dueAt: newDueAt ? new Date(newDueAt).toISOString() : undefined,
          schedulerNote: newSchedulerNote.trim() || undefined,
          operations: [
            {
              sequence: 10,
              code: "OP-SETUP",
              name: "Setup and first article"
            },
            {
              sequence: 20,
              code: "OP-RUN",
              name: "Production run"
            }
          ]
        }
      });
    },
    onSuccess: (created) => {
      toast.success("Work order created", {
        description: `${created.orderCode} is now available on ${created.line}.`
      });
      setNewOrderCode("");
      setNewPartNumber("");
      setNewTargetQuantity("120");
      setNewPriority("3");
      setNewDurationMinutes("120");
      setNewDueAt("");
      setNewSchedulerNote("");
      void queryClient.invalidateQueries({ queryKey: ["mes-dispatch-board", selectedLine] });
    },
    onError: (error) => {
      if (isApiRequestError(error)) {
        toast.error("Could not create work order", { description: error.message });
        return;
      }
      toast.error("Could not create work order", { description: "Unexpected error while creating work order." });
    }
  });

  const updateOrderStatusMutation = useMutation({
    mutationFn: (payload: { workOrderId: string; status: "in_progress" | "completed"; credential?: string }) =>
      apiFetch<MesWorkOrderStatusUpdateResponse>(`/mes/work-orders/${payload.workOrderId}/status`, {
        method: "PATCH",
        body: {
          status: payload.status,
          credential: payload.credential
        }
      }),
    onSuccess: (updated) => {
      toast.success("Work order updated", {
        description: `${updated.orderCode} is now ${mesWorkOrderStatusLabel(updated.status)}.`
      });
      setCompletionCredentials((current) => ({ ...current, [updated.workOrderId]: "" }));
      void queryClient.invalidateQueries({ queryKey: ["mes-dispatch-board", selectedLine] });
    },
    onError: (error) => {
      if (isApiRequestError(error)) {
        toast.error("Status update failed", { description: error.message });
        return;
      }
      toast.error("Status update failed", { description: "Unexpected error while updating work order status." });
    }
  });

  const scheduleMutation = useMutation({
    mutationFn: (payload: {
      workOrderId: string;
      scheduledStartAt: string;
      plannedDurationMinutes: string;
      dueAt: string;
      priority: string;
      schedulerNote: string;
    }) => {
      const parsedDuration = Number.parseInt(payload.plannedDurationMinutes, 10);
      const normalizedDuration = Number.isFinite(parsedDuration)
        ? Math.max(5, Math.min(1_440, parsedDuration))
        : null;
      const parsedPriority = Number.parseInt(payload.priority, 10);
      const normalizedPriority = Number.isFinite(parsedPriority)
        ? Math.max(1, Math.min(5, parsedPriority))
        : undefined;

      return apiFetch<MesWorkOrderStatusUpdateResponse>(`/mes/dispatch/work-orders/${payload.workOrderId}/schedule`, {
        method: "PATCH",
        body: {
          scheduledStartAt: payload.scheduledStartAt ? new Date(payload.scheduledStartAt).toISOString() : null,
          plannedDurationMinutes: payload.plannedDurationMinutes ? normalizedDuration : null,
          dueAt: payload.dueAt ? new Date(payload.dueAt).toISOString() : null,
          priority: normalizedPriority,
          schedulerNote: payload.schedulerNote.trim() || null
        }
      });
    },
    onSuccess: (updated) => {
      toast.success("Schedule updated", {
        description: `${updated.orderCode} schedule was updated.`
      });
      void queryClient.invalidateQueries({ queryKey: ["mes-dispatch-board", selectedLine] });
    },
    onError: (error) => {
      if (isApiRequestError(error)) {
        toast.error("Schedule update failed", { description: error.message });
        return;
      }
      toast.error("Schedule update failed", { description: "Unexpected error while updating schedule." });
    }
  });

  const exceptionCreateMutation = useMutation({
    mutationFn: () =>
      apiFetch<MesExceptionCreateResponse>("/mes/exceptions", {
        method: "POST",
        body: {
          line: selectedLine,
          machineId: machineFilter.trim() || undefined,
          workOrderId: exceptionWorkOrderId.trim() || undefined,
          type: exceptionType.trim(),
          severity: exceptionSeverity,
          title: exceptionTitle.trim(),
          description: exceptionDescription.trim() || undefined
        }
      }),
    onSuccess: (created) => {
      toast.success("Exception raised", {
        description: `${created.title} is now ${created.status}.`
      });
      setExceptionTitle("");
      setExceptionDescription("");
      setExceptionWorkOrderId("");
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: ["mes-exceptions", selectedLine] }),
        queryClient.invalidateQueries({ queryKey: ["mes-dispatch-board", selectedLine] })
      ]);
    },
    onError: (error) => {
      if (isApiRequestError(error)) {
        toast.error("Could not raise exception", { description: error.message });
        return;
      }
      toast.error("Could not raise exception", {
        description: "Unexpected error while creating exception."
      });
    }
  });

  const exceptionAcknowledgeMutation = useMutation({
    mutationFn: (payload: { exceptionId: string; acknowledgementNote?: string }) =>
      apiFetch<MesExceptionUpdateResponse>(`/mes/exceptions/${payload.exceptionId}/acknowledge`, {
        method: "PATCH",
        body: {
          acknowledgementNote: payload.acknowledgementNote
        }
      }),
    onSuccess: (updated) => {
      toast.success("Exception acknowledged", {
        description: `${updated.title} is now acknowledged.`
      });
      setAckNoteByException((current) => ({ ...current, [updated.exceptionId]: "" }));
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: ["mes-exceptions", selectedLine] }),
        queryClient.invalidateQueries({ queryKey: ["mes-dispatch-board", selectedLine] })
      ]);
    },
    onError: (error) => {
      if (isApiRequestError(error)) {
        toast.error("Acknowledge failed", { description: error.message });
        return;
      }
      toast.error("Acknowledge failed", {
        description: "Unexpected error while acknowledging exception."
      });
    }
  });

  const exceptionResolveMutation = useMutation({
    mutationFn: (payload: { exceptionId: string; resolutionNote: string }) =>
      apiFetch<MesExceptionUpdateResponse>(`/mes/exceptions/${payload.exceptionId}/resolve`, {
        method: "PATCH",
        body: {
          resolutionNote: payload.resolutionNote
        }
      }),
    onSuccess: (updated) => {
      toast.success("Exception resolved", {
        description: `${updated.title} is now resolved.`
      });
      setResolveNoteByException((current) => ({ ...current, [updated.exceptionId]: "" }));
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: ["mes-exceptions", selectedLine] }),
        queryClient.invalidateQueries({ queryKey: ["mes-dispatch-board", selectedLine] })
      ]);
    },
    onError: (error) => {
      if (isApiRequestError(error)) {
        toast.error("Resolve failed", { description: error.message });
        return;
      }
      toast.error("Resolve failed", {
        description: "Unexpected error while resolving exception."
      });
    }
  });

  const kpiErrorMessage = useMemo(() => {
    if (!snapshotQuery.error) {
      return null;
    }

    if (isApiRequestError(snapshotQuery.error)) {
      return snapshotQuery.error.message;
    }

    return "Unexpected error while loading KPI snapshot.";
  }, [snapshotQuery.error]);

  const dispatchErrorMessage = useMemo(() => {
    if (!dispatchQuery.error) {
      return null;
    }

    if (isApiRequestError(dispatchQuery.error)) {
      return dispatchQuery.error.message;
    }

    return "Unexpected error while loading dispatch board.";
  }, [dispatchQuery.error]);

  const exceptionsErrorMessage = useMemo(() => {
    if (!exceptionsQuery.error) {
      return null;
    }

    if (isApiRequestError(exceptionsQuery.error)) {
      return exceptionsQuery.error.message;
    }

    return "Unexpected error while loading exceptions.";
  }, [exceptionsQuery.error]);

  const snapshot = snapshotQuery.data;
  const dispatchBoard = dispatchQuery.data;
  const exceptionItems = exceptionsQuery.data?.items ?? [];

  function handleApplyFilters(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const parsedWindow = Number.parseInt(windowMinutesDraft, 10);
    const normalizedWindow = Number.isFinite(parsedWindow) ? Math.min(720, Math.max(5, parsedWindow)) : 60;
    setWindowMinutesDraft(String(normalizedWindow));
    setWindowMinutes(String(normalizedWindow));
    setMachineFilter(machineDraft.trim());
  }

  function handleCreateWorkOrder(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (!selectedLine || !newOrderCode.trim() || !newPartNumber.trim()) {
      return;
    }
    void createOrderMutation.mutateAsync();
  }

  if (lineOptions.length === 0) {
    return (
      <Alert variant="destructive">
        <AlertTriangle />
        <AlertTitle>No line scope available</AlertTitle>
        <AlertDescription>MES dashboard requires at least one assigned line scope.</AlertDescription>
      </Alert>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-zinc-950">MES Control Deck</h1>
          <p className="text-sm text-zinc-600">KPI pulse and dispatch execution in one line-level board.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canPlan ? (
            <Button asChild type="button" variant="secondary" size="sm">
              <Link to="/mes/planner">Open Planner Grid</Link>
            </Button>
          ) : null}
          {canUseTablet ? (
            <Button asChild type="button" variant="secondary" size="sm">
              <Link to="/mes/tablet">Open Tablet Mode</Link>
            </Button>
          ) : null}
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="gap-2"
            onClick={() => {
              void snapshotQuery.refetch();
              void dispatchQuery.refetch();
              void exceptionsQuery.refetch();
            }}
          >
            <RefreshCw className="h-4 w-4" />
            Refresh
          </Button>
        </div>
      </div>

      <Card className="border-zinc-200 bg-gradient-to-br from-zinc-50 via-white to-emerald-50">
        <CardHeader>
          <CardTitle className="text-base">KPI Filter Window</CardTitle>
          <CardDescription>Control line, machine focus, lookback range, and refresh cadence.</CardDescription>
        </CardHeader>
        <CardContent>
          <form className="grid gap-3 md:grid-cols-[1fr_1fr_160px_160px_auto]" onSubmit={handleApplyFilters}>
            <div className="space-y-2">
              <Label htmlFor="mes-line-filter">Line</Label>
              <Select value={selectedLine} onValueChange={setSelectedLineState}>
                <SelectTrigger id="mes-line-filter" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {lineOptions.map((line) => (
                    <SelectItem key={line} value={line}>
                      {line}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="mes-machine-filter">Machine (optional)</Label>
              <Input
                id="mes-machine-filter"
                value={machineDraft}
                onChange={(event) => setMachineDraft(event.target.value)}
                placeholder="e.g. M-100"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="mes-window-filter">Window (min)</Label>
              <Input
                id="mes-window-filter"
                type="number"
                min={5}
                max={720}
                step={5}
                value={windowMinutesDraft}
                onChange={(event) => setWindowMinutesDraft(event.target.value)}
                required
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="mes-auto-refresh">Auto Refresh</Label>
              <Select value={autoRefreshSeconds} onValueChange={setAutoRefreshSeconds}>
                <SelectTrigger id="mes-auto-refresh" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="off">Off</SelectItem>
                  <SelectItem value="15">15s</SelectItem>
                  <SelectItem value="30">30s</SelectItem>
                  <SelectItem value="60">60s</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex items-end">
              <Button type="submit" className="w-full md:w-auto">Apply Filters</Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Card>
          <CardContent className="py-4">
            <p className="text-xs uppercase tracking-wide text-zinc-500">On Track</p>
            <p className="mt-1 text-2xl font-semibold text-emerald-700">{snapshot?.summary.onTrack ?? 0}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="py-4">
            <p className="text-xs uppercase tracking-wide text-zinc-500">Watch</p>
            <p className="mt-1 text-2xl font-semibold text-amber-700">{snapshot?.summary.watch ?? 0}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="py-4">
            <p className="text-xs uppercase tracking-wide text-zinc-500">Off Track</p>
            <p className="mt-1 text-2xl font-semibold text-red-700">{snapshot?.summary.offTrack ?? 0}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="py-4">
            <p className="text-xs uppercase tracking-wide text-zinc-500">Source</p>
            <p className="mt-1 flex items-center gap-2 text-sm font-semibold text-zinc-900">
              <SignalHigh className="h-4 w-4 text-zinc-500" />
              {snapshot?.source.driver ?? "n/a"}
            </p>
            <p className="mt-1 text-[11px] text-zinc-500">
              Attempts {snapshot?.source.attempts ?? 0}/{snapshot?.source.maxAttempts ?? 0} · Timeout {snapshot?.source.timeoutMs ?? 0}ms
            </p>
          </CardContent>
        </Card>
      </div>

      {snapshotQuery.isFetching ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          <Skeleton className="h-48 w-full" />
          <Skeleton className="h-48 w-full" />
          <Skeleton className="h-48 w-full" />
        </div>
      ) : null}

      {kpiErrorMessage ? (
        <Alert variant="destructive">
          <AlertTitle>Snapshot unavailable</AlertTitle>
          <AlertDescription>{kpiErrorMessage}</AlertDescription>
        </Alert>
      ) : null}

      {snapshot?.items.length ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {snapshot.items.map((item) => {
            const progress = item.target > 0 ? Math.max(0, Math.min(100, (item.value / item.target) * 100)) : 0;
            return (
              <Card key={item.kpiKey} className="border-zinc-200">
                <CardHeader className="pb-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <CardTitle className="text-base">{item.label}</CardTitle>
                      <CardDescription className="mt-1 text-[11px] uppercase tracking-wide">
                        {item.kpiKey.replaceAll("_", " ")}
                      </CardDescription>
                    </div>
                    <Badge variant="outline" className={statusBadgeClass(item.status)}>
                      {mesKpiStatusLabel(item.status)}
                    </Badge>
                  </div>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="flex items-end justify-between gap-2">
                    <div className="flex items-end gap-2">
                      <p className="text-3xl font-semibold text-zinc-950">{formatKpiValue(item.value, item.unit)}</p>
                      <p className="pb-1 text-xs text-zinc-500">{formatKpiUnit(item.unit)}</p>
                    </div>
                    <div className="flex items-center gap-1 text-xs text-zinc-600">
                      <TrendIcon trend={item.trend} />
                      {mesKpiTrendLabel(item.trend)}
                    </div>
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] text-zinc-500">
                      <span>Target {formatKpiValue(item.target, item.unit)}</span>
                      <span>{progress.toFixed(0)}%</span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-zinc-200">
                      <div className={`h-full ${progressClass(item.status)}`} style={{ width: `${progress}%` }} />
                    </div>
                  </div>

                  <p className="text-[11px] text-zinc-500">
                    {item.machineId ? `Machine ${item.machineId}` : "Line aggregate"} · {dayjs(item.capturedAt).format("MMM D, YYYY h:mm A")}
                  </p>
                </CardContent>
              </Card>
            );
          })}
        </div>
      ) : (
        <Card className="border-dashed">
          <CardContent className="py-10 text-center text-sm text-zinc-500">
            <Gauge className="mx-auto mb-2 h-5 w-5 text-zinc-400" />
            No KPI items in the current view.
          </CardContent>
        </Card>
      )}

      <p className="text-xs text-zinc-500">
        Snapshot captured {snapshot ? dayjs(snapshot.capturedAt).format("MMM D, YYYY h:mm:ss A") : "n/a"} for {selectedLine}
        {snapshot?.machineId ? ` · machine ${snapshot.machineId}` : ""}.
      </p>

      <div className="grid gap-6 xl:grid-cols-[0.9fr_1.1fr]">
        <Card className="h-fit">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ClipboardList className="h-5 w-5" />
              Dispatch Control
            </CardTitle>
            <CardDescription>Create and schedule work orders for the selected line.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {canPlan ? (
              <form className="space-y-4" onSubmit={handleCreateWorkOrder}>
                <div className="space-y-2">
                  <Label htmlFor="mes-order-code">Order Code</Label>
                  <Input
                    id="mes-order-code"
                    value={newOrderCode}
                    onChange={(event) => setNewOrderCode(event.target.value)}
                    placeholder="WO-2026-0001"
                    required
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="mes-part-number">Part Number</Label>
                  <Input
                    id="mes-part-number"
                    value={newPartNumber}
                    onChange={(event) => setNewPartNumber(event.target.value)}
                    placeholder="PN-ALPHA-01"
                    required
                  />
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="mes-target-qty">Target Qty</Label>
                    <Input
                      id="mes-target-qty"
                      type="number"
                      min={1}
                      value={newTargetQuantity}
                      onChange={(event) => setNewTargetQuantity(event.target.value)}
                      required
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="mes-machine-id">Machine</Label>
                    <Input
                      id="mes-machine-id"
                      value={newMachineId}
                      onChange={(event) => setNewMachineId(event.target.value)}
                      placeholder="M-100"
                    />
                  </div>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="mes-order-priority">Priority (1-5)</Label>
                    <Input
                      id="mes-order-priority"
                      type="number"
                      min={1}
                      max={5}
                      value={newPriority}
                      onChange={(event) => setNewPriority(event.target.value)}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="mes-order-duration">Planned Duration (min)</Label>
                    <Input
                      id="mes-order-duration"
                      type="number"
                      min={5}
                      max={1440}
                      value={newDurationMinutes}
                      onChange={(event) => setNewDurationMinutes(event.target.value)}
                    />
                  </div>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="mes-order-due-at">Due At (optional)</Label>
                  <Input
                    id="mes-order-due-at"
                    type="datetime-local"
                    value={newDueAt}
                    onChange={(event) => setNewDueAt(event.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="mes-order-note">Scheduler Note (optional)</Label>
                  <Textarea
                    id="mes-order-note"
                    value={newSchedulerNote}
                    onChange={(event) => setNewSchedulerNote(event.target.value)}
                    placeholder="Changeover notes, constraints, or risk callouts."
                    rows={2}
                  />
                </div>
                <Button type="submit" className="w-full" disabled={createOrderMutation.isPending}>
                  {createOrderMutation.isPending ? "Creating..." : "Create Work Order"}
                </Button>
              </form>
            ) : (
              <p className="text-sm text-zinc-600">Planning controls are hidden for roles without MES planning permission.</p>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <Card>
                <CardContent className="py-3">
                  <p className="text-xs uppercase tracking-wide text-zinc-500">Planned</p>
                  <p className="mt-1 text-xl font-semibold text-zinc-900">{dispatchBoard?.summary.planned ?? 0}</p>
                </CardContent>
              </Card>
                <Card>
                  <CardContent className="py-3">
                    <p className="text-xs uppercase tracking-wide text-zinc-500">In Progress</p>
                    <p className="mt-1 text-xl font-semibold text-zinc-900">{dispatchBoard?.summary.inProgress ?? 0}</p>
                  </CardContent>
                </Card>
                <Card>
                  <CardContent className="py-3">
                    <p className="text-xs uppercase tracking-wide text-zinc-500">Late Planned</p>
                    <p className="mt-1 text-xl font-semibold text-red-700">{dispatchBoard?.summary.latePlanned ?? 0}</p>
                  </CardContent>
                </Card>
                <Card>
                  <CardContent className="py-3">
                    <p className="text-xs uppercase tracking-wide text-zinc-500">Conflicted</p>
                    <p className="mt-1 text-xl font-semibold text-amber-700">{dispatchBoard?.summary.conflicted ?? 0}</p>
                  </CardContent>
                </Card>
              </div>
            </CardContent>
          </Card>

        <Card>
          <CardHeader>
            <CardTitle>Line Dispatch Board</CardTitle>
            <CardDescription>Execution queue for {selectedLine}.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {dispatchQuery.isFetching ? (
              <>
                <Skeleton className="h-24 w-full" />
                <Skeleton className="h-24 w-full" />
              </>
            ) : null}

            {dispatchErrorMessage ? (
              <Alert variant="destructive">
                <AlertTitle>Dispatch unavailable</AlertTitle>
                <AlertDescription>{dispatchErrorMessage}</AlertDescription>
              </Alert>
            ) : null}

            {dispatchBoard?.items.length ? (
              dispatchBoard.items.map((item) => (
                <div key={item.workOrderId} className="rounded-lg border border-zinc-200 bg-zinc-50 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-zinc-900">{item.orderCode}</p>
                    <div className="flex flex-wrap gap-2">
                      <Badge variant="outline" className={workOrderStatusBadgeClass(item.status)}>
                        {mesWorkOrderStatusLabel(item.status)}
                      </Badge>
                      <Badge variant="secondary">P{item.priority}</Badge>
                      {item.isLate ? (
                        <Badge variant="outline" className="border-red-300 bg-red-50 text-red-700">
                          Late
                        </Badge>
                      ) : null}
                      {item.conflictWorkOrderIds.length > 0 ? (
                        <Badge variant="outline" className="border-amber-300 bg-amber-50 text-amber-700">
                          Conflict
                        </Badge>
                      ) : null}
                    </div>
                  </div>
                  <p className="mt-1 text-xs text-zinc-600">
                    {item.partNumber} · target {item.targetQuantity} · produced {item.producedQuantity} · scrap {item.scrapQuantity}
                  </p>
                  <p className="mt-1 text-[11px] text-zinc-500">
                    Machine {item.machineId ?? "unassigned"} · scheduled{" "}
                    {item.scheduledStartAt ? dayjs(item.scheduledStartAt).format("MMM D, h:mm A") : "not set"}
                    {item.scheduledEndAt ? ` - ${dayjs(item.scheduledEndAt).format("h:mm A")}` : ""}
                    {" · "}duration {item.plannedDurationMinutes ?? "n/a"} min
                    {" · "}due {item.dueAt ? dayjs(item.dueAt).format("MMM D, h:mm A") : "not set"}
                  </p>
                  {item.schedulerNote ? (
                    <p className="mt-1 text-[11px] text-zinc-500">Planner note: {item.schedulerNote}</p>
                  ) : null}
                  {item.conflictWorkOrderIds.length > 0 ? (
                    <p className="mt-1 text-[11px] text-amber-700">
                      Conflicts with: {item.conflictWorkOrderIds.join(", ")}
                    </p>
                  ) : null}

                  <div className="mt-2 flex flex-wrap gap-2">
                    {item.operations.map((operation) => (
                      <Badge key={operation.operationId} variant="secondary" className="text-[10px]">
                        {operation.sequence} {operation.code} · {mesWorkOrderOperationStatusLabel(operation.status)}
                      </Badge>
                    ))}
                  </div>

                  <div className="mt-3 grid gap-2 md:grid-cols-[auto_auto_1fr]">
                    {canExecute && item.status === "planned" ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="gap-1"
                        disabled={updateOrderStatusMutation.isPending}
                        onClick={() =>
                          void updateOrderStatusMutation.mutateAsync({
                            workOrderId: item.workOrderId,
                            status: "in_progress"
                          })
                        }
                      >
                        <Play className="h-3.5 w-3.5" />
                        Start
                      </Button>
                    ) : null}

                    {canExecute && item.status === "in_progress" ? (
                      <Button
                        type="button"
                        size="sm"
                        className="gap-1"
                        disabled={updateOrderStatusMutation.isPending}
                        onClick={() =>
                          void updateOrderStatusMutation.mutateAsync({
                            workOrderId: item.workOrderId,
                            status: "completed",
                            credential: completionCredentials[item.workOrderId]
                          })
                        }
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Complete
                      </Button>
                    ) : null}

                    {canExecute && item.status === "in_progress" ? (
                      <Input
                        id={`mes-complete-credential-${item.workOrderId}`}
                        type="password"
                        value={completionCredentials[item.workOrderId] ?? ""}
                        onChange={(event) =>
                          setCompletionCredentials((current) => ({
                            ...current,
                            [item.workOrderId]: event.target.value
                          }))
                        }
                        placeholder="PIN for completion signature"
                      />
                    ) : null}

                    {canPlan ? (
                      <div className="md:col-span-3 grid gap-2">
                        <div className="grid gap-2 sm:grid-cols-2">
                          <Input
                            id={`mes-schedule-${item.workOrderId}`}
                            type="datetime-local"
                            value={
                              scheduleDrafts[item.workOrderId] ??
                              (item.scheduledStartAt ? dayjs(item.scheduledStartAt).format("YYYY-MM-DDTHH:mm") : "")
                            }
                            onChange={(event) =>
                              setScheduleDrafts((current) => ({
                                ...current,
                                [item.workOrderId]: event.target.value
                              }))
                            }
                          />
                          <Input
                            id={`mes-due-at-${item.workOrderId}`}
                            type="datetime-local"
                            value={
                              dueAtDrafts[item.workOrderId] ??
                              (item.dueAt ? dayjs(item.dueAt).format("YYYY-MM-DDTHH:mm") : "")
                            }
                            onChange={(event) =>
                              setDueAtDrafts((current) => ({
                                ...current,
                                [item.workOrderId]: event.target.value
                              }))
                            }
                            placeholder="Due at"
                          />
                        </div>
                        <div className="grid gap-2 sm:grid-cols-[120px_160px_1fr_auto]">
                          <Input
                            id={`mes-priority-${item.workOrderId}`}
                            type="number"
                            min={1}
                            max={5}
                            value={priorityDrafts[item.workOrderId] ?? String(item.priority)}
                            onChange={(event) =>
                              setPriorityDrafts((current) => ({
                                ...current,
                                [item.workOrderId]: event.target.value
                              }))
                            }
                          />
                          <Input
                            id={`mes-duration-${item.workOrderId}`}
                            type="number"
                            min={5}
                            max={1440}
                            value={durationDrafts[item.workOrderId] ?? String(item.plannedDurationMinutes ?? "")}
                            onChange={(event) =>
                              setDurationDrafts((current) => ({
                                ...current,
                                [item.workOrderId]: event.target.value
                              }))
                            }
                            placeholder="Duration min"
                          />
                          <Input
                            id={`mes-schedule-note-${item.workOrderId}`}
                            value={scheduleNoteDrafts[item.workOrderId] ?? item.schedulerNote ?? ""}
                            onChange={(event) =>
                              setScheduleNoteDrafts((current) => ({
                                ...current,
                                [item.workOrderId]: event.target.value
                              }))
                            }
                            placeholder="Planner note"
                          />
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={scheduleMutation.isPending}
                          onClick={() =>
                            void scheduleMutation.mutateAsync({
                              workOrderId: item.workOrderId,
                              scheduledStartAt:
                                scheduleDrafts[item.workOrderId] ??
                                (item.scheduledStartAt ? dayjs(item.scheduledStartAt).format("YYYY-MM-DDTHH:mm") : ""),
                              plannedDurationMinutes:
                                durationDrafts[item.workOrderId] ??
                                (item.plannedDurationMinutes ? String(item.plannedDurationMinutes) : ""),
                              dueAt:
                                dueAtDrafts[item.workOrderId] ??
                                (item.dueAt ? dayjs(item.dueAt).format("YYYY-MM-DDTHH:mm") : ""),
                              priority: priorityDrafts[item.workOrderId] ?? String(item.priority),
                              schedulerNote: scheduleNoteDrafts[item.workOrderId] ?? item.schedulerNote ?? ""
                            })
                          }
                        >
                          Update Schedule
                        </Button>
                        </div>
                      </div>
                    ) : null}
                  </div>
                </div>
              ))
            ) : (
              <div className="rounded-lg border border-dashed border-zinc-300 px-4 py-8 text-center text-sm text-zinc-500">
                No work orders in this dispatch view.
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ShieldAlert className="h-5 w-5" />
            Exception Inbox
          </CardTitle>
          <CardDescription>Track live line exceptions, acknowledge risk, and close with resolution notes.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {canExecute ? (
            <div className="grid gap-3 rounded-lg border border-zinc-200 bg-zinc-50 p-4 md:grid-cols-[140px_140px_1fr_1fr_auto]">
              <Select value={exceptionType} onValueChange={setExceptionType}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="schedule">Schedule</SelectItem>
                  <SelectItem value="quality">Quality</SelectItem>
                  <SelectItem value="material">Material</SelectItem>
                  <SelectItem value="downtime">Downtime</SelectItem>
                  <SelectItem value="safety">Safety</SelectItem>
                </SelectContent>
              </Select>
              <Select value={exceptionSeverity} onValueChange={setExceptionSeverity}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="low">Low</SelectItem>
                  <SelectItem value="medium">Medium</SelectItem>
                  <SelectItem value="high">High</SelectItem>
                  <SelectItem value="critical">Critical</SelectItem>
                </SelectContent>
              </Select>
              <Input
                placeholder="Exception title"
                value={exceptionTitle}
                onChange={(event) => setExceptionTitle(event.target.value)}
              />
              <Input
                placeholder="Work order ID (optional)"
                value={exceptionWorkOrderId}
                onChange={(event) => setExceptionWorkOrderId(event.target.value)}
              />
              <Button
                type="button"
                disabled={exceptionCreateMutation.isPending || !exceptionTitle.trim()}
                onClick={() => void exceptionCreateMutation.mutateAsync()}
              >
                Raise
              </Button>
              <div className="md:col-span-5">
                <Textarea
                  placeholder="Optional description"
                  value={exceptionDescription}
                  onChange={(event) => setExceptionDescription(event.target.value)}
                  rows={2}
                />
              </div>
            </div>
          ) : (
            <p className="text-sm text-zinc-600">
              Exception creation requires MES execution permission.
            </p>
          )}

          {exceptionsQuery.isFetching ? (
            <>
              <Skeleton className="h-20 w-full" />
              <Skeleton className="h-20 w-full" />
            </>
          ) : null}

          {exceptionsErrorMessage ? (
            <Alert variant="destructive">
              <AlertTitle>Exceptions unavailable</AlertTitle>
              <AlertDescription>{exceptionsErrorMessage}</AlertDescription>
            </Alert>
          ) : null}

          {exceptionItems.length > 0 ? (
            <div className="space-y-3">
              {exceptionItems.map((item) => {
                const sla = currentExceptionSla(item);
                return (
                  <div key={item.exceptionId} className="rounded-lg border border-zinc-200 bg-white p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold text-zinc-900">{item.title}</p>
                        <p className="text-xs text-zinc-600">
                          {item.type} · severity {item.severity} · raised {dayjs(item.createdAt).format("MMM D, h:mm A")}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="outline" className={exceptionStatusBadgeClass(item.status)}>
                          {item.status}
                        </Badge>
                        <Badge variant="outline" className={exceptionSlaBadgeClass(sla.dueAt)}>
                          {sla.label}: {formatSlaCountdown(sla.dueAt)}
                        </Badge>
                        {item.escalationLevel > 0 ? (
                          <Badge variant="outline" className="border-violet-300 bg-violet-50 text-violet-700">
                            Esc L{item.escalationLevel}
                          </Badge>
                        ) : null}
                      </div>
                    </div>
                    {item.description ? (
                      <p className="mt-2 text-xs text-zinc-600">{item.description}</p>
                    ) : null}
                    <p className="mt-1 text-[11px] text-zinc-500">
                      Machine {item.machineId ?? "n/a"} · Work order {item.workOrderId ?? "n/a"} · Last escalated{" "}
                      {item.lastEscalatedAt ? dayjs(item.lastEscalatedAt).format("MMM D, h:mm A") : "never"}
                    </p>

                    {canExecute && item.status === "open" ? (
                      <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_auto]">
                        <Input
                          value={ackNoteByException[item.exceptionId] ?? ""}
                          onChange={(event) =>
                            setAckNoteByException((current) => ({
                              ...current,
                              [item.exceptionId]: event.target.value
                            }))
                          }
                          placeholder="Acknowledgement note (optional)"
                        />
                        <Button
                          type="button"
                          variant="outline"
                          disabled={exceptionAcknowledgeMutation.isPending}
                          onClick={() =>
                            void exceptionAcknowledgeMutation.mutateAsync({
                              exceptionId: item.exceptionId,
                              acknowledgementNote: ackNoteByException[item.exceptionId]?.trim() || undefined
                            })
                          }
                        >
                          Acknowledge
                        </Button>
                      </div>
                    ) : null}

                    {canManage && item.status !== "resolved" ? (
                      <div className="mt-2 grid gap-2 sm:grid-cols-[1fr_auto]">
                        <Input
                          value={resolveNoteByException[item.exceptionId] ?? ""}
                          onChange={(event) =>
                            setResolveNoteByException((current) => ({
                              ...current,
                              [item.exceptionId]: event.target.value
                            }))
                          }
                          placeholder="Resolution note (required)"
                        />
                        <Button
                          type="button"
                          disabled={
                            exceptionResolveMutation.isPending ||
                            !(resolveNoteByException[item.exceptionId]?.trim() || "").length
                          }
                          onClick={() =>
                            void exceptionResolveMutation.mutateAsync({
                              exceptionId: item.exceptionId,
                              resolutionNote: resolveNoteByException[item.exceptionId]?.trim() ?? ""
                            })
                          }
                        >
                          Resolve
                        </Button>
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="rounded-lg border border-dashed border-zinc-300 px-4 py-8 text-center text-sm text-zinc-500">
              No active exceptions for {selectedLine}.
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
