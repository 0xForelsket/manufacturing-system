import { useMemo, useState, type ReactElement } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";
import { CheckCircle2, Play, RefreshCw, ScanLine, ShieldAlert, TriangleAlert } from "lucide-react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { useAuth } from "@/app/auth-context";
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
import { isApiRequestError } from "@/lib/api-error";
import {
  mesWorkOrderOperationStatusLabel,
  mesWorkOrderStatusLabel
} from "@/lib/labels";
import { hasSessionPermission } from "@/lib/permissions";
import type {
  MesDispatchBoardResponse,
  MesDowntimeCloseResponse,
  MesDowntimeCreateResponse,
  MesExceptionCreateResponse,
  MesExceptionItem,
  MesExceptionListResponse,
  MesExceptionUpdateResponse,
  MesGenealogyResponse,
  MesLotConsumptionCreateResponse,
  MesMaterialLotListResponse,
  MesNonconformanceCreateResponse,
  MesNonconformanceListResponse,
  MesNonconformanceUpdateResponse,
  MesOeeSummaryResponse,
  MesOperationUpdateResponse,
  MesProductionEventCreateResponse,
  MesQualityCheckCreateResponse,
  MesQualityCheckListResponse,
  MesWorkOrderOperationStatus,
  MesWorkOrderStatusUpdateResponse
} from "@/lib/api-types";

function getLineScopes(scopes: Array<{ scopeType: string; scopeValue: string }> | undefined): string[] {
  if (!scopes) {
    return [];
  }
  const lines = scopes.filter((scope) => scope.scopeType === "line").map((scope) => scope.scopeValue);
  return Array.from(new Set(lines));
}

function nonconformanceBadgeClass(status: string): string {
  if (status === "open") {
    return "border-red-300 bg-red-50 text-red-700";
  }
  if (status === "contained") {
    return "border-amber-300 bg-amber-50 text-amber-700";
  }
  if (status === "resolved") {
    return "border-blue-300 bg-blue-50 text-blue-700";
  }
  return "border-emerald-300 bg-emerald-50 text-emerald-700";
}

function exceptionBadgeClass(status: string): string {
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
    return `${hours}h ${minutes}m left`;
  }

  return `${minutes}m left`;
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

function nextOperationStatuses(status: MesWorkOrderOperationStatus): MesWorkOrderOperationStatus[] {
  if (status === "planned") {
    return ["in_progress", "completed", "skipped"];
  }
  if (status === "in_progress") {
    return ["completed", "skipped"];
  }
  return [];
}

