import { useMemo, useState, type FormEvent, type ReactElement } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import dayjs from "dayjs";
import Papa from "papaparse";
import { useSearchParams } from "react-router-dom";
import { Download, FileClock, Search } from "lucide-react";
import { useAuth } from "@/app/auth-context";
import { isApiRequestError } from "@/lib/api-error";
import { entityTypeLabel } from "@/lib/labels";
import type { AuditEventItem, AuditEventsResponse } from "@/lib/api-types";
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from "@/components/ui/table";

interface AuditFilters {
  entityType:
    | "work_instruction"
    | "skill"
    | "skill_assignment"
    | "work_order"
    | "work_order_operation"
    | "downtime_event"
    | "quality_check"
    | "nonconformance"
    | "mes_exception"
    | "exception_escalation_policy"
    | "exception_escalation_event"
    | "shift_handover"
    | "shift_handover_entry"
    | "changeover_standard"
    | "changeover_run"
    | "maintenance_window"
    | "pm_task"
    | "material_lot"
    | "integration_sync_job";
  entityId: string;
  action: string;
  from: string;
  to: string;
  limit: string;
}

function toIsoOrUndefined(localDateTime: string): string | undefined {
  if (!localDateTime) {
    return undefined;
  }
  return new Date(localDateTime).toISOString();
}

function getInitialFilters(searchParams: URLSearchParams): AuditFilters {
  return {
    entityType:
      (searchParams.get("entityType") as AuditFilters["entityType"]) ?? "work_instruction",
    entityId: searchParams.get("entityId") ?? "",
    action: searchParams.get("action") ?? "",
    from: "",
    to: "",
    limit: "50"
  };
}

