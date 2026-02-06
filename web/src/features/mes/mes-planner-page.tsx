import { useMemo, useState, type ReactElement } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";
import {
  BellRing,
  CalendarRange,
  Clock3,
  GripVertical,
  NotebookPen,
  RefreshCw,
  ShieldBan,
  TriangleAlert,
  Wrench
} from "lucide-react";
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
import type {
  MesChangeoverRunCreateResponse,
  MesChangeoverRunListResponse,
  MesChangeoverRunUpdateResponse,
  MesChangeoverStandardCreateResponse,
  MesChangeoverStandardListResponse,
  MesChangeoverStandardUpdateResponse,
  MesDispatchBulkScheduleResponse,
  MesCurrentShiftHandoverResponse,
  MesDispatchBoardResponse,
  MesExceptionEscalationListResponse,
  MesExceptionEscalationPolicyResponse,
  MesPlannerTemplateListResponse,
  MesMaintenanceWindowCreateResponse,
  MesMaintenanceWindowListResponse,
  MesMaintenanceWindowUpdateResponse,
  MesPmTaskCreateResponse,
  MesPmTaskListResponse,
  MesPmTaskUpdateResponse,
  MesShiftHandoverCreateResponse,
  MesShiftHandoverDetailResponse,
  MesShiftHandoverEntryCreateResponse,
  MesShiftHandoverListResponse,
  MesShiftHandoverSignoffResponse,
  MesShiftHandoverTemplateListResponse
} from "@/lib/api-types";
import { hasSessionPermission } from "@/lib/permissions";

const SLOT_MINUTES = 30;
const HORIZON_HOURS = 12;

function getLineScopes(scopes: Array<{ scopeType: string; scopeValue: string }> | undefined): string[] {
  if (!scopes) {
    return [];
  }
  const lines = scopes.filter((scope) => scope.scopeType === "line").map((scope) => scope.scopeValue);
  return Array.from(new Set(lines));
}

function floorToSlotAnchor(value: dayjs.Dayjs): dayjs.Dayjs {
  const minute = value.minute();
  const flooredMinute = minute - (minute % SLOT_MINUTES);
  return value.minute(flooredMinute).second(0).millisecond(0);
}

function toDatetimeLocal(value: string | null | undefined): string {
  if (!value) {
    return "";
  }
  return dayjs(value).format("YYYY-MM-DDTHH:mm");
}