export function MesTabletPage(): ReactElement {
  const { apiFetch, session } = useAuth();
  const queryClient = useQueryClient();

  const lineOptions = useMemo(() => getLineScopes(session?.user.scopes), [session?.user.scopes]);
  const [selectedLineState, setSelectedLineState] = useState("");
  const selectedLine = selectedLineState || lineOptions[0] || "";

  const canPlan = useMemo(() => hasSessionPermission(session, "mes:plan"), [session]);
  const canExecute = useMemo(() => hasSessionPermission(session, "mes:execute"), [session]);
  const canManage = useMemo(() => hasSessionPermission(session, "mes:manage"), [session]);

  const [selectedWorkOrderId, setSelectedWorkOrderId] = useState("");
  const [completionCredentials, setCompletionCredentials] = useState<Record<string, string>>({});

  const [eventTypeByWorkOrder, setEventTypeByWorkOrder] = useState<Record<string, "good_count" | "scrap_count" | "note">>({});
  const [eventQuantityByWorkOrder, setEventQuantityByWorkOrder] = useState<Record<string, string>>({});
  const [eventNoteByWorkOrder, setEventNoteByWorkOrder] = useState<Record<string, string>>({});

  const [lotByWorkOrder, setLotByWorkOrder] = useState<Record<string, string>>({});
  const [lotQtyByWorkOrder, setLotQtyByWorkOrder] = useState<Record<string, string>>({});

  const [downtimeReasonCode, setDowntimeReasonCode] = useState("jam");
  const [downtimeComment, setDowntimeComment] = useState("");
  const [downtimeWorkOrderId, setDowntimeWorkOrderId] = useState("");
  const [downtimeMachineId, setDowntimeMachineId] = useState("");
  const [downtimeEvents, setDowntimeEvents] = useState<MesDowntimeCreateResponse[]>([]);

  const [qualityCheckpoint, setQualityCheckpoint] = useState("");
  const [qualityResult, setQualityResult] = useState<"pass" | "fail" | "hold">("pass");
  const [qualityValue, setQualityValue] = useState("");
  const [qualityUnit, setQualityUnit] = useState("");
  const [qualityNote, setQualityNote] = useState("");
  const [qualityWorkOrderId, setQualityWorkOrderId] = useState("");

  const [nonconformanceCategory, setNonconformanceCategory] = useState("process");
  const [nonconformanceSeverity, setNonconformanceSeverity] = useState("medium");
  const [nonconformanceDescription, setNonconformanceDescription] = useState("");
  const [nonconformanceWorkOrderId, setNonconformanceWorkOrderId] = useState("");
  const [nonconformanceLotId, setNonconformanceLotId] = useState("");
  const [dispositionByNonconformance, setDispositionByNonconformance] = useState<Record<string, string>>({});
  const [nextStatusByNonconformance, setNextStatusByNonconformance] = useState<Record<string, "contained" | "resolved" | "closed">>({});

  const [exceptionType, setExceptionType] = useState("downtime");
  const [exceptionSeverity, setExceptionSeverity] = useState("high");
  const [exceptionTitle, setExceptionTitle] = useState("");
  const [exceptionDescription, setExceptionDescription] = useState("");
  const [exceptionWorkOrderId, setExceptionWorkOrderId] = useState("");
  const [exceptionMachineId, setExceptionMachineId] = useState("");
  const [ackNoteByException, setAckNoteByException] = useState<Record<string, string>>({});
  const [resolveNoteByException, setResolveNoteByException] = useState<Record<string, string>>({});

  const [genealogyWorkOrderId, setGenealogyWorkOrderId] = useState("");

  const dispatchQuery = useQuery({
    queryKey: ["mes-tablet-dispatch", selectedLine],
    enabled: selectedLine.length > 0,
    queryFn: () => {
      const params = new URLSearchParams({
        line: selectedLine,
        includeCompleted: "true",
        limit: "60"
      });
      return apiFetch<MesDispatchBoardResponse>(`/mes/dispatch/board?${params.toString()}`);
    }
  });

  const oeeQuery = useQuery({
    queryKey: ["mes-tablet-oee", selectedLine],
    enabled: selectedLine.length > 0,
    queryFn: () =>
      apiFetch<MesOeeSummaryResponse>(
        `/mes/oee/summary?${new URLSearchParams({ line: selectedLine, windowMinutes: "120" }).toString()}`
      )
  });

  const qualityQuery = useQuery({
    queryKey: ["mes-tablet-quality", selectedLine],
    enabled: selectedLine.length > 0,
    queryFn: () =>
      apiFetch<MesQualityCheckListResponse>(
        `/mes/quality-checks?${new URLSearchParams({ line: selectedLine, limit: "20" }).toString()}`
      )
  });

  const nonconformanceQuery = useQuery({
    queryKey: ["mes-tablet-nonconformances", selectedLine],
    enabled: selectedLine.length > 0,
    queryFn: () =>
      apiFetch<MesNonconformanceListResponse>(
        `/mes/nonconformances?${new URLSearchParams({ line: selectedLine, limit: "25" }).toString()}`
      )
  });

  const exceptionsQuery = useQuery({
    queryKey: ["mes-tablet-exceptions", selectedLine],
    enabled: selectedLine.length > 0,
    queryFn: () =>
      apiFetch<MesExceptionListResponse>(
        `/mes/exceptions?${new URLSearchParams({ line: selectedLine, limit: "25" }).toString()}`
      )
  });

  const lotsQuery = useQuery({
    queryKey: ["mes-tablet-lots", selectedLine],
    enabled: selectedLine.length > 0,
    queryFn: () =>
      apiFetch<MesMaterialLotListResponse>(
        `/mes/material-lots?${new URLSearchParams({ line: selectedLine, limit: "50" }).toString()}`
      )
  });

  const genealogyQuery = useQuery({
    queryKey: ["mes-tablet-genealogy", genealogyWorkOrderId],
    enabled: genealogyWorkOrderId.length > 0,
    queryFn: () => apiFetch<MesGenealogyResponse>(`/mes/work-orders/${genealogyWorkOrderId}/genealogy`)
  });

  const updateWorkOrderStatusMutation = useMutation({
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
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: ["mes-tablet-dispatch", selectedLine] }),
        queryClient.invalidateQueries({ queryKey: ["mes-tablet-oee", selectedLine] })
      ]);
    },
    onError: (error) => {
      if (isApiRequestError(error)) {
        toast.error("Status update failed", { description: error.message });
        return;
      }
      toast.error("Status update failed", { description: "Unexpected error while updating work order status." });
    }
  });

  const updateOperationMutation = useMutation({
    mutationFn: (payload: { workOrderId: string; operationId: string; status: MesWorkOrderOperationStatus }) =>
      apiFetch<MesOperationUpdateResponse>(
        `/mes/work-orders/${payload.workOrderId}/operations/${payload.operationId}`,
        {
          method: "PATCH",
          body: {
            status: payload.status
          }
        }
      ),
    onSuccess: () => {
      toast.success("Operation status updated");
      void queryClient.invalidateQueries({ queryKey: ["mes-tablet-dispatch", selectedLine] });
    },
    onError: (error) => {
      if (isApiRequestError(error)) {
        toast.error("Operation update failed", { description: error.message });
        return;
      }
      toast.error("Operation update failed", { description: "Unexpected error while updating operation status." });
    }
  });

  const productionEventMutation = useMutation({
    mutationFn: (payload: {
      workOrderId: string;
      type: "good_count" | "scrap_count" | "note";
      quantity?: number;
      note?: string;
    }) =>
      apiFetch<MesProductionEventCreateResponse>(`/mes/work-orders/${payload.workOrderId}/events`, {
        method: "POST",
        body: {
          type: payload.type,
          quantity: payload.quantity,
          note: payload.note
        }
      }),
    onSuccess: (response) => {
      toast.success("Production event logged", {
        description: `${response.event.type.replaceAll("_", " ")} saved for ${response.workOrder.orderCode}.`
      });
      setEventQuantityByWorkOrder((current) => ({ ...current, [response.workOrder.workOrderId]: "" }));
      setEventNoteByWorkOrder((current) => ({ ...current, [response.workOrder.workOrderId]: "" }));
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: ["mes-tablet-dispatch", selectedLine] }),
        queryClient.invalidateQueries({ queryKey: ["mes-tablet-oee", selectedLine] })
      ]);
    },
    onError: (error) => {
      if (isApiRequestError(error)) {
        toast.error("Event logging failed", { description: error.message });
        return;
      }
      toast.error("Event logging failed", { description: "Unexpected error while logging production event." });
    }
  });

  const downtimeCreateMutation = useMutation({
    mutationFn: () =>
      apiFetch<MesDowntimeCreateResponse>("/mes/downtime-events", {
        method: "POST",
        body: {
          line: selectedLine,
          reasonCode: downtimeReasonCode.trim(),
          comment: downtimeComment.trim() || undefined,
          machineId: downtimeMachineId.trim() || undefined,
          workOrderId: downtimeWorkOrderId.trim() || undefined
        }
      }),
    onSuccess: (created) => {
      toast.success("Downtime started", {
        description: `${created.reasonCode} is now active on ${created.line}.`
      });
      setDowntimeEvents((current) => [created, ...current]);
      setDowntimeComment("");
      void queryClient.invalidateQueries({ queryKey: ["mes-tablet-oee", selectedLine] });
    },
    onError: (error) => {
      if (isApiRequestError(error)) {
        toast.error("Downtime start failed", { description: error.message });
        return;
      }
      toast.error("Downtime start failed", { description: "Unexpected error while creating downtime event." });
    }
  });

  const downtimeCloseMutation = useMutation({
    mutationFn: (eventId: string) =>
      apiFetch<MesDowntimeCloseResponse>(`/mes/downtime-events/${eventId}/close`, {
        method: "PATCH",
        body: {}
      }),
    onSuccess: (closed) => {
      toast.success("Downtime closed", {
        description: `${closed.reasonCode} has been closed.`
      });
      setDowntimeEvents((current) =>
        current.map((item) => (item.eventId === closed.eventId ? closed : item))
      );
      void queryClient.invalidateQueries({ queryKey: ["mes-tablet-oee", selectedLine] });
    },
    onError: (error) => {
      if (isApiRequestError(error)) {
        toast.error("Downtime close failed", { description: error.message });
        return;
      }
      toast.error("Downtime close failed", { description: "Unexpected error while closing downtime event." });
    }
  });

  const qualityCreateMutation = useMutation({
    mutationFn: () =>
      apiFetch<MesQualityCheckCreateResponse>("/mes/quality-checks", {
        method: "POST",
        body: {
          line: selectedLine,
          machineId: downtimeMachineId.trim() || undefined,
          workOrderId: qualityWorkOrderId.trim() || undefined,
          checkpoint: qualityCheckpoint.trim(),
          result: qualityResult,
          measuredValue: qualityValue.trim() ? Number(qualityValue) : undefined,
          measuredUnit: qualityUnit.trim() || undefined,
          note: qualityNote.trim() || undefined
        }
      }),
    onSuccess: (created) => {
      toast.success("Quality check logged", {
        description: `${created.checkpoint} is marked ${created.result}.`
      });
      setQualityCheckpoint("");
      setQualityValue("");
      setQualityUnit("");
      setQualityNote("");
      void queryClient.invalidateQueries({ queryKey: ["mes-tablet-quality", selectedLine] });
    },
    onError: (error) => {
      if (isApiRequestError(error)) {
        toast.error("Quality check failed", { description: error.message });
        return;
      }
      toast.error("Quality check failed", { description: "Unexpected error while logging quality check." });
    }
  });

  const nonconformanceCreateMutation = useMutation({
    mutationFn: () =>
      apiFetch<MesNonconformanceCreateResponse>("/mes/nonconformances", {
        method: "POST",
        body: {
          line: selectedLine,
          machineId: downtimeMachineId.trim() || undefined,
          workOrderId: nonconformanceWorkOrderId.trim() || undefined,
          lotId: nonconformanceLotId.trim() || undefined,
          category: nonconformanceCategory.trim(),
          severity: nonconformanceSeverity.trim(),
          description: nonconformanceDescription.trim()
        }
      }),
    onSuccess: (created) => {
      toast.success("Nonconformance created", {
        description: `${created.category} opened with ${created.severity} severity.`
      });
      setNonconformanceDescription("");
      void queryClient.invalidateQueries({ queryKey: ["mes-tablet-nonconformances", selectedLine] });
    },
    onError: (error) => {
      if (isApiRequestError(error)) {
        toast.error("Nonconformance create failed", { description: error.message });
        return;
      }
      toast.error("Nonconformance create failed", { description: "Unexpected error while creating nonconformance." });
    }
  });

  const nonconformanceStatusMutation = useMutation({
    mutationFn: (payload: { nonconformanceId: string; status: "contained" | "resolved" | "closed"; disposition?: string }) =>
      apiFetch<MesNonconformanceUpdateResponse>(`/mes/nonconformances/${payload.nonconformanceId}/status`, {
        method: "PATCH",
        body: {
          status: payload.status,
          disposition: payload.disposition
        }
      }),
    onSuccess: (updated) => {
      toast.success("Nonconformance updated", {
        description: `NC is now ${updated.status}.`
      });
      setDispositionByNonconformance((current) => ({ ...current, [updated.nonconformanceId]: "" }));
      void queryClient.invalidateQueries({ queryKey: ["mes-tablet-nonconformances", selectedLine] });
    },
    onError: (error) => {
      if (isApiRequestError(error)) {
        toast.error("NC update failed", { description: error.message });
        return;
      }
      toast.error("NC update failed", { description: "Unexpected error while updating nonconformance." });
    }
  });

  const exceptionCreateMutation = useMutation({
    mutationFn: () =>
      apiFetch<MesExceptionCreateResponse>("/mes/exceptions", {
        method: "POST",
        body: {
          line: selectedLine,
          machineId: exceptionMachineId.trim() || downtimeMachineId.trim() || undefined,
          workOrderId: exceptionWorkOrderId.trim() || selectedWorkOrderId.trim() || undefined,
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
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: ["mes-tablet-exceptions", selectedLine] }),
        queryClient.invalidateQueries({ queryKey: ["mes-tablet-dispatch", selectedLine] })
      ]);
    },
    onError: (error) => {
      if (isApiRequestError(error)) {
        toast.error("Exception create failed", { description: error.message });
        return;
      }
      toast.error("Exception create failed", { description: "Unexpected error while creating exception." });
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
        description: `${updated.title} acknowledged.`
      });
      setAckNoteByException((current) => ({ ...current, [updated.exceptionId]: "" }));
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: ["mes-tablet-exceptions", selectedLine] }),
        queryClient.invalidateQueries({ queryKey: ["mes-tablet-dispatch", selectedLine] })
      ]);
    },
    onError: (error) => {
      if (isApiRequestError(error)) {
        toast.error("Exception acknowledge failed", { description: error.message });
        return;
      }
      toast.error("Exception acknowledge failed", {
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
        description: `${updated.title} resolved.`
      });
      setResolveNoteByException((current) => ({ ...current, [updated.exceptionId]: "" }));
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: ["mes-tablet-exceptions", selectedLine] }),
        queryClient.invalidateQueries({ queryKey: ["mes-tablet-dispatch", selectedLine] })
      ]);
    },
    onError: (error) => {
      if (isApiRequestError(error)) {
        toast.error("Exception resolve failed", { description: error.message });
        return;
      }
      toast.error("Exception resolve failed", {
        description: "Unexpected error while resolving exception."
      });
    }
  });

  const lotConsumptionMutation = useMutation({
    mutationFn: (payload: { workOrderId: string; lotId: string; quantity: number }) =>
      apiFetch<MesLotConsumptionCreateResponse>(`/mes/work-orders/${payload.workOrderId}/lot-consumptions`, {
        method: "POST",
        body: {
          lotId: payload.lotId,
          quantity: payload.quantity
        }
      }),
    onSuccess: (consumed) => {
      toast.success("Lot consumed", {
        description: `${consumed.quantity} from ${consumed.lot.lotCode} was consumed.`
      });
      setLotQtyByWorkOrder((current) => ({ ...current, [consumed.workOrderId]: "" }));
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: ["mes-tablet-lots", selectedLine] }),
        queryClient.invalidateQueries({ queryKey: ["mes-tablet-dispatch", selectedLine] })
      ]);
    },
    onError: (error) => {
      if (isApiRequestError(error)) {
        toast.error("Lot consume failed", { description: error.message });
        return;
      }
      toast.error("Lot consume failed", { description: "Unexpected error while recording lot consumption." });
    }
  });

  const dispatchItems = dispatchQuery.data?.items ?? [];
  const qualityItems = qualityQuery.data?.items ?? [];
  const nonconformanceItems = nonconformanceQuery.data?.items ?? [];
  const exceptionItems = exceptionsQuery.data?.items ?? [];
  const lotItems = lotsQuery.data?.items ?? [];
  const openDowntime = downtimeEvents.filter((event) => event.endedAt === null);

  if (lineOptions.length === 0) {
    return (
      <div className="mx-auto w-full max-w-5xl px-4 py-6 md:px-6">
        <Alert variant="destructive">
          <TriangleAlert />
          <AlertTitle>No line scope available</AlertTitle>
          <AlertDescription>Tablet mode requires at least one assigned line scope.</AlertDescription>
        </Alert>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-zinc-100">
      <div className="mx-auto max-w-7xl space-y-4 px-4 py-4 md:px-6">
        <Card className="border-zinc-300 bg-white shadow-sm">
          <CardContent className="flex flex-wrap items-center justify-between gap-3 py-4">
            <div>
              <p className="text-xs uppercase tracking-wide text-zinc-500">Line Tablet Mode</p>
              <p className="text-base font-semibold text-zinc-950">
                Station User: {session?.user.displayName} ({session?.user.role})
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Select value={selectedLine} onValueChange={setSelectedLineState}>
                <SelectTrigger id="mes-tablet-line" className="w-[170px] bg-white">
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
              <Button
                type="button"
                variant="outline"
                className="gap-2"
                onClick={() => {
                  void Promise.all([
                    dispatchQuery.refetch(),
                    oeeQuery.refetch(),
                    qualityQuery.refetch(),
                    nonconformanceQuery.refetch(),
                    exceptionsQuery.refetch(),
                    lotsQuery.refetch()
                  ]);
                }}
              >
                <RefreshCw className="h-4 w-4" />
                Refresh
              </Button>
              <Button asChild variant="secondary">
                <Link to="/mes">Exit Tablet</Link>
              </Button>
            </div>
          </CardContent>
        </Card>

        <div className="grid gap-4 xl:grid-cols-[1.2fr_0.8fr]">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <ScanLine className="h-5 w-5" />
                Dispatch Execution
              </CardTitle>
              <CardDescription>Touch-first queue for start, complete, events, operations, and traceability.</CardDescription>
            </CardHeader>
          <CardContent className="space-y-3">
              {selectedWorkOrderId ? (
                <p className="text-xs text-zinc-500">Active order: {selectedWorkOrderId}</p>
              ) : null}
              {dispatchQuery.isFetching ? (
                <>
                  <Skeleton className="h-36 w-full" />
                  <Skeleton className="h-36 w-full" />
                </>
              ) : null}

              {dispatchItems.length === 0 ? (
                <div className="rounded-lg border border-dashed border-zinc-300 px-4 py-8 text-center text-sm text-zinc-500">
                  No work orders currently loaded for {selectedLine}.
                </div>
              ) : (
                dispatchItems.map((item) => {
                  const eventType = eventTypeByWorkOrder[item.workOrderId] ?? "good_count";
                  const lotForOrder = lotByWorkOrder[item.workOrderId] ?? "";
                  const qtyForOrder = lotQtyByWorkOrder[item.workOrderId] ?? "";

                  return (
                    <div key={item.workOrderId} className="rounded-xl border border-zinc-300 bg-zinc-50 p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="text-base font-semibold text-zinc-900">{item.orderCode}</p>
                          <p className="text-xs text-zinc-600">
                            {item.partNumber} · target {item.targetQuantity} · produced {item.producedQuantity} · scrap {item.scrapQuantity}
                          </p>
                        </div>
                        <div className="flex flex-wrap gap-1">
                          <Badge variant="outline" className="text-xs">
                            {mesWorkOrderStatusLabel(item.status)}
                          </Badge>
                          <Badge variant="secondary" className="text-xs">P{item.priority}</Badge>
                          {item.isLate ? (
                            <Badge variant="outline" className="border-red-300 bg-red-50 text-red-700 text-xs">
                              Late
                            </Badge>
                          ) : null}
                          {item.conflictWorkOrderIds.length > 0 ? (
                            <Badge variant="outline" className="border-amber-300 bg-amber-50 text-amber-700 text-xs">
                              Conflict
                            </Badge>
                          ) : null}
                        </div>
                      </div>

                      <p className="mt-2 text-[11px] text-zinc-500">
                        Machine {item.machineId ?? "unassigned"} · scheduled{" "}
                        {item.scheduledStartAt ? dayjs(item.scheduledStartAt).format("MMM D, h:mm A") : "not set"}
                        {item.scheduledEndAt ? ` - ${dayjs(item.scheduledEndAt).format("h:mm A")}` : ""}
                        {" · "}duration {item.plannedDurationMinutes ?? "n/a"} min
                        {" · "}due {item.dueAt ? dayjs(item.dueAt).format("MMM D, h:mm A") : "not set"}
                      </p>
                      {item.conflictWorkOrderIds.length > 0 ? (
                        <p className="mt-1 text-[11px] text-amber-700">
                          Conflicts with: {item.conflictWorkOrderIds.join(", ")}
                        </p>
                      ) : null}

                      <div className="mt-3 flex flex-wrap gap-2">
                        {item.operations.map((operation) => (
                          <div key={operation.operationId} className="rounded-md border border-zinc-200 bg-white px-2 py-1 text-[11px]">
                            <p className="font-medium text-zinc-800">
                              {operation.sequence} {operation.code}
                            </p>
                            <p className="text-zinc-500">{mesWorkOrderOperationStatusLabel(operation.status)}</p>
                            {canExecute ? (
                              <div className="mt-1 flex flex-wrap gap-1">
                                {nextOperationStatuses(operation.status).map((nextStatus) => (
                                  <Button
                                    key={`${operation.operationId}-${nextStatus}`}
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    className="h-7 px-2 text-[10px]"
                                    disabled={updateOperationMutation.isPending}
                                    onClick={() =>
                                      void updateOperationMutation.mutateAsync({
                                        workOrderId: item.workOrderId,
                                        operationId: operation.operationId,
                                        status: nextStatus
                                      })
                                    }
                                  >
                                    {mesWorkOrderOperationStatusLabel(nextStatus)}
                                  </Button>
                                ))}
                              </div>
                            ) : null}
                          </div>
                        ))}
                      </div>

                      {canExecute ? (
                        <div className="mt-3 grid gap-2 md:grid-cols-[auto_auto_1fr]">
                          {item.status === "planned" ? (
                            <Button
                              type="button"
                              className="h-11 gap-2 text-base"
                              onClick={() =>
                                void updateWorkOrderStatusMutation.mutateAsync({
                                  workOrderId: item.workOrderId,
                                  status: "in_progress"
                                })
                              }
                            >
                              <Play className="h-4 w-4" />
                              Start
                            </Button>
                          ) : null}

                          {item.status === "in_progress" ? (
                            <Button
                              type="button"
                              className="h-11 gap-2 text-base"
                              onClick={() =>
                                void updateWorkOrderStatusMutation.mutateAsync({
                                  workOrderId: item.workOrderId,
                                  status: "completed",
                                  credential: completionCredentials[item.workOrderId]
                                })
                              }
                            >
                              <CheckCircle2 className="h-4 w-4" />
                              Complete
                            </Button>
                          ) : null}

                          {item.status === "in_progress" ? (
                            <Input
                              id={`mes-tablet-complete-${item.workOrderId}`}
                              type="password"
                              className="h-11 text-base"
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
                        </div>
                      ) : null}

                      {canExecute ? (
                        <div className="mt-3 grid gap-2 rounded-lg border border-zinc-200 bg-white p-3">
                          <p className="text-xs font-medium text-zinc-700">Production Event</p>
                          <div className="grid gap-2 sm:grid-cols-[160px_130px_1fr_auto]">
                            <Select
                              value={eventType}
                              onValueChange={(value) =>
                                setEventTypeByWorkOrder((current) => ({
                                  ...current,
                                  [item.workOrderId]: value as "good_count" | "scrap_count" | "note"
                                }))
                              }
                            >
                              <SelectTrigger className="h-10 bg-white">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="good_count">Good Count</SelectItem>
                                <SelectItem value="scrap_count">Scrap Count</SelectItem>
                                <SelectItem value="note">Note</SelectItem>
                              </SelectContent>
                            </Select>

                            <Input
                              type="number"
                              min={1}
                              className="h-10"
                              value={eventQuantityByWorkOrder[item.workOrderId] ?? ""}
                              onChange={(event) =>
                                setEventQuantityByWorkOrder((current) => ({
                                  ...current,
                                  [item.workOrderId]: event.target.value
                                }))
                              }
                              placeholder="Qty"
                              disabled={eventType === "note"}
                            />

                            <Input
                              className="h-10"
                              value={eventNoteByWorkOrder[item.workOrderId] ?? ""}
                              onChange={(event) =>
                                setEventNoteByWorkOrder((current) => ({
                                  ...current,
                                  [item.workOrderId]: event.target.value
                                }))
                              }
                              placeholder="Optional note"
                            />

                            <Button
                              type="button"
                              className="h-10"
                              onClick={() => {
                                const quantity = Number(eventQuantityByWorkOrder[item.workOrderId]);
                                void productionEventMutation.mutateAsync({
                                  workOrderId: item.workOrderId,
                                  type: eventType,
                                  quantity: eventType === "note" ? undefined : (Number.isFinite(quantity) ? quantity : undefined),
                                  note: eventNoteByWorkOrder[item.workOrderId]?.trim() || undefined
                                });
                              }}
                            >
                              Log
                            </Button>
                          </div>
                        </div>
                      ) : null}

                      {canExecute ? (
                        <div className="mt-3 grid gap-2 rounded-lg border border-zinc-200 bg-white p-3">
                          <p className="text-xs font-medium text-zinc-700">Material Consumption</p>
                          <div className="grid gap-2 sm:grid-cols-[1fr_120px_auto]">
                            <Select
                              value={lotForOrder}
                              onValueChange={(value) =>
                                setLotByWorkOrder((current) => ({
                                  ...current,
                                  [item.workOrderId]: value
                                }))
                              }
                            >
                              <SelectTrigger className="h-10 bg-white">
                                <SelectValue placeholder="Choose lot" />
                              </SelectTrigger>
                              <SelectContent>
                                {lotItems.map((lot) => (
                                  <SelectItem key={lot.lotId} value={lot.lotId}>
                                    {lot.lotCode} · rem {lot.quantityRemaining}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                            <Input
                              type="number"
                              min={1}
                              className="h-10"
                              value={qtyForOrder}
                              onChange={(event) =>
                                setLotQtyByWorkOrder((current) => ({
                                  ...current,
                                  [item.workOrderId]: event.target.value
                                }))
                              }
                              placeholder="Qty"
                            />
                            <Button
                              type="button"
                              className="h-10"
                              onClick={() => {
                                const quantity = Number(lotQtyByWorkOrder[item.workOrderId]);
                                if (!lotForOrder || !Number.isFinite(quantity) || quantity <= 0) {
                                  toast.error("Lot and quantity are required.");
                                  return;
                                }
                                void lotConsumptionMutation.mutateAsync({
                                  workOrderId: item.workOrderId,
                                  lotId: lotForOrder,
                                  quantity
                                });
                              }}
                            >
                              Consume
                            </Button>
                          </div>
                        </div>
                      ) : null}

                      <div className="mt-2 flex flex-wrap gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setSelectedWorkOrderId(item.workOrderId);
                            setDowntimeWorkOrderId(item.workOrderId);
                            setDowntimeMachineId(item.machineId ?? "");
                            setQualityWorkOrderId(item.workOrderId);
                            setNonconformanceWorkOrderId(item.workOrderId);
                            setExceptionWorkOrderId(item.workOrderId);
                            setExceptionMachineId(item.machineId ?? "");
                            setGenealogyWorkOrderId(item.workOrderId);
                          }}
                        >
                          Use As Active Order
                        </Button>
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() => setGenealogyWorkOrderId(item.workOrderId)}
                        >
                          View Genealogy
                        </Button>
                      </div>
                    </div>
                  );
                })
              )}
            </CardContent>
          </Card>

          <div className="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle>OEE Snapshot</CardTitle>
                <CardDescription>Last 120 minutes for {selectedLine}</CardDescription>
              </CardHeader>
              <CardContent className="grid grid-cols-2 gap-2">
                {oeeQuery.isFetching ? <Skeleton className="col-span-2 h-24 w-full" /> : null}
                <div className="rounded border border-zinc-200 p-2">
                  <p className="text-[11px] uppercase tracking-wide text-zinc-500">OEE</p>
                  <p className="text-xl font-semibold text-zinc-900">{oeeQuery.data?.percentages.oee ?? 0}%</p>
                </div>
                <div className="rounded border border-zinc-200 p-2">
                  <p className="text-[11px] uppercase tracking-wide text-zinc-500">Availability</p>
                  <p className="text-xl font-semibold text-zinc-900">{oeeQuery.data?.percentages.availability ?? 0}%</p>
                </div>
                <div className="rounded border border-zinc-200 p-2">
                  <p className="text-[11px] uppercase tracking-wide text-zinc-500">Good</p>
                  <p className="text-xl font-semibold text-zinc-900">{oeeQuery.data?.counts.good ?? 0}</p>
                </div>
                <div className="rounded border border-zinc-200 p-2">
                  <p className="text-[11px] uppercase tracking-wide text-zinc-500">Downtime min</p>
                  <p className="text-xl font-semibold text-zinc-900">{oeeQuery.data?.downtime.minutes ?? 0}</p>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Downtime</CardTitle>
                <CardDescription>Start and close downtime events quickly.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                {canExecute ? (
                  <>
                    <div className="grid gap-2 sm:grid-cols-2">
                      <div className="space-y-1">
                        <Label htmlFor="mes-tablet-downtime-reason">Reason</Label>
                        <Input
                          id="mes-tablet-downtime-reason"
                          value={downtimeReasonCode}
                          onChange={(event) => setDowntimeReasonCode(event.target.value)}
                          placeholder="jam"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="mes-tablet-downtime-machine">Machine</Label>
                        <Input
                          id="mes-tablet-downtime-machine"
                          value={downtimeMachineId}
                          onChange={(event) => setDowntimeMachineId(event.target.value)}
                          placeholder="M-100"
                        />
                      </div>
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="mes-tablet-downtime-comment">Comment</Label>
                      <Input
                        id="mes-tablet-downtime-comment"
                        value={downtimeComment}
                        onChange={(event) => setDowntimeComment(event.target.value)}
                        placeholder="Optional"
                      />
                    </div>
                    <Button
                      type="button"
                      className="w-full"
                      disabled={downtimeCreateMutation.isPending}
                      onClick={() => void downtimeCreateMutation.mutateAsync()}
                    >
                      {downtimeCreateMutation.isPending ? "Starting..." : "Start Downtime"}
                    </Button>
                  </>
                ) : (
                  <p className="text-sm text-zinc-600">Execution permission is required to manage downtime events.</p>
                )}

                {openDowntime.length > 0 ? (
                  <div className="space-y-2">
                    {openDowntime.map((event) => (
                      <div key={event.eventId} className="rounded border border-zinc-200 bg-zinc-50 p-2 text-xs">
                        <p className="font-medium text-zinc-800">{event.reasonCode}</p>
                        <p className="text-zinc-500">
                          {dayjs(event.startedAt).format("MMM D, h:mm A")} · {event.machineId ?? "No machine"}
                        </p>
                        {canExecute ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="mt-2"
                            onClick={() => void downtimeCloseMutation.mutateAsync(event.eventId)}
                          >
                            Close
                          </Button>
                        ) : null}
                      </div>
                    ))}
                  </div>
                ) : null}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Quality Checks</CardTitle>
                <CardDescription>Log checks and inspect latest results.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                {canExecute ? (
                  <>
                    <div className="grid gap-2 sm:grid-cols-2">
                      <Input
                        value={qualityCheckpoint}
                        onChange={(event) => setQualityCheckpoint(event.target.value)}
                        placeholder="Checkpoint"
                      />
                      <Select value={qualityResult} onValueChange={(value) => setQualityResult(value as "pass" | "fail" | "hold")}>
                        <SelectTrigger className="bg-white">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="pass">Pass</SelectItem>
                          <SelectItem value="fail">Fail</SelectItem>
                          <SelectItem value="hold">Hold</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="grid gap-2 sm:grid-cols-2">
                      <Input
                        type="number"
                        value={qualityValue}
                        onChange={(event) => setQualityValue(event.target.value)}
                        placeholder="Measured value"
                      />
                      <Input
                        value={qualityUnit}
                        onChange={(event) => setQualityUnit(event.target.value)}
                        placeholder="Unit"
                      />
                    </div>
                    <Input
                      value={qualityWorkOrderId}
                      onChange={(event) => setQualityWorkOrderId(event.target.value)}
                      placeholder="Work order ID (optional)"
                    />
                    <Input
                      value={qualityNote}
                      onChange={(event) => setQualityNote(event.target.value)}
                      placeholder="Note (optional)"
                    />
                    <Button type="button" className="w-full" onClick={() => void qualityCreateMutation.mutateAsync()}>
                      Log Quality Check
                    </Button>
                  </>
                ) : null}
                <div className="space-y-1">
                  {qualityItems.slice(0, 5).map((item) => (
                    <div key={item.checkId} className="rounded border border-zinc-200 bg-zinc-50 p-2 text-xs">
                      <p className="font-medium text-zinc-800">
                        {item.checkpoint} · {item.result}
                      </p>
                      <p className="text-zinc-500">
                        {dayjs(item.checkedAt).format("MMM D, h:mm A")} · {item.createdBy.displayName}
                      </p>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Nonconformance</CardTitle>
                <CardDescription>Create and disposition nonconformance events.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                {canExecute ? (
                  <>
                    <div className="grid gap-2 sm:grid-cols-2">
                      <Input
                        value={nonconformanceCategory}
                        onChange={(event) => setNonconformanceCategory(event.target.value)}
                        placeholder="Category"
                      />
                      <Input
                        value={nonconformanceSeverity}
                        onChange={(event) => setNonconformanceSeverity(event.target.value)}
                        placeholder="Severity"
                      />
                    </div>
                    <Input
                      value={nonconformanceWorkOrderId}
                      onChange={(event) => setNonconformanceWorkOrderId(event.target.value)}
                      placeholder="Work order ID (optional)"
                    />
                    <Select
                      value={nonconformanceLotId || "__none"}
                      onValueChange={(value) => setNonconformanceLotId(value === "__none" ? "" : value)}
                    >
                      <SelectTrigger className="bg-white">
                        <SelectValue placeholder="Lot (optional)" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__none">No lot</SelectItem>
                        {lotItems.map((lot) => (
                          <SelectItem key={lot.lotId} value={lot.lotId}>
                            {lot.lotCode}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Textarea
                      value={nonconformanceDescription}
                      onChange={(event) => setNonconformanceDescription(event.target.value)}
                      rows={2}
                      placeholder="Description"
                    />
                    <Button type="button" className="w-full" onClick={() => void nonconformanceCreateMutation.mutateAsync()}>
                      Create Nonconformance
                    </Button>
                  </>
                ) : null}

                <div className="space-y-2">
                  {nonconformanceItems.slice(0, 8).map((item) => (
                    <div key={item.nonconformanceId} className="rounded border border-zinc-200 bg-zinc-50 p-2 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <p className="font-medium text-zinc-800">{item.category}</p>
                        <Badge variant="outline" className={nonconformanceBadgeClass(item.status)}>
                          {item.status}
                        </Badge>
                      </div>
                      <p className="mt-1 text-zinc-600">{item.description}</p>
                      <p className="mt-1 text-zinc-500">{item.severity} · {dayjs(item.createdAt).format("MMM D, h:mm A")}</p>
                      {canManage && item.status !== "closed" ? (
                        <div className="mt-2 grid gap-2">
                          <Select
                            value={nextStatusByNonconformance[item.nonconformanceId] ?? "contained"}
                            onValueChange={(value) =>
                              setNextStatusByNonconformance((current) => ({
                                ...current,
                                [item.nonconformanceId]: value as "contained" | "resolved" | "closed"
                              }))
                            }
                          >
                            <SelectTrigger className="h-8 bg-white">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="contained">Contained</SelectItem>
                              <SelectItem value="resolved">Resolved</SelectItem>
                              <SelectItem value="closed">Closed</SelectItem>
                            </SelectContent>
                          </Select>
                          <Input
                            className="h-8"
                            value={dispositionByNonconformance[item.nonconformanceId] ?? ""}
                            onChange={(event) =>
                              setDispositionByNonconformance((current) => ({
                                ...current,
                                [item.nonconformanceId]: event.target.value
                              }))
                            }
                            placeholder="Disposition note"
                          />
                          <Button
                            type="button"
                            size="sm"
                            onClick={() =>
                              void nonconformanceStatusMutation.mutateAsync({
                                nonconformanceId: item.nonconformanceId,
                                status: nextStatusByNonconformance[item.nonconformanceId] ?? "contained",
                                disposition: dispositionByNonconformance[item.nonconformanceId] ?? undefined
                              })
                            }
                          >
                            Update NC
                          </Button>
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <ShieldAlert className="h-4 w-4" />
                  Exceptions
                </CardTitle>
                <CardDescription>Raise, acknowledge, and resolve line exceptions in real time.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                {canExecute ? (
                  <>
                    <div className="grid gap-2 sm:grid-cols-2">
                      <Select value={exceptionType} onValueChange={setExceptionType}>
                        <SelectTrigger className="bg-white">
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
                        <SelectTrigger className="bg-white">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="low">Low</SelectItem>
                          <SelectItem value="medium">Medium</SelectItem>
                          <SelectItem value="high">High</SelectItem>
                          <SelectItem value="critical">Critical</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <Input
                      value={exceptionTitle}
                      onChange={(event) => setExceptionTitle(event.target.value)}
                      placeholder="Exception title"
                    />
                    <div className="grid gap-2 sm:grid-cols-2">
                      <Input
                        value={exceptionWorkOrderId}
                        onChange={(event) => setExceptionWorkOrderId(event.target.value)}
                        placeholder="Work order ID (optional)"
                      />
                      <Input
                        value={exceptionMachineId}
                        onChange={(event) => setExceptionMachineId(event.target.value)}
                        placeholder="Machine ID (optional)"
                      />
                    </div>
                    <Textarea
                      value={exceptionDescription}
                      onChange={(event) => setExceptionDescription(event.target.value)}
                      rows={2}
                      placeholder="Description (optional)"
                    />
                    <Button
                      type="button"
                      className="w-full"
                      disabled={exceptionCreateMutation.isPending || !exceptionTitle.trim()}
                      onClick={() => void exceptionCreateMutation.mutateAsync()}
                    >
                      Raise Exception
                    </Button>
                  </>
                ) : (
                  <p className="text-sm text-zinc-600">Execution permission is required to raise exceptions.</p>
                )}

                {exceptionsQuery.isFetching ? <Skeleton className="h-20 w-full" /> : null}

                <div className="space-y-2">
                  {exceptionItems.slice(0, 8).map((item) => {
                    const sla = currentExceptionSla(item);
                    return (
                      <div key={item.exceptionId} className="rounded border border-zinc-200 bg-zinc-50 p-2 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <p className="font-medium text-zinc-800">{item.title}</p>
                          <div className="flex flex-wrap items-center gap-1">
                            <Badge variant="outline" className={exceptionBadgeClass(item.status)}>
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
                        <p className="mt-1 text-zinc-600">
                          {item.type} · {item.severity} · {dayjs(item.createdAt).format("MMM D, h:mm A")}
                        </p>
                        {item.description ? (
                          <p className="mt-1 text-zinc-600">{item.description}</p>
                        ) : null}
                        {canExecute && item.status === "open" ? (
                          <div className="mt-2 grid gap-2 sm:grid-cols-[1fr_auto]">
                            <Input
                              className="h-8"
                              value={ackNoteByException[item.exceptionId] ?? ""}
                              onChange={(event) =>
                                setAckNoteByException((current) => ({
                                  ...current,
                                  [item.exceptionId]: event.target.value
                                }))
                              }
                              placeholder="Acknowledgement note"
                            />
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() =>
                                void exceptionAcknowledgeMutation.mutateAsync({
                                  exceptionId: item.exceptionId,
                                  acknowledgementNote: ackNoteByException[item.exceptionId] ?? undefined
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
                              className="h-8"
                              value={resolveNoteByException[item.exceptionId] ?? ""}
                              onChange={(event) =>
                                setResolveNoteByException((current) => ({
                                  ...current,
                                  [item.exceptionId]: event.target.value
                                }))
                              }
                              placeholder="Resolution note"
                            />
                            <Button
                              type="button"
                              size="sm"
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
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Genealogy</CardTitle>
                <CardDescription>Inspect consumed lots and linked nonconformances per work order.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                <Input
                  value={genealogyWorkOrderId}
                  onChange={(event) => setGenealogyWorkOrderId(event.target.value)}
                  placeholder="Work order ID"
                />
                {genealogyQuery.isFetching ? <Skeleton className="h-20 w-full" /> : null}
                {genealogyQuery.data ? (
                  <div className="space-y-2 rounded border border-zinc-200 bg-zinc-50 p-2 text-xs">
                    <p className="font-medium text-zinc-800">{genealogyQuery.data.workOrder.orderCode}</p>
                    <p className="text-zinc-500">Lots: {genealogyQuery.data.lots.length}</p>
                    <p className="text-zinc-500">NCs: {genealogyQuery.data.nonconformances.length}</p>
                  </div>
                ) : null}
              </CardContent>
            </Card>
          </div>
        </div>

        {(canExecute || canPlan || canManage) ? null : (
          <Alert variant="destructive">
            <TriangleAlert />
            <AlertTitle>No MES permissions</AlertTitle>
            <AlertDescription>Your account is missing MES permissions for tablet operations.</AlertDescription>
          </Alert>
        )}
      </div>
    </div>
  );
}