export function AuditPage(): ReactElement {
  const { apiFetch } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();

  const [filters, setFilters] = useState<AuditFilters>(() => getInitialFilters(searchParams));
  const [submittedFilters, setSubmittedFilters] = useState<AuditFilters>(() => getInitialFilters(searchParams));

  const auditQuery = useInfiniteQuery({
    queryKey: ["audit-events", submittedFilters],
    enabled: submittedFilters.entityId.length > 0,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => {
      const params = new URLSearchParams();
      params.set("entityType", submittedFilters.entityType);
      params.set("entityId", submittedFilters.entityId);
      params.set("limit", submittedFilters.limit);

      if (submittedFilters.action) {
        params.set("action", submittedFilters.action);
      }

      const fromIso = toIsoOrUndefined(submittedFilters.from);
      const toIso = toIsoOrUndefined(submittedFilters.to);

      if (fromIso) {
        params.set("from", fromIso);
      }

      if (toIso) {
        params.set("to", toIso);
      }

      if (pageParam) {
        params.set("cursor", pageParam);
      }

      return apiFetch<AuditEventsResponse>(`/audit-events?${params.toString()}`);
    },
    getNextPageParam: (lastPage) => lastPage.page.nextCursor ?? undefined
  });

  const auditItems = useMemo(() => {
    if (!auditQuery.data) {
      return [];
    }
    return auditQuery.data.pages.flatMap((page) => page.items);
  }, [auditQuery.data]);

  const errorMessage = useMemo(() => {
    if (!auditQuery.error) {
      return null;
    }

    if (isApiRequestError(auditQuery.error)) {
      return auditQuery.error.message;
    }

    return "Unexpected error while querying audit events.";
  }, [auditQuery.error]);

  function handleFiltersSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();

    const normalized: AuditFilters = {
      ...filters,
      entityId: filters.entityId.trim(),
      action: filters.action.trim(),
      limit: filters.limit || "50"
    };

    setSubmittedFilters(normalized);

    const nextParams = new URLSearchParams();
    nextParams.set("entityType", normalized.entityType);
    nextParams.set("entityId", normalized.entityId);

    if (normalized.action) {
      nextParams.set("action", normalized.action);
    }

    setSearchParams(nextParams);
  }

  function exportCsv(): void {
    if (!auditItems.length) {
      return;
    }

    const rows = auditItems.map((item) => ({
      id: item.id,
      entityType: item.entityType,
      entityId: item.entityId,
      action: item.action,
      actorUserId: item.actorUserId,
      occurredAt: item.occurredAt,
      metadata: JSON.stringify(item.metadata)
    }));

    const csv = Papa.unparse(rows);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);

    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `audit-export-${Date.now()}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-6">
      <h1 className="text-xl font-semibold text-zinc-950">Audit</h1>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <FileClock className="h-5 w-5" />
            Query Filters
          </CardTitle>
          <CardDescription>Set entity scope and date range, then run the query.</CardDescription>
        </CardHeader>
        <CardContent>
          <form className="grid gap-4 md:grid-cols-3 xl:grid-cols-6" onSubmit={handleFiltersSubmit}>
            <div className="space-y-2">
              <Label htmlFor="entity-type">Entity Type</Label>
              <Select
                value={filters.entityType}
                onValueChange={(value) =>
                  setFilters((previous) => ({
                    ...previous,
                    entityType: value as AuditFilters["entityType"]
                  }))
                }
              >
                <SelectTrigger id="entity-type" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="work_instruction">{entityTypeLabel("work_instruction")}</SelectItem>
                  <SelectItem value="skill">{entityTypeLabel("skill")}</SelectItem>
                  <SelectItem value="skill_assignment">{entityTypeLabel("skill_assignment")}</SelectItem>
                  <SelectItem value="work_order">{entityTypeLabel("work_order")}</SelectItem>
                  <SelectItem value="work_order_operation">{entityTypeLabel("work_order_operation")}</SelectItem>
                  <SelectItem value="downtime_event">{entityTypeLabel("downtime_event")}</SelectItem>
                  <SelectItem value="quality_check">{entityTypeLabel("quality_check")}</SelectItem>
                  <SelectItem value="nonconformance">{entityTypeLabel("nonconformance")}</SelectItem>
                  <SelectItem value="mes_exception">{entityTypeLabel("mes_exception")}</SelectItem>
                  <SelectItem value="exception_escalation_policy">{entityTypeLabel("exception_escalation_policy")}</SelectItem>
                  <SelectItem value="exception_escalation_event">{entityTypeLabel("exception_escalation_event")}</SelectItem>
                  <SelectItem value="shift_handover">{entityTypeLabel("shift_handover")}</SelectItem>
                  <SelectItem value="shift_handover_entry">{entityTypeLabel("shift_handover_entry")}</SelectItem>
                  <SelectItem value="changeover_standard">{entityTypeLabel("changeover_standard")}</SelectItem>
                  <SelectItem value="changeover_run">{entityTypeLabel("changeover_run")}</SelectItem>
                  <SelectItem value="maintenance_window">{entityTypeLabel("maintenance_window")}</SelectItem>
                  <SelectItem value="pm_task">{entityTypeLabel("pm_task")}</SelectItem>
                  <SelectItem value="material_lot">{entityTypeLabel("material_lot")}</SelectItem>
                  <SelectItem value="integration_sync_job">{entityTypeLabel("integration_sync_job")}</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="entity-id">Entity ID</Label>
              <Input
                id="entity-id"
                value={filters.entityId}
                onChange={(event) => setFilters((previous) => ({ ...previous, entityId: event.target.value }))}
                placeholder="Enter an entity ID"
                required
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="action">Action (optional)</Label>
              <Input
                id="action"
                value={filters.action}
                onChange={(event) => setFilters((previous) => ({ ...previous, action: event.target.value }))}
                placeholder="e.g. signature.created"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="from">From</Label>
              <Input
                id="from"
                type="datetime-local"
                value={filters.from}
                onChange={(event) => setFilters((previous) => ({ ...previous, from: event.target.value }))}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="to">To</Label>
              <Input
                id="to"
                type="datetime-local"
                value={filters.to}
                onChange={(event) => setFilters((previous) => ({ ...previous, to: event.target.value }))}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="limit">Limit</Label>
              <div className="flex gap-2">
                <Input
                  id="limit"
                  type="number"
                  min={1}
                  max={500}
                  value={filters.limit}
                  onChange={(event) => setFilters((previous) => ({ ...previous, limit: event.target.value }))}
                />
                <Button type="submit" className="gap-2">
                  <Search className="h-4 w-4" />
                  Run
                </Button>
              </div>
            </div>
          </form>
        </CardContent>
      </Card>

      {!submittedFilters.entityId && !auditQuery.data ? (
        <div className="rounded-lg border border-dashed border-zinc-300 bg-white px-6 py-10 text-center">
          <FileClock className="mx-auto h-8 w-8 text-zinc-400" />
          <p className="mt-3 text-sm text-zinc-600">Enter an entity ID above and run the query to view audit events.</p>
        </div>
      ) : null}

      {auditQuery.isFetching && !auditQuery.data ? (
        <Card>
          <CardContent className="space-y-3 py-6">
            <Skeleton className="h-5 w-40" />
            <Skeleton className="h-64 w-full" />
          </CardContent>
        </Card>
      ) : null}

      {errorMessage ? (
        <Alert variant="destructive">
          <AlertTitle>Audit query failed</AlertTitle>
          <AlertDescription>{errorMessage}</AlertDescription>
        </Alert>
      ) : null}

      {auditQuery.data ? (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-3">
            <div>
              <CardTitle>Results</CardTitle>
              <CardDescription>{auditItems.length} event{auditItems.length === 1 ? "" : "s"} found</CardDescription>
            </div>
            <Button variant="outline" className="gap-2" onClick={exportCsv} disabled={auditItems.length === 0}>
              <Download className="h-4 w-4" />
              Export CSV
            </Button>
          </CardHeader>
          <CardContent>
            {auditItems.length === 0 ? (
              <div className="rounded-lg border border-dashed border-zinc-300 px-4 py-8 text-center text-sm text-zinc-500">
                No events matched this filter. Try adjusting the date range or action.
              </div>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-zinc-200">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>When</TableHead>
                      <TableHead>Action</TableHead>
                      <TableHead>Actor</TableHead>
                      <TableHead>Entity</TableHead>
                      <TableHead>Metadata</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {auditItems.map((item: AuditEventItem) => (
                      <TableRow key={item.id}>
                        <TableCell className="whitespace-nowrap text-xs text-zinc-600">
                          {dayjs(item.occurredAt).format("MMM D, YYYY h:mm A")}
                        </TableCell>
                        <TableCell>
                          <Badge variant="secondary" className="text-[11px]">
                            {item.action}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-xs">{item.actorUserId ?? "system"}</TableCell>
                        <TableCell className="text-xs">
                          {entityTypeLabel(item.entityType)}: {item.entityId}
                        </TableCell>
                        <TableCell className="max-w-[260px] truncate font-mono text-xs text-zinc-500">
                          {JSON.stringify(item.metadata)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}

            {auditQuery.hasNextPage ? (
              <div className="mt-4 flex justify-center">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void auditQuery.fetchNextPage()}
                  disabled={auditQuery.isFetchingNextPage}
                >
                  {auditQuery.isFetchingNextPage ? "Loading..." : "Load More"}
                </Button>
              </div>
            ) : null}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
