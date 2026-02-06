import { type ReactElement } from "react";
import { useQuery } from "@tanstack/react-query";
import dayjs from "dayjs";
import { useParams } from "react-router-dom";
import { useAuth } from "@/app/auth-context";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { isApiRequestError } from "@/lib/api-error";
import type { MesHandoverPrintSummaryResponse } from "@/lib/api-types";

export function HandoverPrintPage(): ReactElement {
  const { handoverId } = useParams<{ handoverId: string }>();
  const { apiFetch } = useAuth();

  const printQuery = useQuery({
    queryKey: ["mes-handover-print", handoverId],
    enabled: Boolean(handoverId),
    queryFn: () => apiFetch<MesHandoverPrintSummaryResponse>(`/mes/handovers/${handoverId ?? ""}/print-summary`)
  });

  if (!handoverId) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Missing handover ID</AlertTitle>
        <AlertDescription>Cannot render print summary without a handover identifier.</AlertDescription>
      </Alert>
    );
  }

  if (printQuery.isLoading) {
    return <Skeleton className="h-48 w-full" />;
  }

  if (printQuery.error) {
    const message = isApiRequestError(printQuery.error)
      ? printQuery.error.message
      : "Unexpected error while loading print summary.";

    return (
      <Alert variant="destructive">
        <AlertTitle>Print summary unavailable</AlertTitle>
        <AlertDescription>{message}</AlertDescription>
      </Alert>
    );
  }

  if (!printQuery.data) {
    return (
      <Alert variant="destructive">
        <AlertTitle>No print summary data</AlertTitle>
        <AlertDescription>The print summary response was empty.</AlertDescription>
      </Alert>
    );
  }

  const data = printQuery.data;

  return (
    <div className="space-y-4 print:space-y-2">
      <div className="flex items-center justify-between print:hidden">
        <h1 className="text-xl font-semibold text-zinc-900">{data.printable.title}</h1>
        <Button type="button" onClick={() => window.print()}>
          Print
        </Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{data.printable.title}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <p>
            Shift {data.printable.shiftCode} · {dayjs(data.printable.startedAt).format("MMM D, YYYY HH:mm")} -{" "}
            {dayjs(data.printable.endedAt).format("HH:mm")}
          </p>
          <p>Generated {dayjs(data.summary.generatedAt).format("MMM D, YYYY h:mm A")}</p>
          <p>
            Entries: {data.summary.totalEntries} · Unresolved entries: {data.summary.unresolvedEntries} · Carried forward: {data.summary.carriedForwardEntries}
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Entries</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          {(data.handover.entries ?? []).map((entry) => (
            <div key={entry.entryId} className="rounded border border-zinc-200 p-2">
              <p className="font-medium text-zinc-900">{entry.title}</p>
              <p className="text-zinc-600">
                {entry.category} · {entry.priority}
                {entry.exception ? ` · ${entry.exception.status}` : ""}
              </p>
              {entry.details ? <p className="mt-1 text-zinc-700">{entry.details}</p> : null}
            </div>
          ))}
          {(data.handover.entries ?? []).length === 0 ? (
            <p className="text-zinc-500">No entries recorded.</p>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
