import { useMemo, useState, type ReactElement } from "react";
import { useQuery } from "@tanstack/react-query";
import dayjs from "dayjs";
import { Link } from "react-router-dom";
import { BookOpenCheck, GraduationCap, ShieldCheck } from "lucide-react";
import { useAuth } from "@/app/auth-context";
import type { SkillAssignmentListResponse, WorkInstructionListResponse } from "@/lib/api-types";
import { hasSessionPermission } from "@/lib/permissions";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";

function getLineScopes(scopes: Array<{ scopeType: string; scopeValue: string }> | undefined): string[] {
  if (!scopes) {
    return [];
  }

  const lines = scopes.filter((scope) => scope.scopeType === "line").map((scope) => scope.scopeValue);
  return Array.from(new Set(lines));
}

export function TrainingPage(): ReactElement {
  const { apiFetch, session } = useAuth();
  const lineOptions = useMemo(() => getLineScopes(session?.user.scopes), [session?.user.scopes]);
  const [selectedLineState, setSelectedLineState] = useState("");
  const selectedLine = selectedLineState || lineOptions[0] || "";

  const canManageInstructions = useMemo(
    () => hasSessionPermission(session, "work_instruction:manage"),
    [session]
  );

  const instructionsQuery = useQuery({
    queryKey: ["training-work-instructions", selectedLine],
    enabled: selectedLine.length > 0,
    queryFn: () =>
      apiFetch<WorkInstructionListResponse>(
        `/work-instructions?${new URLSearchParams({
          line: selectedLine,
          limit: "100"
        }).toString()}`
      )
  });

  const dueSoonQuery = useQuery({
    queryKey: ["training-retraining-due-soon", selectedLine],
    enabled: selectedLine.length > 0,
    queryFn: () =>
      apiFetch<SkillAssignmentListResponse>(
        `/skills/assignments?${new URLSearchParams({
          line: selectedLine,
          dueBefore: dayjs().add(14, "day").toISOString(),
          sort: "dueAt",
          limit: "12"
        }).toString()}`
      )
  });

  if (lineOptions.length === 0) {
    return (
      <Alert variant="destructive">
        <AlertTitle>No training scope available</AlertTitle>
        <AlertDescription>Your account does not have a line scope for Training.</AlertDescription>
      </Alert>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-zinc-950">Training</h1>
          <p className="text-sm text-zinc-600">Work instructions, signature acknowledgements, and skills/retraining.</p>
        </div>
        <div className="flex items-center gap-2">
          {canManageInstructions ? (
            <Badge variant="secondary" className="gap-1">
              <ShieldCheck className="h-3.5 w-3.5" />
              Instruction publish enabled
            </Badge>
          ) : null}
          <Button asChild variant="outline">
            <Link to="/training/skills">
              <GraduationCap className="mr-2 h-4 w-4" />
              Open Skills Matrix
            </Link>
          </Button>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Instruction Library</CardTitle>
          <CardDescription>Published instructions for the selected line.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="w-full max-w-xs space-y-2">
            <Label htmlFor="training-line-filter">Line</Label>
            <Select value={selectedLine} onValueChange={setSelectedLineState}>
              <SelectTrigger id="training-line-filter">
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

          {instructionsQuery.isLoading ? (
            <div className="space-y-2">
              <Skeleton className="h-16 w-full" />
              <Skeleton className="h-16 w-full" />
            </div>
          ) : null}

          {!instructionsQuery.isLoading && (instructionsQuery.data?.items.length ?? 0) === 0 ? (
            <div className="rounded-md border border-dashed border-zinc-300 p-6 text-sm text-zinc-600">
              No published instructions are available for this line.
            </div>
          ) : null}

          <div className="space-y-3">
            {(instructionsQuery.data?.items ?? []).map((instruction) => (
              <div key={instruction.instructionId} className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-zinc-200 p-3">
                <div>
                  <p className="font-medium text-zinc-900">{instruction.title}</p>
                  <p className="text-xs text-zinc-500">
                    {instruction.machine.name} ({instruction.machine.id}) · v{instruction.publishedVersion.version}
                    {instruction.publishedVersion.publishedAt
                      ? ` · published ${dayjs(instruction.publishedVersion.publishedAt).format("MMM D, YYYY h:mm A")}`
                      : ""}
                  </p>
                </div>
                <Button asChild size="sm">
                  <Link to={`/training/instructions/${instruction.instructionId}`}>
                    <BookOpenCheck className="mr-2 h-4 w-4" />
                    Open
                  </Link>
                </Button>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Retraining Due Soon</CardTitle>
          <CardDescription>Upcoming assignments due in the next 14 days for the selected line.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {dueSoonQuery.isLoading ? (
            <div className="space-y-2">
              <Skeleton className="h-14 w-full" />
              <Skeleton className="h-14 w-full" />
            </div>
          ) : null}

          {(dueSoonQuery.data?.items ?? []).length === 0 && !dueSoonQuery.isLoading ? (
            <div className="rounded-md border border-dashed border-zinc-300 p-6 text-sm text-zinc-600">
              No due-soon retraining assignments found for this line.
            </div>
          ) : null}

          <div className="space-y-2">
            {(dueSoonQuery.data?.items ?? []).map((assignment) => (
              <div key={assignment.assignmentId} className="rounded-md border border-zinc-200 p-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-medium text-zinc-900">{assignment.skill.name}</p>
                  <Badge variant="outline">{assignment.status.replaceAll("_", " ")}</Badge>
                </div>
                <p className="mt-1 text-xs text-zinc-600">
                  Assigned to {assignment.assignee.displayName}
                  {assignment.dueAt
                    ? ` · due ${dayjs(assignment.dueAt).format("MMM D, YYYY h:mm A")}`
                    : " · no due date"}
                </p>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
