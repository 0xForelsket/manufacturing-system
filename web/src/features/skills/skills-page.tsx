import { useMemo, useState, type FormEvent, type ReactElement } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";
import { AlertTriangle, Plus, Sparkles, Target, Users } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/app/auth-context";
import { isApiRequestError } from "@/lib/api-error";
import {
  skillAssignmentStatusLabel
} from "@/lib/labels";
import type {
  SkillAssignmentCreateResponse,
  SkillAssignmentItem,
  SkillAssignmentListResponse,
  SkillAssignmentStatus,
  SkillAssignmentUpdateResponse,
  SkillCreateResponse,
  SkillListResponse,
  SkillMatrixResponse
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from "@/components/ui/table";

const MANAGER_ROLES = new Set(["supervisor", "department_manager", "plant_admin", "system_admin"]);

type AssignmentStatusFilter = "all" | SkillAssignmentStatus;

function getLineScopes(scopes: Array<{ scopeType: string; scopeValue: string }> | undefined): string[] {
  if (!scopes) {
    return [];
  }
  const lines = scopes.filter((scope) => scope.scopeType === "line").map((scope) => scope.scopeValue);
  return Array.from(new Set(lines));
}

function normalizeSkillKey(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 64);
}

function nextStatusTransitions(status: SkillAssignmentStatus): SkillAssignmentStatus[] {
  if (status === "assigned") {
    return ["in_progress", "completed"];
  }
  if (status === "in_progress") {
    return ["completed"];
  }
  return [];
}

function transitionLabel(toStatus: SkillAssignmentStatus): string {
  if (toStatus === "in_progress") {
    return "Start";
  }
  if (toStatus === "completed") {
    return "Complete";
  }
  return skillAssignmentStatusLabel(toStatus);
}

