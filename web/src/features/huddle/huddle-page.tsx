import { useMemo, useState, type FormEvent, type ReactElement } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";
import { AlertTriangle, Clock3, Flame, ListChecks, Plus } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/app/auth-context";
import { isApiRequestError } from "@/lib/api-error";
import { huddleCardStatusLabel, issueStatusLabel, priorityLabel } from "@/lib/labels";
import type {
  HuddleBoardResponse,
  HuddleCardCreateResponse,
  HuddleCardItem,
  HuddleCardStatus,
  HuddleCardUpdateResponse
} from "@/lib/api-types";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from "@/components/ui/dialog";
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

function toLocalDateTimeInput(value: string | null): string {
  if (!value) {
    return "";
  }
  return dayjs(value).format("YYYY-MM-DDTHH:mm");
}

export function HuddlePage(): ReactElement {
  const { apiFetch, session } = useAuth();
  const queryClient = useQueryClient();

  const lineOptions = useMemo(() => getLineScopes(session?.user.scopes), [session?.user.scopes]);
  const [selectedLineState, setSelectedLineState] = useState("");
  const selectedLine = selectedLineState || lineOptions[0] || "";
  const [includeDone, setIncludeDone] = useState(false);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [ownerUserId, setOwnerUserId] = useState("__none");
  const [dueAt, setDueAt] = useState("");
  const [status, setStatus] = useState<HuddleCardStatus>("open");

  const [editingCard, setEditingCard] = useState<HuddleCardItem | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editOwnerUserId, setEditOwnerUserId] = useState("__none");
  const [editDueAt, setEditDueAt] = useState("");
  const [editStatus, setEditStatus] = useState<HuddleCardStatus>("open");

  const boardQuery = useQuery({
    queryKey: ["huddle-board", selectedLine, includeDone],
    enabled: selectedLine.length > 0,
    queryFn: () => {
      const params = new URLSearchParams({
        line: selectedLine,
        includeDone: includeDone ? "true" : "false"
      });
      return apiFetch<HuddleBoardResponse>(`/huddle/board?${params.toString()}`);
    }
  });

  const createCardMutation = useMutation({
    mutationFn: (payload: {
      line: string;
      title: string;
      description?: string;
      ownerUserId?: string;
      dueAt?: string;
      status?: HuddleCardStatus;
    }) =>
      apiFetch<HuddleCardCreateResponse>("/huddle/cards", {
        method: "POST",
        body: payload
      }),
    onSuccess: (created) => {
      toast.success("Blocker added", {
        description: `${created.title} is now on the ${created.line} board.`
      });
      setTitle("");
      setDescription("");
      setOwnerUserId("__none");
      setDueAt("");
      setStatus("open");
      void queryClient.invalidateQueries({ queryKey: ["huddle-board", selectedLine] });
    },
    onError: (error) => {
      if (isApiRequestError(error)) {
        toast.error("Could not add blocker", { description: error.message });
        return;
      }
      toast.error("Could not add blocker", { description: "Unexpected error while creating blocker." });
    }
  });

  const updateCardMutation = useMutation({
    mutationFn: (payload: {
      cardId: string;
      title?: string;
      description?: string | null;
      ownerUserId?: string | null;
      dueAt?: string | null;
      status?: HuddleCardStatus;
    }) =>
      apiFetch<HuddleCardUpdateResponse>(`/huddle/cards/${payload.cardId}`, {
        method: "PATCH",
        body: payload
      }),
    onSuccess: (updated) => {
      toast.success("Blocker updated", {
        description: `${updated.title} is now ${huddleCardStatusLabel(updated.status)}.`
      });
      setEditingCard(null);
      void queryClient.invalidateQueries({ queryKey: ["huddle-board", selectedLine] });
    },
    onError: (error) => {
      if (isApiRequestError(error)) {
        toast.error("Could not update blocker", { description: error.message });
        return;
      }
      toast.error("Could not update blocker", { description: "Unexpected error while updating blocker." });
    }
  });

  const boardError = boardQuery.error && isApiRequestError(boardQuery.error)
    ? boardQuery.error.message
    : null;

  function handleCreateCard(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (!selectedLine || !title.trim()) {
      return;
    }

    void createCardMutation.mutateAsync({
      line: selectedLine,
      title: title.trim(),
      description: description.trim() || undefined,
      ownerUserId: ownerUserId === "__none" ? undefined : ownerUserId,
      dueAt: dueAt ? new Date(dueAt).toISOString() : undefined,
      status
    });
  }

  function openEditDialog(card: HuddleCardItem): void {
    setEditingCard(card);
    setEditTitle(card.title);
    setEditDescription(card.description ?? "");
    setEditOwnerUserId(card.owner?.id ?? "__none");
    setEditDueAt(toLocalDateTimeInput(card.dueAt));
    setEditStatus(card.status);
  }

  function handleUpdateCard(): void {
    if (!editingCard) {
      return;
    }

    void updateCardMutation.mutateAsync({
      cardId: editingCard.cardId,
      title: editTitle.trim(),
      description: editDescription.trim() || null,
      ownerUserId: editOwnerUserId === "__none" ? null : editOwnerUserId,
      dueAt: editDueAt ? new Date(editDueAt).toISOString() : null,
      status: editStatus
    });
  }

  if (lineOptions.length === 0) {
    return (
      <Alert variant="destructive">
        <AlertTriangle />
        <AlertTitle>No line scope available</AlertTitle>
        <AlertDescription>Huddle Board requires at least one assigned line scope.</AlertDescription>
      </Alert>
    );
  }

  const board = boardQuery.data;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-zinc-950">Huddle Board</h1>
          <p className="text-sm text-zinc-600">Shift-level blockers with live issue and call-for-help context.</p>
        </div>
        <div className="flex items-end gap-3">
          <div className="w-[200px]">
            <Label htmlFor="huddle-line-filter" className="mb-2 block text-xs text-zinc-500">
              Line
            </Label>
            <Select value={selectedLine} onValueChange={setSelectedLineState}>
              <SelectTrigger id="huddle-line-filter" className="w-full">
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
          <div className="w-[180px]">
            <Label htmlFor="huddle-view-filter" className="mb-2 block text-xs text-zinc-500">
              View
            </Label>
            <Select value={includeDone ? "all" : "active"} onValueChange={(value) => setIncludeDone(value === "all")}>
              <SelectTrigger id="huddle-view-filter" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="active">Active Blockers</SelectItem>
                <SelectItem value="all">Include Done</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-6">
        <Card>
          <CardContent className="py-4">
            <p className="text-xs uppercase tracking-wide text-zinc-500">Open Blockers</p>
            <p className="mt-1 text-2xl font-semibold text-zinc-900">{board?.summary.openBlockers ?? 0}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="py-4">
            <p className="text-xs uppercase tracking-wide text-zinc-500">In Progress</p>
            <p className="mt-1 text-2xl font-semibold text-zinc-900">{board?.summary.inProgressBlockers ?? 0}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="py-4">
            <p className="text-xs uppercase tracking-wide text-zinc-500">Blocked</p>
            <p className="mt-1 text-2xl font-semibold text-zinc-900">{board?.summary.blockedBlockers ?? 0}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="py-4">
            <p className="text-xs uppercase tracking-wide text-zinc-500">Overdue</p>
            <p className="mt-1 text-2xl font-semibold text-amber-700">{board?.summary.overdueBlockers ?? 0}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="py-4">
            <p className="text-xs uppercase tracking-wide text-zinc-500">Open Issues</p>
            <p className="mt-1 text-2xl font-semibold text-zinc-900">{board?.summary.openIssues ?? 0}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="py-4">
            <p className="text-xs uppercase tracking-wide text-zinc-500">Calls For Help</p>
            <p className="mt-1 text-2xl font-semibold text-zinc-900">{board?.summary.callsForHelp ?? 0}</p>
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 xl:grid-cols-[1.05fr_0.95fr]">
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Create Blocker</CardTitle>
              <CardDescription>Add a huddle card with owner, due time, and current status.</CardDescription>
            </CardHeader>
            <CardContent>
              <form className="space-y-4" onSubmit={handleCreateCard}>
                <div className="space-y-2">
                  <Label htmlFor="huddle-title">Title</Label>
                  <Input
                    id="huddle-title"
                    value={title}
                    onChange={(event) => setTitle(event.target.value)}
                    placeholder="Label misalignment on startup"
                    required
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="huddle-description">Description</Label>
                  <Textarea
                    id="huddle-description"
                    value={description}
                    onChange={(event) => setDescription(event.target.value)}
                    rows={3}
                    placeholder="Context, impact, and immediate workaround."
                  />
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="huddle-owner">Owner</Label>
                    <Select value={ownerUserId} onValueChange={setOwnerUserId}>
                      <SelectTrigger id="huddle-owner" className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__none">Unassigned</SelectItem>
                        {(board?.users ?? []).map((user) => (
                          <SelectItem key={user.id} value={user.id}>
                            {user.displayName}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="huddle-status">Status</Label>
                    <Select value={status} onValueChange={(value) => setStatus(value as HuddleCardStatus)}>
                      <SelectTrigger id="huddle-status" className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="open">Open</SelectItem>
                        <SelectItem value="in_progress">In Progress</SelectItem>
                        <SelectItem value="blocked">Blocked</SelectItem>
                        <SelectItem value="done">Done</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="huddle-due">Due (optional)</Label>
                  <Input
                    id="huddle-due"
                    type="datetime-local"
                    value={dueAt}
                    onChange={(event) => setDueAt(event.target.value)}
                  />
                </div>
                <Button type="submit" className="w-full gap-2" disabled={createCardMutation.isPending}>
                  <Plus className="h-4 w-4" />
                  {createCardMutation.isPending ? "Adding..." : "Add Blocker"}
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <ListChecks className="h-5 w-5" />
                Blockers
              </CardTitle>
              <CardDescription>Current shift blockers for {selectedLine}.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {boardQuery.isFetching ? (
                <>
                  <Skeleton className="h-24 w-full" />
                  <Skeleton className="h-24 w-full" />
                </>
              ) : null}

              {board?.blockers.length ? (
                board.blockers.map((card) => (
                  <div key={card.cardId} className="rounded-lg border border-zinc-200 bg-zinc-50 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-zinc-900">{card.title}</p>
                      <Badge variant={card.status === "blocked" ? "destructive" : "secondary"}>
                        {huddleCardStatusLabel(card.status)}
                      </Badge>
                    </div>
                    {card.description ? <p className="mt-2 text-xs text-zinc-700">{card.description}</p> : null}
                    <p className="mt-2 text-[11px] text-zinc-500">
                      Owner: {card.owner?.displayName ?? "Unassigned"} · Created by {card.createdBy.displayName}
                    </p>
                    <p className="mt-1 text-[11px] text-zinc-500">
                      Due: {card.dueAt ? dayjs(card.dueAt).format("MMM D, YYYY h:mm A") : "No due date"}
                    </p>
                    <Button type="button" variant="outline" size="sm" className="mt-3" onClick={() => openEditDialog(card)}>
                      Edit
                    </Button>
                  </div>
                ))
              ) : (
                <div className="rounded-lg border border-dashed border-zinc-300 px-4 py-8 text-center text-sm text-zinc-500">
                  No blockers in this view.
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Flame className="h-5 w-5" />
                Open Issues
              </CardTitle>
              <CardDescription>Live issue pressure on the line.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {board?.openIssues.length ? (
                board.openIssues.map((issue) => (
                  <div key={issue.issueId} className="rounded-lg border border-zinc-200 bg-zinc-50 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-zinc-900">{issue.title}</p>
                      <div className="flex items-center gap-2">
                        <Badge variant="outline">{issueStatusLabel(issue.status)}</Badge>
                        <Badge>{priorityLabel(issue.priority)}</Badge>
                      </div>
                    </div>
                    <p className="mt-1 text-xs text-zinc-600">
                      {issue.machineName} ({issue.machineId}) · Reporter {issue.reporter.displayName}
                      {issue.assignee ? ` · Assignee ${issue.assignee.displayName}` : ""}
                    </p>
                  </div>
                ))
              ) : (
                <div className="rounded-lg border border-dashed border-zinc-300 px-4 py-8 text-center text-sm text-zinc-500">
                  No open issues for this line.
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Clock3 className="h-5 w-5" />
                Calls For Help
              </CardTitle>
              <CardDescription>Recent line escalations from the feed.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {board?.callsForHelp.length ? (
                board.callsForHelp.map((post) => (
                  <div key={post.postId} className="rounded-lg border border-zinc-200 bg-zinc-50 p-4">
                    <p className="text-sm font-semibold text-zinc-900">{post.title}</p>
                    <p className="mt-1 text-xs text-zinc-700">{post.message}</p>
                    <p className="mt-2 text-[11px] text-zinc-500">
                      {dayjs(post.createdAt).format("MMM D, YYYY h:mm A")} · {post.author.displayName}
                      {post.machineId ? ` · ${post.machineId}` : ""}
                    </p>
                  </div>
                ))
              ) : (
                <div className="rounded-lg border border-dashed border-zinc-300 px-4 py-8 text-center text-sm text-zinc-500">
                  No active calls for help.
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      {boardError ? (
        <Alert variant="destructive">
          <AlertTitle>Board unavailable</AlertTitle>
          <AlertDescription>{boardError}</AlertDescription>
        </Alert>
      ) : null}

      <Dialog open={editingCard !== null} onOpenChange={(open) => { if (!open) setEditingCard(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit Blocker</DialogTitle>
            <DialogDescription>Update ownership, due time, and current status.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="edit-huddle-title">Title</Label>
              <Input
                id="edit-huddle-title"
                value={editTitle}
                onChange={(event) => setEditTitle(event.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-huddle-description">Description</Label>
              <Textarea
                id="edit-huddle-description"
                value={editDescription}
                onChange={(event) => setEditDescription(event.target.value)}
                rows={3}
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="edit-huddle-owner">Owner</Label>
                <Select value={editOwnerUserId} onValueChange={setEditOwnerUserId}>
                  <SelectTrigger id="edit-huddle-owner" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none">Unassigned</SelectItem>
                    {(board?.users ?? []).map((user) => (
                      <SelectItem key={user.id} value={user.id}>
                        {user.displayName}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="edit-huddle-status">Status</Label>
                <Select value={editStatus} onValueChange={(value) => setEditStatus(value as HuddleCardStatus)}>
                  <SelectTrigger id="edit-huddle-status" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="open">Open</SelectItem>
                    <SelectItem value="in_progress">In Progress</SelectItem>
                    <SelectItem value="blocked">Blocked</SelectItem>
                    <SelectItem value="done">Done</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-huddle-due">Due</Label>
              <Input
                id="edit-huddle-due"
                type="datetime-local"
                value={editDueAt}
                onChange={(event) => setEditDueAt(event.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditingCard(null)}>Cancel</Button>
            <Button onClick={handleUpdateCard} disabled={updateCardMutation.isPending}>
              {updateCardMutation.isPending ? "Saving..." : "Save Changes"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