function runStatusBadgeClass(status: string): string {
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

function maintenanceStatusBadgeClass(status: string): string {
  if (status === "scheduled") {
    return "border-amber-300 bg-amber-50 text-amber-700";
  }
  if (status === "completed") {
    return "border-emerald-300 bg-emerald-50 text-emerald-700";
  }
  return "border-zinc-300 bg-zinc-100 text-zinc-700";
}

function pmStatusBadgeClass(status: string): string {
  if (status === "open") {
    return "border-red-300 bg-red-50 text-red-700";
  }
  if (status === "in_progress") {
    return "border-amber-300 bg-amber-50 text-amber-700";
  }
  if (status === "resolved") {
    return "border-emerald-300 bg-emerald-50 text-emerald-700";
  }
  return "border-zinc-300 bg-zinc-100 text-zinc-700";
}

function escalationReasonLabel(reason: string): string {
  if (reason === "acknowledgement_overdue") {
    return "Ack overdue";
  }
  if (reason === "resolution_overdue") {
    return "Resolution overdue";
  }
  return reason;
}

const DEFAULT_ESCALATION_ROLES = ["supervisor", "department_manager", "plant_admin"] as const;

type EscalationPolicyFormState = {
  acknowledgeWithinMinutes: string;
  resolveWithinMinutes: string;
  escalationIntervalMinutes: string;
  escalationRoles: string;
  active: "true" | "false";
};

function buildEscalationPolicyFormState(
  policy: MesExceptionEscalationPolicyResponse | null | undefined
): EscalationPolicyFormState {
  const roles = policy?.escalationRoles?.length
    ? policy.escalationRoles
    : Array.from(DEFAULT_ESCALATION_ROLES);

  return {
    acknowledgeWithinMinutes: String(policy?.acknowledgeWithinMinutes ?? 30),
    resolveWithinMinutes: String(policy?.resolveWithinMinutes ?? 240),
    escalationIntervalMinutes: String(policy?.escalationIntervalMinutes ?? 30),
    escalationRoles: roles.join("\n"),
    active: policy?.active === false ? "false" : "true"
  };
}

export function MesPlannerPage(): ReactElement {
  const { apiFetch, session } = useAuth();
  const queryClient = useQueryClient();

  const canPlan = useMemo(() => hasSessionPermission(session, "mes:plan"), [session]);
  const canExecute = useMemo(() => hasSessionPermission(session, "mes:execute"), [session]);
  const canManage = useMemo(() => hasSessionPermission(session, "mes:manage"), [session]);

  const lineOptions = useMemo(() => getLineScopes(session?.user.scopes), [session?.user.scopes]);
  const [selectedLineState, setSelectedLineState] = useState("");
  const selectedLine = selectedLineState || lineOptions[0] || "";

  const [timelineAnchorIso, setTimelineAnchorIso] = useState(() =>
    floorToSlotAnchor(dayjs()).toISOString()
  );
  const timelineAnchor = dayjs(timelineAnchorIso);
  const [heatmapEnabled, setHeatmapEnabled] = useState(true);
  const [selectedWorkOrderIds, setSelectedWorkOrderIds] = useState<string[]>([]);

  const [draggedWorkOrderId, setDraggedWorkOrderId] = useState<string | null>(null);
  const [bulkScheduleMachineId, setBulkScheduleMachineId] = useState("");
  const [bulkScheduleStartAt, setBulkScheduleStartAt] = useState("");
  const [bulkScheduleDuration, setBulkScheduleDuration] = useState("");
  const [bulkScheduleDueAt, setBulkScheduleDueAt] = useState("");
  const [bulkSchedulePriority, setBulkSchedulePriority] = useState("");
  const [bulkScheduleNote, setBulkScheduleNote] = useState("");
  const [bulkScheduleDryRun, setBulkScheduleDryRun] = useState(true);

  const [plannerTemplateName, setPlannerTemplateName] = useState("");
  const [plannerTemplateDescription, setPlannerTemplateDescription] = useState("");
  const [selectedPlannerTemplateId, setSelectedPlannerTemplateId] = useState("");

  const [standardName, setStandardName] = useState("");
  const [standardMachineId, setStandardMachineId] = useState("");
  const [standardExpectedMinutes, setStandardExpectedMinutes] = useState("30");
  const [standardDescription, setStandardDescription] = useState("");
  const [standardSteps, setStandardSteps] = useState("");

  const [planRunStandardId, setPlanRunStandardId] = useState("");
  const [planRunWorkOrderId, setPlanRunWorkOrderId] = useState("");
  const [planRunMachineId, setPlanRunMachineId] = useState("");
  const [planRunExpectedMinutes, setPlanRunExpectedMinutes] = useState("");
  const [planRunStartAt, setPlanRunStartAt] = useState("");
  const [planRunNote, setPlanRunNote] = useState("");

  const [runNoteDrafts, setRunNoteDrafts] = useState<Record<string, string>>({});
  const [windowTitle, setWindowTitle] = useState("");
  const [windowMachineId, setWindowMachineId] = useState("");
  const [windowReason, setWindowReason] = useState("");
  const [windowStartAt, setWindowStartAt] = useState("");
  const [windowEndAt, setWindowEndAt] = useState("");
  const [windowClosureDrafts, setWindowClosureDrafts] = useState<Record<string, string>>({});

  const [pmTitle, setPmTitle] = useState("");
  const [pmMachineId, setPmMachineId] = useState("");
  const [pmDescription, setPmDescription] = useState("");
  const [pmDueAt, setPmDueAt] = useState("");
  const [pmLockPlanning, setPmLockPlanning] = useState("true");
  const [pmResolutionDrafts, setPmResolutionDrafts] = useState<Record<string, string>>({});

  const [policyForm, setPolicyForm] = useState<EscalationPolicyFormState>(() =>
    buildEscalationPolicyFormState(undefined)
  );
  const [policyFormDirty, setPolicyFormDirty] = useState(false);

  const [handoverShiftCode, setHandoverShiftCode] = useState<"A" | "B" | "C">("A");
  const [handoverTemplateId, setHandoverTemplateId] = useState("");
  const [handoverStartedAt, setHandoverStartedAt] = useState(() =>
    dayjs().startOf("hour").format("YYYY-MM-DDTHH:mm")
  );
  const [handoverEndedAt, setHandoverEndedAt] = useState(() =>
    dayjs().startOf("hour").add(8, "hour").format("YYYY-MM-DDTHH:mm")
  );
  const [handoverSummary, setHandoverSummary] = useState("");
  const [selectedHandoverId, setSelectedHandoverId] = useState("");
  const [handoverEntryCategory, setHandoverEntryCategory] = useState("operations");
  const [handoverEntryPriority, setHandoverEntryPriority] = useState("medium");
  const [handoverEntryTitle, setHandoverEntryTitle] = useState("");
  const [handoverEntryDetails, setHandoverEntryDetails] = useState("");
  const [handoverEntryExceptionId, setHandoverEntryExceptionId] = useState("");
  const [handoverSignoffSummary, setHandoverSignoffSummary] = useState("");

  const dispatchQuery = useQuery({
    queryKey: ["mes-planner-dispatch", selectedLine],
    enabled: selectedLine.length > 0,
    queryFn: () =>
      apiFetch<MesDispatchBoardResponse>(
        `/mes/dispatch/board?${new URLSearchParams({
          line: selectedLine,
          includeCompleted: "true",
          limit: "150"
        }).toString()}`
      )
  });

  const plannerTemplatesQuery = useQuery({
    queryKey: ["mes-planner-templates", selectedLine],
    enabled: selectedLine.length > 0,
    queryFn: () =>
      apiFetch<MesPlannerTemplateListResponse>(
        `/mes/planner/templates?${new URLSearchParams({
          line: selectedLine,
          limit: "100"
        }).toString()}`
      )
  });

  const standardsQuery = useQuery({
    queryKey: ["mes-changeover-standards", selectedLine],
    enabled: selectedLine.length > 0,
    queryFn: () =>
      apiFetch<MesChangeoverStandardListResponse>(
        `/mes/changeover-standards?${new URLSearchParams({
          line: selectedLine,
          limit: "100"
        }).toString()}`
      )
  });

  const runsQuery = useQuery({
    queryKey: ["mes-changeover-runs", selectedLine],
    enabled: selectedLine.length > 0,
    queryFn: () =>
      apiFetch<MesChangeoverRunListResponse>(
        `/mes/changeover-runs?${new URLSearchParams({
          line: selectedLine,
          limit: "100"
        }).toString()}`
      )
  });

  const maintenanceQuery = useQuery({
    queryKey: ["mes-maintenance-windows", selectedLine],
    enabled: selectedLine.length > 0,
    queryFn: () =>
      apiFetch<MesMaintenanceWindowListResponse>(
        `/mes/maintenance-windows?${new URLSearchParams({
          line: selectedLine,
          includePast: "false",
          limit: "100"
        }).toString()}`
      )
  });

  const pmTasksQuery = useQuery({
    queryKey: ["mes-pm-tasks", selectedLine],
    enabled: selectedLine.length > 0,
    queryFn: () =>
      apiFetch<MesPmTaskListResponse>(
        `/mes/pm-tasks?${new URLSearchParams({
          line: selectedLine,
          limit: "100"
        }).toString()}`
      )
  });

  const escalationPolicyQuery = useQuery({
    queryKey: ["mes-exception-escalation-policy", selectedLine],
    enabled: selectedLine.length > 0,
    queryFn: () =>
      apiFetch<MesExceptionEscalationPolicyResponse>(
        `/mes/exception-escalation-policy?${new URLSearchParams({ line: selectedLine }).toString()}`
      )
  });

  const escalationEventsQuery = useQuery({
    queryKey: ["mes-exception-escalations", selectedLine],
    enabled: selectedLine.length > 0,
    queryFn: () =>
      apiFetch<MesExceptionEscalationListResponse>(
        `/mes/exceptions/escalations?${new URLSearchParams({
          line: selectedLine,
          limit: "50"
        }).toString()}`
      )
  });

  const handoversQuery = useQuery({
    queryKey: ["mes-handovers", selectedLine],
    enabled: selectedLine.length > 0,
    queryFn: () =>
      apiFetch<MesShiftHandoverListResponse>(
        `/mes/handovers?${new URLSearchParams({
          line: selectedLine,
          limit: "50"
        }).toString()}`
      )
  });

  const handoverTemplatesQuery = useQuery({
    queryKey: ["mes-handover-templates", selectedLine],
    enabled: selectedLine.length > 0,
    queryFn: () =>
      apiFetch<MesShiftHandoverTemplateListResponse>(
        `/mes/handovers/templates?${new URLSearchParams({
          line: selectedLine,
          limit: "100"
        }).toString()}`
      )
  });

  const currentHandoverQuery = useQuery({
    queryKey: ["mes-handovers-current", selectedLine],
    enabled: selectedLine.length > 0,
    queryFn: () =>
      apiFetch<MesCurrentShiftHandoverResponse>(
        `/mes/handovers/current?${new URLSearchParams({
          line: selectedLine
        }).toString()}`
      )
  });

  const autoSelectedHandoverId =
    currentHandoverQuery.data?.handover?.handoverId ?? handoversQuery.data?.items[0]?.handoverId ?? "";
  const activeSelectedHandoverId = selectedHandoverId || autoSelectedHandoverId;

  const selectedHandoverQuery = useQuery({
    queryKey: ["mes-handover-detail", activeSelectedHandoverId],
    enabled: activeSelectedHandoverId.length > 0,
    queryFn: () => apiFetch<MesShiftHandoverDetailResponse>(`/mes/handovers/${activeSelectedHandoverId}`)
  });

  const effectivePolicyForm = useMemo(
    () => (policyFormDirty ? policyForm : buildEscalationPolicyFormState(escalationPolicyQuery.data)),
    [escalationPolicyQuery.data, policyForm, policyFormDirty]
  );

  function patchPolicyForm(patch: Partial<EscalationPolicyFormState>): void {
    setPolicyForm((current) => ({
      ...(policyFormDirty ? current : effectivePolicyForm),
      ...patch
    }));
    setPolicyFormDirty(true);
  }

  const scheduleMutation = useMutation({
    mutationFn: (payload: {
      workOrderId: string;
      machineId: string | null;
      scheduledStartAt: string;
      plannedDurationMinutes: number | null;
      dueAt: string | null;
      priority: number;
      schedulerNote: string | null;
    }) =>
      apiFetch(`/mes/dispatch/work-orders/${payload.workOrderId}/schedule`, {
        method: "PATCH",
        body: {
          machineId: payload.machineId,
          scheduledStartAt: new Date(payload.scheduledStartAt).toISOString(),
          plannedDurationMinutes: payload.plannedDurationMinutes,
          dueAt: payload.dueAt,
          priority: payload.priority,
          schedulerNote: payload.schedulerNote
        }
      }),
    onSuccess: () => {
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: ["mes-planner-dispatch", selectedLine] }),
        queryClient.invalidateQueries({ queryKey: ["mes-changeover-runs", selectedLine] })
      ]);
      toast.success("Schedule updated from planner grid.");
    },
    onError: (error) => {
      if (isApiRequestError(error)) {
        toast.error("Planner schedule update failed", { description: error.message });
        return;
      }
      toast.error("Planner schedule update failed", { description: "Unexpected scheduling error." });
    }
  });

  const bulkScheduleMutation = useMutation({
    mutationFn: () => {
      const parsedDuration = Number.parseInt(bulkScheduleDuration, 10);
      const parsedPriority = Number.parseInt(bulkSchedulePriority, 10);
      const plannedDurationMinutes = Number.isFinite(parsedDuration) ? Math.max(5, Math.min(1_440, parsedDuration)) : undefined;
      const priority = Number.isFinite(parsedPriority) ? Math.max(1, Math.min(5, parsedPriority)) : undefined;
      return apiFetch<MesDispatchBulkScheduleResponse>("/mes/dispatch/work-orders/bulk-schedule", {
        method: "POST",
        body: {
          line: selectedLine,
          dryRun: bulkScheduleDryRun,
          items: activeSelectedWorkOrderIds.map((workOrderId) => ({
            workOrderId,
            machineId: bulkScheduleMachineId.trim() || undefined,
            scheduledStartAt: bulkScheduleStartAt ? new Date(bulkScheduleStartAt).toISOString() : undefined,
            plannedDurationMinutes,
            dueAt: bulkScheduleDueAt ? new Date(bulkScheduleDueAt).toISOString() : undefined,
            priority,
            schedulerNote: bulkScheduleNote.trim() || undefined
          }))
        }
      });
    },
    onSuccess: (result) => {
      toast.success("Bulk scheduling complete", {
        description: `${result.summary.success} succeeded, ${result.summary.failed} failed (${result.dryRun ? "dry run" : "applied"}).`
      });
      if (!result.dryRun) {
        setSelectedWorkOrderIds([]);
      }
      void queryClient.invalidateQueries({ queryKey: ["mes-planner-dispatch", selectedLine] });
    },
    onError: (error) => {
      if (isApiRequestError(error)) {
        toast.error("Bulk scheduling failed", { description: error.message });
        return;
      }
      toast.error("Bulk scheduling failed", { description: "Unexpected bulk scheduling error." });
    }
  });

  const createPlannerTemplateMutation = useMutation({
    mutationFn: () =>
      apiFetch("/mes/planner/templates", {
        method: "POST",
        body: {
          line: selectedLine,
          name: plannerTemplateName.trim(),
          description: plannerTemplateDescription.trim() || undefined,
          scheduleDefaults: {
            machineId: bulkScheduleMachineId.trim() || null,
            scheduledStartAt: bulkScheduleStartAt ? new Date(bulkScheduleStartAt).toISOString() : null,
            plannedDurationMinutes: bulkScheduleDuration ? Number.parseInt(bulkScheduleDuration, 10) : null,
            dueAt: bulkScheduleDueAt ? new Date(bulkScheduleDueAt).toISOString() : null,
            priority: bulkSchedulePriority ? Number.parseInt(bulkSchedulePriority, 10) : null,
            schedulerNote: bulkScheduleNote.trim() || null
          }
        }
      }),
    onSuccess: () => {
      toast.success("Planner template saved");
      setPlannerTemplateName("");
      setPlannerTemplateDescription("");
      void plannerTemplatesQuery.refetch();
    },
    onError: (error) => {
      if (isApiRequestError(error)) {
        toast.error("Could not save template", { description: error.message });
        return;
      }
      toast.error("Could not save template", { description: "Unexpected template save error." });
    }
  });

  const deletePlannerTemplateMutation = useMutation({
    mutationFn: (templateId: string) =>
      apiFetch(`/mes/planner/templates/${templateId}`, {
        method: "DELETE"
      }),
    onSuccess: () => {
      toast.success("Planner template deleted");
      void plannerTemplatesQuery.refetch();
    },
    onError: (error) => {
      if (isApiRequestError(error)) {
        toast.error("Could not delete template", { description: error.message });
        return;
      }
      toast.error("Could not delete template", { description: "Unexpected template delete error." });
    }
  });

  const createStandardMutation = useMutation({
    mutationFn: () => {
      const parsedExpected = Number.parseInt(standardExpectedMinutes, 10);
      const expectedMinutes = Number.isFinite(parsedExpected) ? Math.max(1, parsedExpected) : 30;
      const parsedSteps = standardSteps
        .split("\n")
        .map((step) => step.trim())
        .filter((step) => step.length > 0);

      return apiFetch<MesChangeoverStandardCreateResponse>("/mes/changeover-standards", {
        method: "POST",
        body: {
          line: selectedLine,
          machineId: standardMachineId.trim() || undefined,
          name: standardName.trim(),
          description: standardDescription.trim() || undefined,
          expectedMinutes,
          steps: parsedSteps.length > 0 ? parsedSteps : undefined
        }
      });
    },
    onSuccess: (created) => {
      toast.success("Changeover standard created", {
        description: `${created.name} (${created.expectedMinutes}m) added.`
      });
      setStandardName("");
      setStandardDescription("");
      setStandardSteps("");
      setStandardExpectedMinutes("30");
      void queryClient.invalidateQueries({ queryKey: ["mes-changeover-standards", selectedLine] });
    },
    onError: (error) => {
      if (isApiRequestError(error)) {
        toast.error("Could not create standard", { description: error.message });
        return;
      }
      toast.error("Could not create standard", { description: "Unexpected error while creating standard." });
    }
  });

  const updateStandardMutation = useMutation({
    mutationFn: (payload: { standardId: string; active: boolean }) =>
      apiFetch<MesChangeoverStandardUpdateResponse>(`/mes/changeover-standards/${payload.standardId}`, {
        method: "PATCH",
        body: {
          active: payload.active
        }
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["mes-changeover-standards", selectedLine] });
    }
  });

  const createRunMutation = useMutation({
    mutationFn: () => {
      const parsedExpected = Number.parseInt(planRunExpectedMinutes, 10);
      const expectedMinutes = Number.isFinite(parsedExpected) ? parsedExpected : undefined;
      return apiFetch<MesChangeoverRunCreateResponse>("/mes/changeover-runs", {
        method: "POST",
        body: {
          line: selectedLine,
          standardId: planRunStandardId.trim() || undefined,
          workOrderId: planRunWorkOrderId.trim() || undefined,
          machineId: planRunMachineId.trim() || undefined,
          plannedStartAt: planRunStartAt ? new Date(planRunStartAt).toISOString() : undefined,
          expectedMinutes,
          note: planRunNote.trim() || undefined
        }
      });
    },
    onSuccess: (created) => {
      toast.success("Changeover run planned", {
        description: `Run ${created.runId} planned (${created.expectedMinutes}m expected).`
      });
      setPlanRunStandardId("");
      setPlanRunExpectedMinutes("");
      setPlanRunNote("");
      void queryClient.invalidateQueries({ queryKey: ["mes-changeover-runs", selectedLine] });
    },
    onError: (error) => {
      if (isApiRequestError(error)) {
        toast.error("Could not plan changeover run", { description: error.message });
        return;
      }
      toast.error("Could not plan changeover run", { description: "Unexpected run planning error." });
    }
  });

  const startRunMutation = useMutation({
    mutationFn: (payload: { runId: string; note?: string }) =>
      apiFetch<MesChangeoverRunUpdateResponse>(`/mes/changeover-runs/${payload.runId}/start`, {
        method: "PATCH",
        body: {
          note: payload.note
        }
      }),
    onSuccess: (updated) => {
      toast.success("Changeover started", { description: `Run ${updated.runId} is in progress.` });
      void queryClient.invalidateQueries({ queryKey: ["mes-changeover-runs", selectedLine] });
    }
  });

  const completeRunMutation = useMutation({
    mutationFn: (payload: { runId: string; note?: string }) =>
      apiFetch<MesChangeoverRunUpdateResponse>(`/mes/changeover-runs/${payload.runId}/complete`, {
        method: "PATCH",
        body: {
          note: payload.note
        }
      }),
    onSuccess: (updated) => {
      toast.success("Changeover completed", {
        description: `Actual ${updated.actualMinutes ?? 0}m · setup loss ${updated.setupLossMinutes ?? 0}m.`
      });
      setRunNoteDrafts((current) => ({ ...current, [updated.runId]: "" }));
      void queryClient.invalidateQueries({ queryKey: ["mes-changeover-runs", selectedLine] });
    }
  });

  const createMaintenanceWindowMutation = useMutation({
    mutationFn: () =>
      apiFetch<MesMaintenanceWindowCreateResponse>("/mes/maintenance-windows", {
        method: "POST",
        body: {
          line: selectedLine,
          machineId: windowMachineId.trim() || undefined,
          title: windowTitle.trim(),
          reason: windowReason.trim() || undefined,
          startsAt: new Date(windowStartAt).toISOString(),
          endsAt: new Date(windowEndAt).toISOString()
        }
      }),
    onSuccess: (created) => {
      toast.success("Maintenance window reserved", {
        description: `${created.title} is now blocking planning during its window.`
      });
      setWindowTitle("");
      setWindowReason("");
      setWindowStartAt("");
      setWindowEndAt("");
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: ["mes-maintenance-windows", selectedLine] }),
        queryClient.invalidateQueries({ queryKey: ["mes-planner-dispatch", selectedLine] })
      ]);
    },
    onError: (error) => {
      if (isApiRequestError(error)) {
        toast.error("Could not create maintenance window", { description: error.message });
        return;
      }
      toast.error("Could not create maintenance window", {
        description: "Unexpected error while creating maintenance reservation."
      });
    }
  });

  const updateMaintenanceWindowStatusMutation = useMutation({
    mutationFn: (payload: { windowId: string; status: "completed" | "cancelled"; closureNote?: string }) =>
      apiFetch<MesMaintenanceWindowUpdateResponse>(`/mes/maintenance-windows/${payload.windowId}/status`, {
        method: "PATCH",
        body: {
          status: payload.status,
          closureNote: payload.closureNote
        }
      }),
    onSuccess: (updated) => {
      toast.success("Maintenance window updated", {
        description: `${updated.title} is now ${updated.status}.`
      });
      setWindowClosureDrafts((current) => ({ ...current, [updated.windowId]: "" }));
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: ["mes-maintenance-windows", selectedLine] }),
        queryClient.invalidateQueries({ queryKey: ["mes-planner-dispatch", selectedLine] })
      ]);
    },
    onError: (error) => {
      if (isApiRequestError(error)) {
        toast.error("Could not update maintenance window", { description: error.message });
        return;
      }
      toast.error("Could not update maintenance window", { description: "Unexpected status update error." });
    }
  });

  const createPmTaskMutation = useMutation({
    mutationFn: () =>
      apiFetch<MesPmTaskCreateResponse>("/mes/pm-tasks", {
        method: "POST",
        body: {
          line: selectedLine,
          machineId: pmMachineId.trim() || undefined,
          title: pmTitle.trim(),
          description: pmDescription.trim() || undefined,
          dueAt: pmDueAt ? new Date(pmDueAt).toISOString() : undefined,
          lockPlanning: pmLockPlanning === "true"
        }
      }),
    onSuccess: (created) => {
      toast.success("PM task created", {
        description: `${created.title} is now ${created.status}.`
      });
      setPmTitle("");
      setPmDescription("");
      setPmDueAt("");
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: ["mes-pm-tasks", selectedLine] }),
        queryClient.invalidateQueries({ queryKey: ["mes-planner-dispatch", selectedLine] })
      ]);
    },
    onError: (error) => {
      if (isApiRequestError(error)) {
        toast.error("Could not create PM task", { description: error.message });
        return;
      }
      toast.error("Could not create PM task", { description: "Unexpected PM task creation error." });
    }
  });

  const updatePmTaskStatusMutation = useMutation({
    mutationFn: (payload: {
      taskId: string;
      status: "in_progress" | "resolved" | "cancelled";
      lockPlanning?: boolean;
      resolutionNote?: string;
    }) =>
      apiFetch<MesPmTaskUpdateResponse>(`/mes/pm-tasks/${payload.taskId}/status`, {
        method: "PATCH",
        body: {
          status: payload.status,
          lockPlanning: payload.lockPlanning,
          resolutionNote: payload.resolutionNote
        }
      }),
    onSuccess: (updated) => {
      toast.success("PM task updated", {
        description: `${updated.title} is now ${updated.status}.`
      });
      setPmResolutionDrafts((current) => ({ ...current, [updated.taskId]: "" }));
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: ["mes-pm-tasks", selectedLine] }),
        queryClient.invalidateQueries({ queryKey: ["mes-planner-dispatch", selectedLine] })
      ]);
    },
    onError: (error) => {
      if (isApiRequestError(error)) {
        toast.error("Could not update PM task", { description: error.message });
        return;
      }
      toast.error("Could not update PM task", { description: "Unexpected PM task status error." });
    }
  });

  const upsertEscalationPolicyMutation = useMutation({
    mutationFn: () => {
      const acknowledgeWithinMinutes = Math.max(
        1,
        Number.parseInt(effectivePolicyForm.acknowledgeWithinMinutes, 10) || 30
      );
      const resolveWithinMinutes = Math.max(
        1,
        Number.parseInt(effectivePolicyForm.resolveWithinMinutes, 10) || 240
      );
      const escalationIntervalMinutes = Math.max(
        1,
        Number.parseInt(effectivePolicyForm.escalationIntervalMinutes, 10) || 30
      );
      const escalationRoles = effectivePolicyForm.escalationRoles
        .split("\n")
        .map((role) => role.trim().toLowerCase())
        .filter((role) => role.length > 0);

      return apiFetch<MesExceptionEscalationPolicyResponse>("/mes/exception-escalation-policy", {
        method: "PUT",
        body: {
          line: selectedLine,
          acknowledgeWithinMinutes,
          resolveWithinMinutes,
          escalationIntervalMinutes,
          escalationRoles,
          active: effectivePolicyForm.active === "true"
        }
      });
    },
    onSuccess: (savedPolicy) => {
      setPolicyForm(buildEscalationPolicyFormState(savedPolicy));
      setPolicyFormDirty(false);
      toast.success("Escalation policy saved");
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: ["mes-exception-escalation-policy", selectedLine] }),
        queryClient.invalidateQueries({ queryKey: ["mes-exception-escalations", selectedLine] }),
        queryClient.invalidateQueries({ queryKey: ["mes-exceptions", selectedLine] }),
        queryClient.invalidateQueries({ queryKey: ["mes-tablet-exceptions", selectedLine] })
      ]);
    },
    onError: (error) => {
      if (isApiRequestError(error)) {
        toast.error("Could not save escalation policy", { description: error.message });
        return;
      }
      toast.error("Could not save escalation policy", { description: "Unexpected policy update error." });
    }
  });

  const createHandoverMutation = useMutation({
    mutationFn: () =>
      apiFetch<MesShiftHandoverCreateResponse>("/mes/handovers", {
        method: "POST",
        body: {
          line: selectedLine,
          templateId: handoverTemplateId || undefined,
          shiftCode: handoverShiftCode,
          startedAt: new Date(handoverStartedAt).toISOString(),
          endedAt: new Date(handoverEndedAt).toISOString(),
          summary: handoverSummary.trim() || undefined
        }
      }),
    onSuccess: (created) => {
      toast.success("Shift handover created", {
        description: `${created.shiftCode} shift draft is ready for entries.`
      });
      setHandoverSummary("");
      setHandoverTemplateId("");
      setSelectedHandoverId(created.handoverId);
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: ["mes-handovers", selectedLine] }),
        queryClient.invalidateQueries({ queryKey: ["mes-handovers-current", selectedLine] })
      ]);
    },
    onError: (error) => {
      if (isApiRequestError(error)) {
        toast.error("Could not create handover", { description: error.message });
        return;
      }
      toast.error("Could not create handover", { description: "Unexpected handover creation error." });
    }
  });

  const createHandoverEntryMutation = useMutation({
    mutationFn: () => {
      if (!activeSelectedHandoverId) {
        throw new Error("No handover selected");
      }

      return apiFetch<MesShiftHandoverEntryCreateResponse>(`/mes/handovers/${activeSelectedHandoverId}/entries`, {
        method: "POST",
        body: {
          category: handoverEntryCategory.trim(),
          priority: handoverEntryPriority,
          title: handoverEntryTitle.trim(),
          details: handoverEntryDetails.trim() || undefined,
          exceptionId: handoverEntryExceptionId.trim() || undefined
        }
      });
    },
    onSuccess: () => {
      toast.success("Handover entry added");
      setHandoverEntryTitle("");
      setHandoverEntryDetails("");
      setHandoverEntryExceptionId("");
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: ["mes-handover-detail", activeSelectedHandoverId] }),
        queryClient.invalidateQueries({ queryKey: ["mes-handovers", selectedLine] }),
        queryClient.invalidateQueries({ queryKey: ["mes-handovers-current", selectedLine] })
      ]);
    },
    onError: (error) => {
      if (isApiRequestError(error)) {
        toast.error("Could not add handover entry", { description: error.message });
        return;
      }
      toast.error("Could not add handover entry", { description: "Unexpected handover entry error." });
    }
  });

  const signoffHandoverMutation = useMutation({
    mutationFn: () => {
      if (!activeSelectedHandoverId) {
        throw new Error("No handover selected");
      }

      return apiFetch<MesShiftHandoverSignoffResponse>(`/mes/handovers/${activeSelectedHandoverId}/signoff`, {
        method: "POST",
        body: {
          summary: handoverSignoffSummary.trim() || undefined
        }
      });
    },
    onSuccess: () => {
      toast.success("Handover signed off");
      setHandoverSignoffSummary("");
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: ["mes-handover-detail", activeSelectedHandoverId] }),
        queryClient.invalidateQueries({ queryKey: ["mes-handovers", selectedLine] }),
        queryClient.invalidateQueries({ queryKey: ["mes-handovers-current", selectedLine] })
      ]);
    },
    onError: (error) => {
      if (isApiRequestError(error)) {
        toast.error("Could not sign off handover", { description: error.message });
        return;
      }
      toast.error("Could not sign off handover", { description: "Unexpected handover signoff error." });
    }
  });

  const dispatchItems = useMemo(() => dispatchQuery.data?.items ?? [], [dispatchQuery.data?.items]);
  const standards = useMemo(() => standardsQuery.data?.items ?? [], [standardsQuery.data?.items]);
  const runs = useMemo(() => runsQuery.data?.items ?? [], [runsQuery.data?.items]);
  const maintenanceWindows = useMemo(
    () => maintenanceQuery.data?.items ?? [],
    [maintenanceQuery.data?.items]
  );
  const pmTasks = useMemo(() => pmTasksQuery.data?.items ?? [], [pmTasksQuery.data?.items]);
  const openPmLockTasks = useMemo(
    () => pmTasks.filter((task) => task.lockPlanning && (task.status === "open" || task.status === "in_progress")),
    [pmTasks]
  );
  const escalationEvents = useMemo(
    () => escalationEventsQuery.data?.items ?? [],
    [escalationEventsQuery.data?.items]
  );
  const plannerTemplates = useMemo(
    () => plannerTemplatesQuery.data?.items ?? [],
    [plannerTemplatesQuery.data?.items]
  );
  const handoverTemplates = useMemo(
    () => handoverTemplatesQuery.data?.items ?? [],
    [handoverTemplatesQuery.data?.items]
  );
  const handovers = useMemo(() => handoversQuery.data?.items ?? [], [handoversQuery.data?.items]);
  const currentHandover = currentHandoverQuery.data?.handover ?? null;
  const selectedHandover = selectedHandoverQuery.data ?? null;

  const slotCount = (HORIZON_HOURS * 60) / SLOT_MINUTES;
  const slots = useMemo(
    () =>
      Array.from({ length: slotCount }, (_, idx) =>
        timelineAnchor.add(idx * SLOT_MINUTES, "minute")
      ),
    [slotCount, timelineAnchor]
  );

  const machineRows = useMemo(() => {
    const machineSet = new Set<string>();
    for (const item of dispatchItems) {
      if (item.machineId) {
        machineSet.add(item.machineId);
      }
    }
    for (const standard of standards) {
      if (standard.machineId) {
        machineSet.add(standard.machineId);
      }
    }
    for (const run of runs) {
      if (run.machineId) {
        machineSet.add(run.machineId);
      }
    }
    for (const window of maintenanceWindows) {
      if (window.machineId) {
        machineSet.add(window.machineId);
      }
    }
    for (const task of pmTasks) {
      if (task.machineId) {
        machineSet.add(task.machineId);
      }
    }
    if (machineSet.size === 0) {
      machineSet.add("M-100");
    }
    return Array.from(machineSet).sort();
  }, [dispatchItems, maintenanceWindows, pmTasks, runs, standards]);

  const backlogItems = useMemo(
    () => dispatchItems.filter((item) => item.status === "planned" && !item.scheduledStartAt),
    [dispatchItems]
  );

  const scheduledByMachineAndSlot = useMemo(() => {
    const mapping = new Map<string, Map<number, typeof dispatchItems>>();
    for (const item of dispatchItems) {
      if (!item.scheduledStartAt || !item.machineId) {
        continue;
      }
      const diffMinutes = dayjs(item.scheduledStartAt).diff(timelineAnchor, "minute");
      const slotIndex = Math.floor(diffMinutes / SLOT_MINUTES);
      if (slotIndex < 0 || slotIndex >= slotCount) {
        continue;
      }
      const machineMapping = mapping.get(item.machineId) ?? new Map<number, typeof dispatchItems>();
      const list = machineMapping.get(slotIndex) ?? [];
      list.push(item);
      machineMapping.set(slotIndex, list);
      mapping.set(item.machineId, machineMapping);
    }
    return mapping;
  }, [dispatchItems, slotCount, timelineAnchor]);

  const maintenanceSlotsByMachine = useMemo(() => {
    const mapping = new Map<string, Set<number>>();
    for (const machineId of machineRows) {
      const blockedSlots = new Set<number>();
      const relevantWindows = maintenanceWindows.filter(
        (window) =>
          window.status === "scheduled" && (!window.machineId || window.machineId === machineId)
      );

      if (relevantWindows.length === 0) {
        mapping.set(machineId, blockedSlots);
        continue;
      }

      for (let slotIndex = 0; slotIndex < slotCount; slotIndex += 1) {
        const slotStart = timelineAnchor.add(slotIndex * SLOT_MINUTES, "minute");
        const slotEnd = slotStart.add(SLOT_MINUTES, "minute");
        const blocked = relevantWindows.some(
          (window) =>
            dayjs(window.startsAt).isBefore(slotEnd) &&
            dayjs(window.endsAt).isAfter(slotStart)
        );
        if (blocked) {
          blockedSlots.add(slotIndex);
        }
      }

      mapping.set(machineId, blockedSlots);
    }
    return mapping;
  }, [machineRows, maintenanceWindows, slotCount, timelineAnchor]);

  const pmLockoutsByMachine = useMemo(() => {
    const mapping = new Map<string, typeof openPmLockTasks>();
    for (const machineId of machineRows) {
      const relevantTasks = openPmLockTasks.filter(
        (task) => !task.machineId || task.machineId === machineId
      );
      mapping.set(machineId, relevantTasks);
    }
    return mapping;
  }, [machineRows, openPmLockTasks]);

  const activeSelectedWorkOrderIds = selectedWorkOrderIds.filter((workOrderId) =>
    dispatchItems.some((item) => item.workOrderId === workOrderId)
  );

  function toggleWorkOrderSelection(workOrderId: string): void {
    setSelectedWorkOrderIds((current) =>
      current.includes(workOrderId)
        ? current.filter((value) => value !== workOrderId)
        : [...current, workOrderId]
    );
  }

  function applySelectedPlannerTemplate(templateId: string): void {
    setSelectedPlannerTemplateId(templateId);
    const template = plannerTemplates.find((item) => item.templateId === templateId);
    if (!template || !template.scheduleDefaults || typeof template.scheduleDefaults !== "object") {
      return;
    }
    const defaults = template.scheduleDefaults as Record<string, unknown>;
    setBulkScheduleMachineId(typeof defaults.machineId === "string" ? defaults.machineId : "");
    setBulkScheduleStartAt(
      typeof defaults.scheduledStartAt === "string"
        ? dayjs(defaults.scheduledStartAt).format("YYYY-MM-DDTHH:mm")
        : ""
    );
    setBulkScheduleDuration(
      typeof defaults.plannedDurationMinutes === "number" ? String(defaults.plannedDurationMinutes) : ""
    );
    setBulkScheduleDueAt(
      typeof defaults.dueAt === "string" ? dayjs(defaults.dueAt).format("YYYY-MM-DDTHH:mm") : ""
    );
    setBulkSchedulePriority(
      typeof defaults.priority === "number" ? String(defaults.priority) : ""
    );
    setBulkScheduleNote(typeof defaults.schedulerNote === "string" ? defaults.schedulerNote : "");
  }

  function findWorkOrder(workOrderId: string): (typeof dispatchItems)[number] | undefined {
    return dispatchItems.find((item) => item.workOrderId === workOrderId);
  }

  async function handleDropOnSlot(machineId: string, slotIndex: number): Promise<void> {
    if (!draggedWorkOrderId || !canPlan) {
      return;
    }

    if (maintenanceSlotsByMachine.get(machineId)?.has(slotIndex)) {
      toast.error("Slot blocked by maintenance window", {
        description: "Move this work order outside reserved maintenance time."
      });
      return;
    }

    const lockoutTasks = pmLockoutsByMachine.get(machineId) ?? [];
    if (lockoutTasks.length > 0) {
      toast.error("Planning lockout is active", {
        description: `Resolve PM task ${lockoutTasks[0].title} before scheduling this machine.`
      });
      return;
    }

    const workOrder = findWorkOrder(draggedWorkOrderId);
    if (!workOrder) {
      return;
    }

    const scheduledStartAt = timelineAnchor
      .add(slotIndex * SLOT_MINUTES, "minute")
      .format("YYYY-MM-DDTHH:mm");

    await scheduleMutation.mutateAsync({
      workOrderId: workOrder.workOrderId,
      machineId,
      scheduledStartAt,
      plannedDurationMinutes: workOrder.plannedDurationMinutes,
      dueAt: workOrder.dueAt,
      priority: workOrder.priority,
      schedulerNote: workOrder.schedulerNote
    });
  }

  if (lineOptions.length === 0) {
    return (
      <Alert variant="destructive">
        <TriangleAlert />
        <AlertTitle>No line scope available</AlertTitle>
        <AlertDescription>Planner mode requires at least one assigned line scope.</AlertDescription>
      </Alert>
    );
  }

  if (!canPlan) {
    return (
      <Alert variant="destructive">
        <TriangleAlert />
        <AlertTitle>Missing planner permission</AlertTitle>
        <AlertDescription>MES planner grid requires `mes:plan` permission.</AlertDescription>
      </Alert>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-semibold text-zinc-950">MES Planner Time Grid</h1>
          <p className="text-sm text-zinc-600">Drag planned work orders onto machine-time slots, while honoring maintenance windows and PM lockouts.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button asChild variant="secondary" size="sm">
            <Link to="/mes">Back To Control Deck</Link>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="gap-2"
            onClick={() => {
              void Promise.all([
                dispatchQuery.refetch(),
                standardsQuery.refetch(),
                runsQuery.refetch(),
                maintenanceQuery.refetch(),
                pmTasksQuery.refetch(),
                escalationPolicyQuery.refetch(),
                escalationEventsQuery.refetch(),
                plannerTemplatesQuery.refetch(),
                handoversQuery.refetch(),
                handoverTemplatesQuery.refetch(),
                currentHandoverQuery.refetch(),
                activeSelectedHandoverId ? selectedHandoverQuery.refetch() : Promise.resolve()
              ]);
            }}
          >
            <RefreshCw className="h-4 w-4" />
            Refresh
          </Button>
        </div>
      </div>

      <Card>
        <CardContent className="grid gap-3 py-4 md:grid-cols-[220px_220px_auto]">
          <div className="space-y-2">
            <Label htmlFor="planner-line">Line</Label>
            <Select
              value={selectedLine}
              onValueChange={(line) => {
                setSelectedLineState(line);
                setSelectedHandoverId("");
                setPolicyForm(buildEscalationPolicyFormState(undefined));
                setPolicyFormDirty(false);
              }}
            >
              <SelectTrigger id="planner-line">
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
            <Label htmlFor="planner-anchor">Grid Anchor</Label>
            <Input
              id="planner-anchor"
              type="datetime-local"
              value={toDatetimeLocal(timelineAnchorIso)}
              onChange={(event) =>
                setTimelineAnchorIso(
                  event.target.value
                    ? floorToSlotAnchor(dayjs(event.target.value)).toISOString()
                    : floorToSlotAnchor(dayjs()).toISOString()
                )
              }
            />
          </div>
          <div className="flex items-end gap-2">
            <Badge variant="outline" className="h-10 px-3 text-xs">
              {HORIZON_HOURS}h horizon · {SLOT_MINUTES}m slots
            </Badge>
            <Badge variant="outline" className="h-10 px-3 text-xs">
              {dispatchQuery.data?.summary.maintenanceWindows ?? 0} maintenance · {dispatchQuery.data?.summary.pmLockouts ?? 0} PM lockouts
            </Badge>
            <label className="inline-flex h-10 items-center gap-2 rounded-md border border-zinc-300 px-3 text-xs text-zinc-700">
              <input
                type="checkbox"
                checked={heatmapEnabled}
                onChange={(event) => setHeatmapEnabled(event.target.checked)}
              />
              Conflict heatmap
            </label>
            <Button
              type="button"
              variant="outline"
              className="h-10"
              onClick={() => setTimelineAnchorIso(floorToSlotAnchor(dayjs()).toISOString())}
            >
              Now
            </Button>
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-6 xl:grid-cols-[1.35fr_0.65fr]">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <CalendarRange className="h-5 w-5" />
              Planner Grid
            </CardTitle>
            <CardDescription>Drag each planned order chip and drop onto a machine/time cell to resequence.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {dispatchQuery.isFetching ? (
              <>
                <Skeleton className="h-16 w-full" />
                <Skeleton className="h-16 w-full" />
              </>
            ) : null}

            <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-medium text-zinc-700">Bulk Reschedule</p>
                <label className="flex items-center gap-2 text-xs text-zinc-700">
                  <input
                    type="checkbox"
                    checked={bulkScheduleDryRun}
                    onChange={(event) => setBulkScheduleDryRun(event.target.checked)}
                  />
                  Dry run
                </label>
              </div>
              <div className="mt-2 grid gap-2 md:grid-cols-3">
                <Input
                  value={bulkScheduleMachineId}
                  onChange={(event) => setBulkScheduleMachineId(event.target.value)}
                  placeholder="Machine ID (optional)"
                />
                <Input
                  type="datetime-local"
                  value={bulkScheduleStartAt}
                  onChange={(event) => setBulkScheduleStartAt(event.target.value)}
                />
                <Input
                  type="number"
                  min={5}
                  max={1440}
                  value={bulkScheduleDuration}
                  onChange={(event) => setBulkScheduleDuration(event.target.value)}
                  placeholder="Duration minutes"
                />
              </div>
              <div className="mt-2 grid gap-2 md:grid-cols-[1fr_140px_1fr_auto]">
                <Input
                  type="datetime-local"
                  value={bulkScheduleDueAt}
                  onChange={(event) => setBulkScheduleDueAt(event.target.value)}
                  placeholder="Due at"
                />
                <Input
                  type="number"
                  min={1}
                  max={5}
                  value={bulkSchedulePriority}
                  onChange={(event) => setBulkSchedulePriority(event.target.value)}
                  placeholder="Priority"
                />
                <Input
                  value={bulkScheduleNote}
                  onChange={(event) => setBulkScheduleNote(event.target.value)}
                  placeholder="Scheduler note"
                />
                <Button
                  type="button"
                  disabled={bulkScheduleMutation.isPending || activeSelectedWorkOrderIds.length === 0}
                  onClick={() => void bulkScheduleMutation.mutateAsync()}
                >
                  Apply To {activeSelectedWorkOrderIds.length}
                </Button>
              </div>
            </div>

            <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3">
              <p className="text-xs font-medium text-zinc-700">Planner Templates</p>
              <div className="mt-2 grid gap-2 md:grid-cols-[1fr_1fr_auto]">
                <Input
                  value={plannerTemplateName}
                  onChange={(event) => setPlannerTemplateName(event.target.value)}
                  placeholder="Template name"
                />
                <Input
                  value={plannerTemplateDescription}
                  onChange={(event) => setPlannerTemplateDescription(event.target.value)}
                  placeholder="Description (optional)"
                />
                <Button
                  type="button"
                  variant="outline"
                  disabled={createPlannerTemplateMutation.isPending || !plannerTemplateName.trim()}
                  onClick={() => void createPlannerTemplateMutation.mutateAsync()}
                >
                  Save Template
                </Button>
              </div>
              <div className="mt-2 grid gap-2 md:grid-cols-[1fr_auto_auto]">
                <Select value={selectedPlannerTemplateId || "__none"} onValueChange={(value) => applySelectedPlannerTemplate(value === "__none" ? "" : value)}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select template" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none">No template selected</SelectItem>
                    {plannerTemplates.map((template) => (
                      <SelectItem key={template.templateId} value={template.templateId}>
                        {template.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button
                  type="button"
                  variant="outline"
                  disabled={!selectedPlannerTemplateId}
                  onClick={() => applySelectedPlannerTemplate(selectedPlannerTemplateId)}
                >
                  Apply Template
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={deletePlannerTemplateMutation.isPending || !selectedPlannerTemplateId}
                  onClick={() => void deletePlannerTemplateMutation.mutateAsync(selectedPlannerTemplateId)}
                >
                  Delete
                </Button>
              </div>
            </div>

            <div className="rounded-lg border border-dashed border-zinc-300 bg-zinc-50 p-3">
              <p className="text-xs font-medium text-zinc-700">Unscheduled Backlog</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {backlogItems.length > 0 ? (
                  backlogItems.map((item) => (
                    <div key={item.workOrderId} className="inline-flex items-center gap-1 rounded-md border border-zinc-300 bg-white px-2 py-1 text-xs text-zinc-800">
                      <input
                        type="checkbox"
                        checked={selectedWorkOrderIds.includes(item.workOrderId)}
                        onChange={() => toggleWorkOrderSelection(item.workOrderId)}
                      />
                      <button
                        type="button"
                        draggable
                        onDragStart={() => setDraggedWorkOrderId(item.workOrderId)}
                        onDragEnd={() => setDraggedWorkOrderId(null)}
                        className="inline-flex items-center gap-1"
                      >
                        <GripVertical className="h-3 w-3 text-zinc-500" />
                        {item.orderCode} · P{item.priority}
                      </button>
                    </div>
                  ))
                ) : (
                  <p className="text-xs text-zinc-500">No unscheduled planned work orders.</p>
                )}
              </div>
            </div>

            <div className="overflow-x-auto rounded-lg border border-zinc-200">
              <div className="min-w-[1400px]">
                <div
                  className="grid border-b border-zinc-200 bg-zinc-50"
                  style={{ gridTemplateColumns: `180px repeat(${slotCount}, minmax(44px, 1fr))` }}
                >
                  <div className="p-2 text-xs font-medium text-zinc-700">Machine / Time</div>
                  {slots.map((slot) => (
                    <div key={slot.toISOString()} className="border-l border-zinc-200 p-1 text-[10px] text-zinc-600">
                      {slot.format("HH:mm")}
                    </div>
                  ))}
                </div>

                {machineRows.map((machineId) => {
                  const machineLockTasks = pmLockoutsByMachine.get(machineId) ?? [];
                  const maintenanceCount = maintenanceWindows.filter(
                    (window) =>
                      window.status === "scheduled" &&
                      (!window.machineId || window.machineId === machineId)
                  ).length;

                  return (
                    <div
                      key={machineId}
                      className="grid border-b border-zinc-100"
                      style={{ gridTemplateColumns: `180px repeat(${slotCount}, minmax(44px, 1fr))` }}
                    >
                      <div className="space-y-1 border-r border-zinc-200 bg-white p-2 text-xs font-medium text-zinc-800">
                        <p>{machineId}</p>
                        <div className="flex flex-wrap gap-1">
                          {maintenanceCount > 0 ? (
                            <Badge variant="outline" className="h-5 border-amber-300 bg-amber-50 text-[10px] text-amber-700">
                              {maintenanceCount} maint
                            </Badge>
                          ) : null}
                          {machineLockTasks.length > 0 ? (
                            <Badge variant="outline" className="h-5 border-red-300 bg-red-50 text-[10px] text-red-700">
                              {machineLockTasks.length} PM lock
                            </Badge>
                          ) : null}
                        </div>
                      </div>
                      {slots.map((slot, slotIndex) => {
                        const orders = scheduledByMachineAndSlot.get(machineId)?.get(slotIndex) ?? [];
                        const blockedByMaintenance =
                          maintenanceSlotsByMachine.get(machineId)?.has(slotIndex) ?? false;
                        const blockedByPm = machineLockTasks.length > 0;
                        const hasConflict = heatmapEnabled && orders.some((order) => order.conflictWorkOrderIds.length > 0);
                        const cellClass = blockedByPm
                          ? "min-h-12 border-l border-zinc-100 bg-red-50/30 p-1"
                          : blockedByMaintenance
                            ? "min-h-12 border-l border-zinc-100 bg-amber-50/40 p-1"
                            : hasConflict
                              ? "min-h-12 border-l border-zinc-100 bg-orange-50/40 p-1"
                              : "min-h-12 border-l border-zinc-100 p-1";

                        return (
                          <div
                            key={`${machineId}-${slot.toISOString()}`}
                            className={cellClass}
                            onDragOver={(event) => event.preventDefault()}
                            onDrop={(event) => {
                              event.preventDefault();
                              void handleDropOnSlot(machineId, slotIndex);
                            }}
                          >
                            <div className="space-y-1">
                              {orders.map((item) => (
                                <button
                                  key={item.workOrderId}
                                  type="button"
                                  draggable
                                  onDragStart={() => setDraggedWorkOrderId(item.workOrderId)}
                                  onDragEnd={() => setDraggedWorkOrderId(null)}
                                  onClick={() => toggleWorkOrderSelection(item.workOrderId)}
                                  className={`w-full rounded border px-1 py-1 text-left text-[10px] ${
                                    selectedWorkOrderIds.includes(item.workOrderId)
                                      ? "border-blue-600 bg-blue-100 text-blue-900"
                                      : "border-blue-300 bg-blue-50 text-blue-800"
                                  }`}
                                >
                                  <p className="truncate font-medium">{item.orderCode}</p>
                                  <p className="truncate">
                                    {item.plannedDurationMinutes ?? "n/a"}m · P{item.priority}
                                  </p>
                                </button>
                              ))}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </div>
          </CardContent>
        </Card>

        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Wrench className="h-4 w-4" />
                Maintenance Windows
              </CardTitle>
              <CardDescription>Reserve downtime windows that block planner drops and schedule patches.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              <div className="grid gap-2 sm:grid-cols-2">
                <Input
                  value={windowTitle}
                  onChange={(event) => setWindowTitle(event.target.value)}
                  placeholder="Window title"
                />
                <Input
                  value={windowMachineId}
                  onChange={(event) => setWindowMachineId(event.target.value)}
                  placeholder="Machine (optional)"
                />
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <Input
                  type="datetime-local"
                  value={windowStartAt}
                  onChange={(event) => setWindowStartAt(event.target.value)}
                />
                <Input
                  type="datetime-local"
                  value={windowEndAt}
                  onChange={(event) => setWindowEndAt(event.target.value)}
                />
              </div>
              <Input
                value={windowReason}
                onChange={(event) => setWindowReason(event.target.value)}
                placeholder="Reason (optional)"
              />
              <Button
                type="button"
                className="w-full"
                disabled={
                  createMaintenanceWindowMutation.isPending ||
                  !windowTitle.trim() ||
                  !windowStartAt ||
                  !windowEndAt
                }
                onClick={() => void createMaintenanceWindowMutation.mutateAsync()}
              >
                Reserve Maintenance Window
              </Button>
              <div className="space-y-2">
                {maintenanceQuery.isFetching ? <Skeleton className="h-16 w-full" /> : null}
                {maintenanceWindows.slice(0, 8).map((window) => (
                  <div key={window.windowId} className="rounded border border-zinc-200 bg-zinc-50 p-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-medium text-zinc-800">{window.title}</p>
                      <Badge variant="outline" className={maintenanceStatusBadgeClass(window.status)}>
                        {window.status}
                      </Badge>
                    </div>
                    <p className="mt-1 text-zinc-600">
                      {window.machineId ?? "all machines"} · {dayjs(window.startsAt).format("MMM D HH:mm")} - {dayjs(window.endsAt).format("HH:mm")}
                    </p>
                    {window.reason ? <p className="mt-1 text-zinc-500">{window.reason}</p> : null}
                    {window.status === "scheduled" ? (
                      <div className="mt-2 grid gap-2 sm:grid-cols-[1fr_auto_auto]">
                        <Input
                          value={windowClosureDrafts[window.windowId] ?? ""}
                          onChange={(event) =>
                            setWindowClosureDrafts((current) => ({
                              ...current,
                              [window.windowId]: event.target.value
                            }))
                          }
                          placeholder="Closure note (optional)"
                        />
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={updateMaintenanceWindowStatusMutation.isPending}
                          onClick={() =>
                            void updateMaintenanceWindowStatusMutation.mutateAsync({
                              windowId: window.windowId,
                              status: "completed",
                              closureNote: windowClosureDrafts[window.windowId]?.trim() || undefined
                            })
                          }
                        >
                          Complete
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={updateMaintenanceWindowStatusMutation.isPending}
                          onClick={() =>
                            void updateMaintenanceWindowStatusMutation.mutateAsync({
                              windowId: window.windowId,
                              status: "cancelled",
                              closureNote: windowClosureDrafts[window.windowId]?.trim() || undefined
                            })
                          }
                        >
                          Cancel
                        </Button>
                      </div>
                    ) : null}
                  </div>
                ))}
                {maintenanceWindows.length === 0 && !maintenanceQuery.isFetching ? (
                  <p className="text-xs text-zinc-500">No active maintenance windows for this line.</p>
                ) : null}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <ShieldBan className="h-4 w-4" />
                PM Lockouts
              </CardTitle>
              <CardDescription>Open PM work can enforce planning lockouts until resolved.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              {canManage ? (
                <>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <Input
                      value={pmTitle}
                      onChange={(event) => setPmTitle(event.target.value)}
                      placeholder="PM task title"
                    />
                    <Input
                      value={pmMachineId}
                      onChange={(event) => setPmMachineId(event.target.value)}
                      placeholder="Machine (optional)"
                    />
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <Input
                      type="datetime-local"
                      value={pmDueAt}
                      onChange={(event) => setPmDueAt(event.target.value)}
                    />
                    <Select value={pmLockPlanning} onValueChange={setPmLockPlanning}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="true">Planning lock enabled</SelectItem>
                        <SelectItem value="false">Advisory only</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <Textarea
                    value={pmDescription}
                    onChange={(event) => setPmDescription(event.target.value)}
                    rows={2}
                    placeholder="PM scope/details (optional)"
                  />
                  <Button
                    type="button"
                    className="w-full"
                    disabled={createPmTaskMutation.isPending || !pmTitle.trim()}
                    onClick={() => void createPmTaskMutation.mutateAsync()}
                  >
                    Create PM Task
                  </Button>
                </>
              ) : (
                <Alert>
                  <AlertTitle>Read-only PM view</AlertTitle>
                  <AlertDescription>Only `mes:manage` users can create or resolve PM lockouts.</AlertDescription>
                </Alert>
              )}

              <div className="space-y-2">
                {pmTasksQuery.isFetching ? <Skeleton className="h-16 w-full" /> : null}
                {pmTasks.slice(0, 8).map((task) => (
                  <div key={task.taskId} className="rounded border border-zinc-200 bg-zinc-50 p-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-medium text-zinc-800">{task.title}</p>
                      <Badge variant="outline" className={pmStatusBadgeClass(task.status)}>
                        {task.status}
                      </Badge>
                    </div>
                    <p className="mt-1 text-zinc-600">
                      {task.machineId ?? "all machines"} · {task.lockPlanning ? "planning lock" : "advisory"}
                    </p>
                    {task.dueAt ? (
                      <p className="mt-1 text-zinc-500">Due {dayjs(task.dueAt).format("MMM D, YYYY HH:mm")}</p>
                    ) : null}
                    {task.description ? <p className="mt-1 text-zinc-500">{task.description}</p> : null}
                    {canManage && (task.status === "open" || task.status === "in_progress") ? (
                      <div className="mt-2 grid gap-2 sm:grid-cols-[1fr_auto_auto]">
                        <Input
                          value={pmResolutionDrafts[task.taskId] ?? ""}
                          onChange={(event) =>
                            setPmResolutionDrafts((current) => ({
                              ...current,
                              [task.taskId]: event.target.value
                            }))
                          }
                          placeholder="Resolution note (required to close)"
                        />
                        {task.status === "open" ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={updatePmTaskStatusMutation.isPending}
                            onClick={() =>
                              void updatePmTaskStatusMutation.mutateAsync({
                                taskId: task.taskId,
                                status: "in_progress",
                                lockPlanning: task.lockPlanning
                              })
                            }
                          >
                            Start PM
                          </Button>
                        ) : null}
                        <Button
                          type="button"
                          size="sm"
                          disabled={updatePmTaskStatusMutation.isPending}
                          onClick={() =>
                            void updatePmTaskStatusMutation.mutateAsync({
                              taskId: task.taskId,
                              status: "resolved",
                              lockPlanning: task.lockPlanning,
                              resolutionNote: pmResolutionDrafts[task.taskId]?.trim() || undefined
                            })
                          }
                        >
                          Resolve
                        </Button>
                      </div>
                    ) : null}
                  </div>
                ))}
                {pmTasks.length === 0 && !pmTasksQuery.isFetching ? (
                  <p className="text-xs text-zinc-500">No PM tasks for this line.</p>
                ) : null}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <BellRing className="h-4 w-4" />
                Exception Escalation
              </CardTitle>
              <CardDescription>Configure SLA policy and review escalation events for this line.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {canManage ? (
                <>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <Input
                      type="number"
                      min={1}
                      value={effectivePolicyForm.acknowledgeWithinMinutes}
                      onChange={(event) =>
                        patchPolicyForm({ acknowledgeWithinMinutes: event.target.value })
                      }
                      placeholder="Ack SLA (min)"
                    />
                    <Input
                      type="number"
                      min={1}
                      value={effectivePolicyForm.resolveWithinMinutes}
                      onChange={(event) => patchPolicyForm({ resolveWithinMinutes: event.target.value })}
                      placeholder="Resolve SLA (min)"
                    />
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <Input
                      type="number"
                      min={1}
                      value={effectivePolicyForm.escalationIntervalMinutes}
                      onChange={(event) =>
                        patchPolicyForm({ escalationIntervalMinutes: event.target.value })
                      }
                      placeholder="Escalation interval (min)"
                    />
                    <Select
                      value={effectivePolicyForm.active}
                      onValueChange={(value) => patchPolicyForm({ active: value as "true" | "false" })}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="true">Policy active</SelectItem>
                        <SelectItem value="false">Policy disabled</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <Textarea
                    rows={3}
                    value={effectivePolicyForm.escalationRoles}
                    onChange={(event) => patchPolicyForm({ escalationRoles: event.target.value })}
                    placeholder="Escalation roles (one per line)"
                  />
                  <Button
                    type="button"
                    className="w-full"
                    disabled={upsertEscalationPolicyMutation.isPending || !effectivePolicyForm.escalationRoles.trim()}
                    onClick={() => void upsertEscalationPolicyMutation.mutateAsync()}
                  >
                    Save Escalation Policy
                  </Button>
                </>
              ) : (
                <Alert>
                  <AlertTitle>Read-only escalation policy</AlertTitle>
                  <AlertDescription>Only `mes:manage` users can update policy settings.</AlertDescription>
                </Alert>
              )}

              <div className="rounded border border-zinc-200 bg-zinc-50 p-2 text-xs text-zinc-700">
                <p className="font-medium text-zinc-800">Current Policy Snapshot</p>
                <p className="mt-1">
                  Ack {escalationPolicyQuery.data?.acknowledgeWithinMinutes ?? 30}m · Resolve{" "}
                  {escalationPolicyQuery.data?.resolveWithinMinutes ?? 240}m · Interval{" "}
                  {escalationPolicyQuery.data?.escalationIntervalMinutes ?? 30}m
                </p>
                <p className="mt-1">
                  Roles: {(escalationPolicyQuery.data?.escalationRoles ?? ["supervisor", "department_manager", "plant_admin"]).join(" -> ")}
                </p>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-medium text-zinc-700">Recent Escalations</p>
                {escalationEventsQuery.isFetching ? <Skeleton className="h-16 w-full" /> : null}
                {escalationEvents.slice(0, 6).map((event) => (
                  <div key={event.eventId} className="rounded border border-zinc-200 bg-zinc-50 p-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-medium text-zinc-800">{event.exception.title}</p>
                      <Badge variant="outline" className="border-violet-300 bg-violet-50 text-violet-700">
                        L{event.escalationLevel}{" -> "}{event.escalatedToRole}
                      </Badge>
                    </div>
                    <p className="mt-1 text-zinc-600">
                      {escalationReasonLabel(event.reason)} · {dayjs(event.createdAt).format("MMM D, h:mm A")}
                    </p>
                  </div>
                ))}
                {escalationEvents.length === 0 && !escalationEventsQuery.isFetching ? (
                  <p className="text-xs text-zinc-500">No escalation events yet for this line.</p>
                ) : null}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <NotebookPen className="h-4 w-4" />
                Shift Handover Logbook
              </CardTitle>
              <CardDescription>Capture shift notes with unresolved-exception carry-forward on sign-off.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {canPlan ? (
                <>
                  <Select
                    value={handoverTemplateId || "__none"}
                    onValueChange={(value) => {
                      const nextValue = value === "__none" ? "" : value;
                      setHandoverTemplateId(nextValue);
                      const template = handoverTemplates.find((item) => item.templateId === nextValue);
                      if (!template) {
                        return;
                      }
                      setHandoverShiftCode(template.shiftCode as "A" | "B" | "C");
                      const start = handoverStartedAt
                        ? dayjs(handoverStartedAt)
                        : dayjs().startOf("hour");
                      setHandoverEndedAt(start.add(template.durationMinutes, "minute").format("YYYY-MM-DDTHH:mm"));
                      if (template.summaryTemplate) {
                        setHandoverSummary(template.summaryTemplate);
                      }
                    }}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Handover template (optional)" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none">No template</SelectItem>
                      {handoverTemplates.map((template) => (
                        <SelectItem key={template.templateId} value={template.templateId}>
                          {template.name} · Shift {template.shiftCode} · {template.durationMinutes}m
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <div className="grid gap-2 sm:grid-cols-3">
                    <Select value={handoverShiftCode} onValueChange={(value) => setHandoverShiftCode(value as "A" | "B" | "C")}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="A">Shift A</SelectItem>
                        <SelectItem value="B">Shift B</SelectItem>
                        <SelectItem value="C">Shift C</SelectItem>
                      </SelectContent>
                    </Select>
                    <Input
                      type="datetime-local"
                      value={handoverStartedAt}
                      onChange={(event) => setHandoverStartedAt(event.target.value)}
                    />
                    <Input
                      type="datetime-local"
                      value={handoverEndedAt}
                      onChange={(event) => setHandoverEndedAt(event.target.value)}
                    />
                  </div>
                  <Textarea
                    rows={2}
                    value={handoverSummary}
                    onChange={(event) => setHandoverSummary(event.target.value)}
                    placeholder="Initial handover summary (optional)"
                  />
                  <Button
                    type="button"
                    className="w-full"
                    disabled={createHandoverMutation.isPending || !handoverStartedAt || !handoverEndedAt}
                    onClick={() => void createHandoverMutation.mutateAsync()}
                  >
                    Create Shift Handover Draft
                  </Button>
                </>
              ) : (
                <Alert>
                  <AlertTitle>Read-only handover view</AlertTitle>
                  <AlertDescription>`mes:plan` is required to create handovers and entries.</AlertDescription>
                </Alert>
              )}

              <div className="rounded border border-zinc-200 bg-zinc-50 p-2 text-xs text-zinc-700">
                <p className="font-medium text-zinc-800">Current Shift</p>
                <p className="mt-1">
                  {currentHandover
                    ? `${currentHandover.shiftCode} · ${currentHandover.status} · ${currentHandover.entryCount} entries`
                    : "No active shift handover window"}
                </p>
              </div>

              <Select
                value={activeSelectedHandoverId || "__none"}
                onValueChange={(value) => setSelectedHandoverId(value === "__none" ? "" : value)}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Select handover" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none">No handover selected</SelectItem>
                  {handovers.map((handover) => (
                    <SelectItem key={handover.handoverId} value={handover.handoverId}>
                      {handover.shiftCode} · {handover.status} · {dayjs(handover.startedAt).format("MMM D HH:mm")}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              {selectedHandover ? (
                <div className="space-y-2 rounded border border-zinc-200 bg-zinc-50 p-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-medium text-zinc-800">
                      Shift {selectedHandover.shiftCode} · {dayjs(selectedHandover.startedAt).format("MMM D HH:mm")} - {dayjs(selectedHandover.endedAt).format("HH:mm")}
                    </p>
                    <div className="flex items-center gap-2">
                      <Badge variant="outline">
                        {selectedHandover.status}
                      </Badge>
                      <Button asChild size="sm" variant="outline">
                        <Link to={`/mes/planner/handover/${selectedHandover.handoverId}/print`} target="_blank" rel="noreferrer">
                          Print Summary
                        </Link>
                      </Button>
                    </div>
                  </div>
                  {selectedHandover.entries?.length ? (
                    <div className="space-y-1">
                      {selectedHandover.entries.slice(0, 6).map((entry) => (
                        <div key={entry.entryId} className="rounded border border-zinc-200 bg-white p-2">
                          <p className="font-medium text-zinc-800">{entry.title}</p>
                          <p className="text-zinc-600">
                            {entry.category} · {entry.priority}
                            {entry.exception ? ` · ${entry.exception.status}` : ""}
                          </p>
                          {entry.exception ? (
                            <div className="mt-1">
                              <Badge
                                variant="outline"
                                className={
                                  dayjs().diff(entry.exception.createdAt, "hour") >= 24
                                    ? "border-red-300 bg-red-50 text-red-700"
                                    : dayjs().diff(entry.exception.createdAt, "hour") >= 8
                                      ? "border-amber-300 bg-amber-50 text-amber-700"
                                      : "border-zinc-300 bg-zinc-100 text-zinc-700"
                                }
                              >
                                Exception age {dayjs().diff(entry.exception.createdAt, "hour")}h
                              </Badge>
                            </div>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-zinc-500">No entries captured yet.</p>
                  )}

                  {canPlan && selectedHandover.status === "draft" ? (
                    <div className="space-y-2 rounded border border-dashed border-zinc-300 bg-white p-2">
                      <div className="grid gap-2 sm:grid-cols-3">
                        <Input
                          value={handoverEntryCategory}
                          onChange={(event) => setHandoverEntryCategory(event.target.value)}
                          placeholder="Category"
                        />
                        <Select value={handoverEntryPriority} onValueChange={setHandoverEntryPriority}>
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
                          value={handoverEntryExceptionId}
                          onChange={(event) => setHandoverEntryExceptionId(event.target.value)}
                          placeholder="Exception ID (optional)"
                        />
                      </div>
                      <Input
                        value={handoverEntryTitle}
                        onChange={(event) => setHandoverEntryTitle(event.target.value)}
                        placeholder="Entry title"
                      />
                      <Textarea
                        rows={2}
                        value={handoverEntryDetails}
                        onChange={(event) => setHandoverEntryDetails(event.target.value)}
                        placeholder="Entry details (optional)"
                      />
                      <Button
                        type="button"
                        className="w-full"
                        disabled={createHandoverEntryMutation.isPending || !handoverEntryTitle.trim()}
                        onClick={() => void createHandoverEntryMutation.mutateAsync()}
                      >
                        Add Handover Entry
                      </Button>
                    </div>
                  ) : null}

                  {canManage && selectedHandover.status === "draft" ? (
                    <div className="space-y-2 rounded border border-dashed border-zinc-300 bg-white p-2">
                      <Input
                        value={handoverSignoffSummary}
                        onChange={(event) => setHandoverSignoffSummary(event.target.value)}
                        placeholder="Sign-off summary (optional)"
                      />
                      <Button
                        type="button"
                        className="w-full"
                        disabled={signoffHandoverMutation.isPending}
                        onClick={() => void signoffHandoverMutation.mutateAsync()}
                      >
                        Sign Off And Carry Forward Unresolved Exceptions
                      </Button>
                    </div>
                  ) : null}
                </div>
              ) : (
                <p className="text-xs text-zinc-500">Select a handover to manage entries and sign-off.</p>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Changeover Standards</CardTitle>
              <CardDescription>Define standard setup work with expected duration.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              <Input
                value={standardName}
                onChange={(event) => setStandardName(event.target.value)}
                placeholder="Standard name"
              />
              <div className="grid gap-2 sm:grid-cols-2">
                <Input
                  value={standardMachineId}
                  onChange={(event) => setStandardMachineId(event.target.value)}
                  placeholder="Machine (optional)"
                />
                <Input
                  type="number"
                  min={1}
                  max={480}
                  value={standardExpectedMinutes}
                  onChange={(event) => setStandardExpectedMinutes(event.target.value)}
                  placeholder="Expected min"
                />
              </div>
              <Input
                value={standardDescription}
                onChange={(event) => setStandardDescription(event.target.value)}
                placeholder="Description (optional)"
              />
              <Textarea
                value={standardSteps}
                onChange={(event) => setStandardSteps(event.target.value)}
                rows={3}
                placeholder="One step per line (optional)"
              />
              <Button
                type="button"
                className="w-full"
                disabled={createStandardMutation.isPending || !standardName.trim()}
                onClick={() => void createStandardMutation.mutateAsync()}
              >
                Add Standard
              </Button>
              <div className="space-y-2">
                {standardsQuery.isFetching ? <Skeleton className="h-16 w-full" /> : null}
                {standards.slice(0, 6).map((standard) => (
                  <div key={standard.standardId} className="rounded border border-zinc-200 bg-zinc-50 p-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-medium text-zinc-800">{standard.name}</p>
                      <Badge variant={standard.active ? "secondary" : "outline"}>
                        {standard.active ? "active" : "archived"}
                      </Badge>
                    </div>
                    <p className="mt-1 text-zinc-600">
                      {standard.expectedMinutes}m · machine {standard.machineId ?? "any"}
                    </p>
                    <div className="mt-2 flex justify-end">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={updateStandardMutation.isPending}
                        onClick={() =>
                          void updateStandardMutation.mutateAsync({
                            standardId: standard.standardId,
                            active: !standard.active
                          })
                        }
                      >
                        {standard.active ? "Archive" : "Activate"}
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Setup Loss Tracking</CardTitle>
              <CardDescription>Plan changeovers, then start/complete runs to capture setup loss.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              <Select value={planRunStandardId || "__none"} onValueChange={(value) => setPlanRunStandardId(value === "__none" ? "" : value)}>
                <SelectTrigger className="bg-white">
                  <SelectValue placeholder="Standard (optional)" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none">No standard</SelectItem>
                  {standards.filter((item) => item.active).map((standard) => (
                    <SelectItem key={standard.standardId} value={standard.standardId}>
                      {standard.name} ({standard.expectedMinutes}m)
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={planRunWorkOrderId || "__none"} onValueChange={(value) => setPlanRunWorkOrderId(value === "__none" ? "" : value)}>
                <SelectTrigger className="bg-white">
                  <SelectValue placeholder="Work order (optional)" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none">No work order</SelectItem>
                  {dispatchItems.map((item) => (
                    <SelectItem key={item.workOrderId} value={item.workOrderId}>
                      {item.orderCode} ({item.machineId ?? "unassigned"})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <div className="grid gap-2 sm:grid-cols-2">
                <Input
                  value={planRunMachineId}
                  onChange={(event) => setPlanRunMachineId(event.target.value)}
                  placeholder="Machine (optional)"
                />
                <Input
                  type="number"
                  min={1}
                  max={480}
                  value={planRunExpectedMinutes}
                  onChange={(event) => setPlanRunExpectedMinutes(event.target.value)}
                  placeholder="Expected min (if no standard)"
                />
              </div>
              <Input
                type="datetime-local"
                value={planRunStartAt}
                onChange={(event) => setPlanRunStartAt(event.target.value)}
                placeholder="Planned start"
              />
              <Input
                value={planRunNote}
                onChange={(event) => setPlanRunNote(event.target.value)}
                placeholder="Note (optional)"
              />
              <Button
                type="button"
                className="w-full"
                disabled={createRunMutation.isPending}
                onClick={() => void createRunMutation.mutateAsync()}
              >
                Plan Changeover Run
              </Button>

              <div className="rounded border border-zinc-200 bg-zinc-50 p-2">
                <p className="text-xs font-medium text-zinc-700">Loss Summary</p>
                <div className="mt-1 grid grid-cols-2 gap-2 text-xs text-zinc-700">
                  <p>In Progress: {runsQuery.data?.summary.inProgress ?? 0}</p>
                  <p>Completed: {runsQuery.data?.summary.completed ?? 0}</p>
                  <p>Total Loss: {runsQuery.data?.summary.totalSetupLossMinutes ?? 0}m</p>
                  <p>Positive Loss: {runsQuery.data?.summary.positiveSetupLossMinutes ?? 0}m</p>
                </div>
              </div>

              <div className="space-y-2">
                {runsQuery.isFetching ? <Skeleton className="h-16 w-full" /> : null}
                {runs.slice(0, 8).map((run) => (
                  <div key={run.runId} className="rounded border border-zinc-200 bg-zinc-50 p-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-medium text-zinc-800">{run.standard?.name ?? "Ad-hoc changeover"}</p>
                      <Badge variant="outline" className={runStatusBadgeClass(run.status)}>
                        {run.status}
                      </Badge>
                    </div>
                    <p className="mt-1 text-zinc-600">
                      Exp {run.expectedMinutes}m · Actual {run.actualMinutes ?? "-"}m · Loss {run.setupLossMinutes ?? "-"}m
                    </p>
                    <p className="mt-1 text-zinc-500">
                      {run.machineId ?? "No machine"} · {run.workOrderId ?? "No work order"}
                    </p>
                    {canExecute && run.status !== "completed" && run.status !== "cancelled" ? (
                      <div className="mt-2 grid gap-2 sm:grid-cols-[1fr_auto_auto]">
                        <Input
                          value={runNoteDrafts[run.runId] ?? ""}
                          onChange={(event) =>
                            setRunNoteDrafts((current) => ({
                              ...current,
                              [run.runId]: event.target.value
                            }))
                          }
                          placeholder="Run note (optional)"
                        />
                        {run.status === "planned" ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              void startRunMutation.mutateAsync({
                                runId: run.runId,
                                note: runNoteDrafts[run.runId]?.trim() || undefined
                              })
                            }
                          >
                            Start
                          </Button>
                        ) : null}
                        {run.status === "in_progress" ? (
                          <Button
                            type="button"
                            size="sm"
                            onClick={() =>
                              void completeRunMutation.mutateAsync({
                                runId: run.runId,
                                note: runNoteDrafts[run.runId]?.trim() || undefined
                              })
                            }
                          >
                            Complete
                          </Button>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

      <Card className="border-zinc-200">
        <CardContent className="flex flex-wrap items-center gap-3 py-4 text-sm text-zinc-700">
          <Clock3 className="h-4 w-4 text-zinc-500" />
          <span>Drag order chips to resequence. Grid updates dispatch schedule and machine assignment in one action.</span>
          <span className="text-zinc-500">Planning blocked: {dispatchQuery.data?.summary.planningBlocked ?? 0}</span>
        </CardContent>
      </Card>
    </div>
  );
}