export function SkillsPage(): ReactElement {
  const { apiFetch, session } = useAuth();
  const queryClient = useQueryClient();

  const lineOptions = useMemo(() => getLineScopes(session?.user.scopes), [session?.user.scopes]);
  const canManageSkills = useMemo(() => MANAGER_ROLES.has(session?.user.role ?? ""), [session?.user.role]);
  const [selectedLineState, setSelectedLineState] = useState("");
  const selectedLine = selectedLineState || lineOptions[0] || "";
  const [assignmentStatusFilter, setAssignmentStatusFilter] = useState<AssignmentStatusFilter>("all");
  const [assigneeFilter, setAssigneeFilter] = useState("__all");
  const [skillName, setSkillName] = useState("");
  const [skillKey, setSkillKey] = useState("");
  const [skillDescription, setSkillDescription] = useState("");
  const [selectedSkillId, setSelectedSkillId] = useState("");
  const [selectedAssigneeId, setSelectedAssigneeId] = useState("");
  const [assignmentDueAt, setAssignmentDueAt] = useState("");
  const [assignmentNote, setAssignmentNote] = useState("");

  const skillsQuery = useQuery({
    queryKey: ["skills", selectedLine],
    enabled: selectedLine.length > 0,
    queryFn: () => {
      const params = new URLSearchParams({
        line: selectedLine,
        limit: "100",
        active: "true"
      });
      return apiFetch<SkillListResponse>(`/skills?${params.toString()}`);
    }
  });

  const matrixQuery = useQuery({
    queryKey: ["skills-matrix", selectedLine],
    enabled: selectedLine.length > 0,
    queryFn: () => {
      const params = new URLSearchParams({
        line: selectedLine
      });
      return apiFetch<SkillMatrixResponse>(`/skills/matrix?${params.toString()}`);
    }
  });

  const assignmentsQuery = useQuery({
    queryKey: ["skill-assignments", selectedLine, assignmentStatusFilter, assigneeFilter, canManageSkills],
    enabled: selectedLine.length > 0,
    queryFn: () => {
      const params = new URLSearchParams({
        line: selectedLine,
        limit: "100"
      });

      if (assignmentStatusFilter !== "all") {
        params.set("status", assignmentStatusFilter);
      }

      if (canManageSkills && assigneeFilter !== "__all") {
        params.set("userId", assigneeFilter);
      }

      return apiFetch<SkillAssignmentListResponse>(`/skills/assignments?${params.toString()}`);
    }
  });

  const createSkillMutation = useMutation({
    mutationFn: (payload: { key: string; name: string; description?: string; line: string }) =>
      apiFetch<SkillCreateResponse>("/skills", {
        method: "POST",
        body: payload
      }),
    onSuccess: (created) => {
      toast.success("Skill created", {
        description: `${created.name} is now available on ${created.line}.`
      });
      setSkillName("");
      setSkillKey("");
      setSkillDescription("");
      void queryClient.invalidateQueries({ queryKey: ["skills", selectedLine] });
      void queryClient.invalidateQueries({ queryKey: ["skills-matrix", selectedLine] });
    },
    onError: (error) => {
      if (isApiRequestError(error)) {
        toast.error("Skill creation failed", { description: error.message });
        return;
      }
      toast.error("Skill creation failed", { description: "Unexpected error while creating skill." });
    }
  });

  const assignSkillMutation = useMutation({
    mutationFn: (payload: {
      skillId: string;
      assigneeUserId: string;
      line: string;
      dueAt?: string;
      note?: string;
    }) =>
      apiFetch<SkillAssignmentCreateResponse>("/skills/assignments", {
        method: "POST",
        body: payload
      }),
    onSuccess: (created) => {
      toast.success("Skill assigned", {
        description: `${created.skill.name} assigned to ${created.assignee.displayName}.`
      });
      setSelectedSkillId("");
      setSelectedAssigneeId("");
      setAssignmentDueAt("");
      setAssignmentNote("");
      void queryClient.invalidateQueries({ queryKey: ["skill-assignments", selectedLine] });
      void queryClient.invalidateQueries({ queryKey: ["skills-matrix", selectedLine] });
    },
    onError: (error) => {
      if (isApiRequestError(error)) {
        toast.error("Assignment failed", { description: error.message });
        return;
      }
      toast.error("Assignment failed", { description: "Unexpected error while assigning skill." });
    }
  });

  const updateAssignmentMutation = useMutation({
    mutationFn: (payload: { assignmentId: string; status: SkillAssignmentStatus }) =>
      apiFetch<SkillAssignmentUpdateResponse>(`/skills/assignments/${payload.assignmentId}/status`, {
        method: "PATCH",
        body: {
          status: payload.status
        }
      }),
    onSuccess: (updated) => {
      toast.success("Assignment updated", {
        description: `${updated.skill.name} is now ${skillAssignmentStatusLabel(updated.status)}.`
      });
      void queryClient.invalidateQueries({ queryKey: ["skill-assignments", selectedLine] });
      void queryClient.invalidateQueries({ queryKey: ["skills-matrix", selectedLine] });
    },
    onError: (error) => {
      if (isApiRequestError(error)) {
        toast.error("Status update failed", { description: error.message });
        return;
      }
      toast.error("Status update failed", { description: "Unexpected error while updating assignment." });
    }
  });

  const matrixCellMap = useMemo(() => {
    const map = new Map<string, SkillMatrixResponse["cells"][number]>();
    for (const cell of matrixQuery.data?.cells ?? []) {
      map.set(`${cell.userId}:${cell.skillId}`, cell);
    }
    return map;
  }, [matrixQuery.data?.cells]);

  const currentSummary = useMemo(() => {
    const summaries = matrixQuery.data?.summary ?? [];
    if (canManageSkills) {
      return summaries.reduce(
        (acc, item) => {
          acc.assigned += item.assigned;
          acc.inProgress += item.inProgress;
          acc.completed += item.completed;
          return acc;
        },
        { assigned: 0, inProgress: 0, completed: 0 }
      );
    }

    const own = summaries.find((item) => item.userId === session?.user.id);
    return {
      assigned: own?.assigned ?? 0,
      inProgress: own?.inProgress ?? 0,
      completed: own?.completed ?? 0
    };
  }, [canManageSkills, matrixQuery.data?.summary, session?.user.id]);

  const assignmentItems = assignmentsQuery.data?.items ?? [];
  const skills = skillsQuery.data?.items ?? [];

  const assignmentsError = assignmentsQuery.error && isApiRequestError(assignmentsQuery.error)
    ? assignmentsQuery.error.message
    : null;

  const skillsError = skillsQuery.error && isApiRequestError(skillsQuery.error)
    ? skillsQuery.error.message
    : null;

  function handleCreateSkill(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (!selectedLine) {
      return;
    }

    const normalizedName = skillName.trim();
    if (!normalizedName) {
      return;
    }

    const normalizedKey = (skillKey.trim() || normalizeSkillKey(normalizedName)).slice(0, 64);
    void createSkillMutation.mutateAsync({
      key: normalizedKey,
      name: normalizedName,
      description: skillDescription.trim() || undefined,
      line: selectedLine
    });
  }

  function handleAssignSkill(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (!selectedLine || !selectedSkillId || !selectedAssigneeId) {
      return;
    }

    void assignSkillMutation.mutateAsync({
      line: selectedLine,
      skillId: selectedSkillId,
      assigneeUserId: selectedAssigneeId,
      dueAt: assignmentDueAt ? new Date(assignmentDueAt).toISOString() : undefined,
      note: assignmentNote.trim() || undefined
    });
  }

  function canUpdateAssignment(item: SkillAssignmentItem): boolean {
    if (canManageSkills) {
      return true;
    }
    return item.assignee.id === session?.user.id;
  }

  if (lineOptions.length === 0) {
    return (
      <Alert variant="destructive">
        <AlertTriangle />
        <AlertTitle>No line scope available</AlertTitle>
        <AlertDescription>Skills Matrix requires at least one assigned line scope.</AlertDescription>
      </Alert>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-zinc-950">Skills Matrix</h1>
          <p className="text-sm text-zinc-600">
            {canManageSkills ? "Assign and track line capability coverage." : "Track and complete your assigned skills."}
          </p>
        </div>
        <div className="w-[220px]">
          <Label htmlFor="skills-line-filter" className="mb-2 block text-xs text-zinc-500">
            Line
          </Label>
          <Select value={selectedLine} onValueChange={setSelectedLineState}>
            <SelectTrigger id="skills-line-filter" className="w-full">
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
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <Card>
          <CardContent className="flex items-center justify-between py-5">
            <div>
              <p className="text-xs uppercase tracking-wide text-zinc-500">Assigned</p>
              <p className="text-2xl font-semibold text-zinc-900">{currentSummary.assigned}</p>
            </div>
            <Target className="h-5 w-5 text-zinc-400" />
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex items-center justify-between py-5">
            <div>
              <p className="text-xs uppercase tracking-wide text-zinc-500">In Progress</p>
              <p className="text-2xl font-semibold text-zinc-900">{currentSummary.inProgress}</p>
            </div>
            <Sparkles className="h-5 w-5 text-zinc-400" />
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex items-center justify-between py-5">
            <div>
              <p className="text-xs uppercase tracking-wide text-zinc-500">Completed</p>
              <p className="text-2xl font-semibold text-zinc-900">{currentSummary.completed}</p>
            </div>
            <Users className="h-5 w-5 text-zinc-400" />
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 xl:grid-cols-[1.2fr_0.8fr]">
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Assignments</CardTitle>
              <CardDescription>
                {canManageSkills ? "Monitor assignment progress across your line." : "Update your current assignments."}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="assignment-status-filter">Status</Label>
                  <Select
                    value={assignmentStatusFilter}
                    onValueChange={(value) => setAssignmentStatusFilter(value as AssignmentStatusFilter)}
                  >
                    <SelectTrigger id="assignment-status-filter" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All</SelectItem>
                      <SelectItem value="assigned">Assigned</SelectItem>
                      <SelectItem value="in_progress">In Progress</SelectItem>
                      <SelectItem value="completed">Completed</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {canManageSkills ? (
                  <div className="space-y-2">
                    <Label htmlFor="assignment-user-filter">Assignee</Label>
                    <Select value={assigneeFilter} onValueChange={setAssigneeFilter}>
                      <SelectTrigger id="assignment-user-filter" className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__all">All Assignees</SelectItem>
                        {(matrixQuery.data?.users ?? []).map((user) => (
                          <SelectItem key={user.id} value={user.id}>
                            {user.displayName}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                ) : null}
              </div>

              {assignmentsQuery.isFetching ? (
                <div className="space-y-2">
                  <Skeleton className="h-12 w-full" />
                  <Skeleton className="h-12 w-full" />
                </div>
              ) : null}

              {assignmentsError ? (
                <Alert variant="destructive">
                  <AlertTitle>Could not load assignments</AlertTitle>
                  <AlertDescription>{assignmentsError}</AlertDescription>
                </Alert>
              ) : null}

              {assignmentItems.length === 0 ? (
                <div className="rounded-lg border border-dashed border-zinc-300 px-4 py-8 text-center text-sm text-zinc-500">
                  No assignments match current filters.
                </div>
              ) : (
                <div className="space-y-3">
                  {assignmentItems.map((item) => (
                    <div key={item.assignmentId} className="rounded-lg border border-zinc-200 bg-zinc-50 p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm font-semibold text-zinc-900">{item.skill.name}</p>
                        <div className="flex items-center gap-2">
                          <Badge variant="secondary">{skillAssignmentStatusLabel(item.status)}</Badge>
                          {item.triggeredByInstructionVersionId ? (
                            <Badge variant="outline" className="border-amber-300 text-amber-700">
                              Retraining
                            </Badge>
                          ) : null}
                        </div>
                      </div>
                      <p className="mt-2 text-xs text-zinc-600">
                        {item.assignee.displayName} · assigned by {item.assignedBy.displayName}
                        {item.dueAt ? ` · due ${dayjs(item.dueAt).format("MMM D, YYYY")}` : ""}
                      </p>
                      {item.note ? <p className="mt-1 text-xs text-zinc-500">{item.note}</p> : null}
                      {item.completedAt ? (
                        <p className="mt-1 text-xs text-zinc-500">
                          Completed {dayjs(item.completedAt).format("MMM D, YYYY h:mm A")}
                          {item.completedBy ? ` by ${item.completedBy.displayName}` : ""}
                        </p>
                      ) : null}

                      {canUpdateAssignment(item) ? (
                        <div className="mt-3 flex flex-wrap gap-2">
                          {nextStatusTransitions(item.status).map((nextStatus) => (
                            <Button
                              key={`${item.assignmentId}-${nextStatus}`}
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={updateAssignmentMutation.isPending}
                              onClick={() =>
                                void updateAssignmentMutation.mutateAsync({
                                  assignmentId: item.assignmentId,
                                  status: nextStatus
                                })
                              }
                            >
                              {transitionLabel(nextStatus)}
                            </Button>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Line Matrix</CardTitle>
              <CardDescription>Latest status by assignee and skill.</CardDescription>
            </CardHeader>
            <CardContent>
              {matrixQuery.isFetching ? (
                <Skeleton className="h-40 w-full" />
              ) : (
                <div className="overflow-x-auto rounded-lg border border-zinc-200">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Assignee</TableHead>
                        {(matrixQuery.data?.skills ?? []).map((skill) => (
                          <TableHead key={skill.skillId}>{skill.name}</TableHead>
                        ))}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {(matrixQuery.data?.users ?? []).map((user) => (
                        <TableRow key={user.id}>
                          <TableCell className="font-medium">{user.displayName}</TableCell>
                          {(matrixQuery.data?.skills ?? []).map((skill) => {
                            const cell = matrixCellMap.get(`${user.id}:${skill.skillId}`);
                            return (
                              <TableCell key={`${user.id}-${skill.skillId}`}>
                                {cell ? (
                                  <Badge variant="outline" className="text-[11px]">
                                    {skillAssignmentStatusLabel(cell.status)}
                                  </Badge>
                                ) : (
                                  <span className="text-xs text-zinc-400">-</span>
                                )}
                              </TableCell>
                            );
                          })}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="space-y-6">
          {canManageSkills ? (
            <>
              <Card>
                <CardHeader>
                  <CardTitle>Create Skill</CardTitle>
                  <CardDescription>Add a new capability target for this line.</CardDescription>
                </CardHeader>
                <CardContent>
                  <form className="space-y-4" onSubmit={handleCreateSkill}>
                    <div className="space-y-2">
                      <Label htmlFor="skill-name">Name</Label>
                      <Input
                        id="skill-name"
                        value={skillName}
                        onChange={(event) => {
                          const nextName = event.target.value;
                          setSkillName(nextName);
                          if (!skillKey.trim()) {
                            setSkillKey(normalizeSkillKey(nextName));
                          }
                        }}
                        placeholder="Startup Verification"
                        required
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="skill-key">Key</Label>
                      <Input
                        id="skill-key"
                        value={skillKey}
                        onChange={(event) => setSkillKey(event.target.value)}
                        placeholder="startup_verification"
                        required
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="skill-description">Description</Label>
                      <Textarea
                        id="skill-description"
                        value={skillDescription}
                        onChange={(event) => setSkillDescription(event.target.value)}
                        rows={3}
                        placeholder="Describe observable competency criteria."
                      />
                    </div>
                    <Button type="submit" className="w-full gap-2" disabled={createSkillMutation.isPending}>
                      <Plus className="h-4 w-4" />
                      {createSkillMutation.isPending ? "Creating..." : "Create Skill"}
                    </Button>
                  </form>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>Assign Skill</CardTitle>
                  <CardDescription>Issue a new assignment with optional due date.</CardDescription>
                </CardHeader>
                <CardContent>
                  <form className="space-y-4" onSubmit={handleAssignSkill}>
                    <div className="space-y-2">
                      <Label htmlFor="assign-skill">Skill</Label>
                      <Select value={selectedSkillId} onValueChange={setSelectedSkillId}>
                        <SelectTrigger id="assign-skill" className="w-full">
                          <SelectValue placeholder="Choose skill" />
                        </SelectTrigger>
                        <SelectContent>
                          {skills.map((skill) => (
                            <SelectItem key={skill.skillId} value={skill.skillId}>
                              {skill.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="assign-user">Assignee</Label>
                      <Select value={selectedAssigneeId} onValueChange={setSelectedAssigneeId}>
                        <SelectTrigger id="assign-user" className="w-full">
                          <SelectValue placeholder="Choose assignee" />
                        </SelectTrigger>
                        <SelectContent>
                          {(matrixQuery.data?.users ?? []).map((user) => (
                            <SelectItem key={user.id} value={user.id}>
                              {user.displayName}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="assign-due">Due Date (optional)</Label>
                      <Input
                        id="assign-due"
                        type="datetime-local"
                        value={assignmentDueAt}
                        onChange={(event) => setAssignmentDueAt(event.target.value)}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="assign-note">Note (optional)</Label>
                      <Textarea
                        id="assign-note"
                        value={assignmentNote}
                        onChange={(event) => setAssignmentNote(event.target.value)}
                        rows={3}
                      />
                    </div>
                    <Button type="submit" className="w-full" disabled={assignSkillMutation.isPending}>
                      {assignSkillMutation.isPending ? "Assigning..." : "Assign Skill"}
                    </Button>
                  </form>
                </CardContent>
              </Card>
            </>
          ) : (
            <Card>
              <CardHeader>
                <CardTitle>My Assignment Focus</CardTitle>
                <CardDescription>Retraining items are marked so you can prioritize revision-linked work.</CardDescription>
              </CardHeader>
              <CardContent className="text-sm text-zinc-600">
                Complete active assignments in sequence. Start with cards tagged as retraining to stay aligned with the latest instruction revisions.
              </CardContent>
            </Card>
          )}

          {skillsError ? (
            <Alert variant="destructive">
              <AlertTitle>Skills unavailable</AlertTitle>
              <AlertDescription>{skillsError}</AlertDescription>
            </Alert>
          ) : null}
        </div>
      </div>
    </div>
  );
}
