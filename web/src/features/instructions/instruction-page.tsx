import { useMemo, useState, type FormEvent, type ReactElement } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";
import { Link, useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { CheckCircle2, KeyRound, ShieldAlert } from "lucide-react";
import { useAuth } from "@/app/auth-context";
import { isApiRequestError } from "@/lib/api-error";
import type {
  SignatureCreateResponse,
  WorkInstructionDiffResponse,
  WorkInstructionPublishResponse,
  WorkInstructionResponse,
  WorkInstructionVersionListResponse
} from "@/lib/api-types";
import { hasSessionPermission } from "@/lib/permissions";
import { Skeleton } from "@/components/ui/skeleton";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from "@/components/ui/select";

function formatInstructionContent(content: unknown): string {
  if (typeof content === "string") {
    return content;
  }
  return JSON.stringify(content, null, 2);
}

type SignatureMethod = "pin" | "password";

function getInstructionCacheKey(instructionId: string): string {
  return `cwp.instructionCache.v1.${instructionId}`;
}

function readCachedInstruction(instructionId: string): WorkInstructionResponse | null {
  try {
    const raw = window.localStorage.getItem(getInstructionCacheKey(instructionId));
    if (!raw) {
      return null;
    }
    return JSON.parse(raw) as WorkInstructionResponse;
  } catch {
    return null;
  }
}

function writeCachedInstruction(instructionId: string, instruction: WorkInstructionResponse): void {
  try {
    window.localStorage.setItem(getInstructionCacheKey(instructionId), JSON.stringify(instruction));
  } catch {
    // Ignore cache write failures.
  }
}

export function InstructionPage(): ReactElement {
  const { instructionId } = useParams<{ instructionId: string }>();
  const { apiFetch, deviceId, session } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const canManageInstructions = useMemo(() => hasSessionPermission(session, "work_instruction:manage"), [session]);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [credential, setCredential] = useState("");
  const [method, setMethod] = useState<SignatureMethod>("pin");
  const [signatureResult, setSignatureResult] = useState<SignatureCreateResponse | null>(null);
  const [publishContent, setPublishContent] = useState("");
  const [publishDueInDays, setPublishDueInDays] = useState("14");
  const [publishChangeSummary, setPublishChangeSummary] = useState("");
  const [assignRetraining, setAssignRetraining] = useState(true);
  const [publishResult, setPublishResult] = useState<WorkInstructionPublishResponse | null>(null);
  const [selectedDiffVersion, setSelectedDiffVersion] = useState("");

  const instructionQuery = useQuery({
    queryKey: ["instruction", instructionId],
    enabled: Boolean(instructionId),
    queryFn: async () => {
      const data = await apiFetch<WorkInstructionResponse>(`/work-instructions/${instructionId ?? ""}`);
      if (instructionId) {
        writeCachedInstruction(instructionId, data);
      }
      return data;
    },
    initialData: instructionId ? readCachedInstruction(instructionId) ?? undefined : undefined
  });

  const signMutation = useMutation({
    mutationFn: (payload: {
      method: SignatureMethod;
      credential: string;
      meaning: string;
      deviceId: string;
    }) =>
      apiFetch<SignatureCreateResponse>(`/work-instructions/${instructionId ?? ""}/signatures`, {
        method: "POST",
        body: payload
      }),
    onSuccess: (result) => {
      setSignatureResult(result);
      setCredential("");
      setDialogOpen(false);
      toast.success("Signature captured", {
        description: `Signed at ${dayjs(result.signedAt).format("MMM D, YYYY h:mm A")}`
      });
    },
    onError: (error) => {
      if (isApiRequestError(error)) {
        toast.error("Signature failed", {
          description: error.message
        });
        return;
      }

      toast.error("Signature failed", {
        description: "Unexpected error while creating signature."
      });
    }
  });

  const publishMutation = useMutation({
    mutationFn: (payload: { content: unknown; dueInDays: number; assignRetraining: boolean; changeSummary?: string }) =>
      apiFetch<WorkInstructionPublishResponse>(`/work-instructions/${instructionId ?? ""}/publish`, {
        method: "POST",
        body: payload
      }),
    onSuccess: (result) => {
      setPublishResult(result);
      setPublishChangeSummary("");
      toast.success("Instruction published", {
        description: `Published version ${result.version}.`
      });
      void instructionQuery.refetch();
      void queryClient.invalidateQueries({
        queryKey: ["instruction-versions", instructionId]
      });
      void queryClient.invalidateQueries({
        queryKey: ["instruction-version-diff", instructionId]
      });
    },
    onError: (error) => {
      if (isApiRequestError(error)) {
        toast.error("Publish failed", { description: error.message });
        return;
      }

      toast.error("Publish failed", { description: "Unexpected error while publishing instruction." });
    }
  });

  const contentPreview = useMemo(() => {
    if (!instructionQuery.data) {
      return "";
    }

    return formatInstructionContent(instructionQuery.data.publishedVersion.content);
  }, [instructionQuery.data]);

  const versionsQuery = useQuery({
    queryKey: ["instruction-versions", instructionId],
    enabled: Boolean(instructionId),
    queryFn: () =>
      apiFetch<WorkInstructionVersionListResponse>(`/work-instructions/${instructionId ?? ""}/versions?limit=25`)
  });

  const activeDiffVersion = selectedDiffVersion || String(versionsQuery.data?.items[0]?.version ?? "");
  const diffQuery = useQuery({
    queryKey: ["instruction-version-diff", instructionId, activeDiffVersion],
    enabled: Boolean(instructionId) && activeDiffVersion.length > 0,
    queryFn: () =>
      apiFetch<WorkInstructionDiffResponse>(
        `/work-instructions/${instructionId ?? ""}/versions/${activeDiffVersion}/diff?baseVersion=previous`
      )
  });

  async function handleSignSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!instructionQuery.data) {
      return;
    }

    await signMutation.mutateAsync({
      method,
      credential,
      meaning: instructionQuery.data.signatureRequirement.meaning,
      deviceId
    });
  }

  async function handlePublishSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const publishSource =
      publishContent.trim().length > 0
        ? publishContent
        : JSON.stringify(instructionQuery.data?.publishedVersion.content ?? {}, null, 2);
    let content: unknown;
    try {
      content = JSON.parse(publishSource);
    } catch {
      toast.error("Publish failed", {
        description: "Content must be valid JSON."
      });
      return;
    }

    const parsedDueInDays = Number.parseInt(publishDueInDays, 10);
    const dueInDays = Number.isFinite(parsedDueInDays) ? Math.min(365, Math.max(1, parsedDueInDays)) : 14;

    await publishMutation.mutateAsync({
      content,
      dueInDays,
      assignRetraining,
      changeSummary: publishChangeSummary.trim() || undefined
    });
  }

  if (!instructionId) {
    return (
      <Card>
        <CardContent className="py-10">
          <p className="text-sm text-zinc-700">Instruction ID is missing.</p>
        </CardContent>
      </Card>
    );
  }

  if (instructionQuery.isLoading) {
    return (
      <Card>
        <CardContent className="space-y-3 py-10">
          <Skeleton className="h-6 w-64" />
          <Skeleton className="h-4 w-48" />
          <Skeleton className="h-40 w-full" />
        </CardContent>
      </Card>
    );
  }

  if (instructionQuery.error) {
    const message = isApiRequestError(instructionQuery.error)
      ? `${instructionQuery.error.code}: ${instructionQuery.error.message}`
      : "Unexpected error while loading instruction";

    return (
      <Alert variant="destructive">
        <ShieldAlert />
        <AlertTitle>Instruction unavailable</AlertTitle>
        <AlertDescription>{message}</AlertDescription>
      </Alert>
    );
  }

  if (!instructionQuery.data) {
    return (
      <Card>
        <CardContent className="py-10 text-sm text-zinc-700">Instruction payload was empty.</CardContent>
      </Card>
    );
  }

  const instruction = instructionQuery.data;
  const normalizedPublishContent = publishContent.trim().length > 0
    ? publishContent
    : JSON.stringify(instruction.publishedVersion.content, null, 2);

  return (
    <div className="space-y-6">
      <h1 className="text-xl font-semibold text-zinc-950">{instruction.title}</h1>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="secondary" className="rounded-full">Published v{instruction.publishedVersion.version}</Badge>
            <Badge variant="outline" className="rounded-full">Meaning: {instruction.signatureRequirement.meaning}</Badge>
            <Badge variant="outline" className="rounded-full">
              Published: {dayjs(instruction.publishedVersion.publishedAt).format("YYYY-MM-DD HH:mm")}
            </Badge>
          </div>
          <CardDescription className="pt-2">Machine: {instruction.machineId}</CardDescription>
          {instruction.publishedVersion.changeSummary ? (
            <p className="text-xs text-zinc-600">Latest change summary: {instruction.publishedVersion.changeSummary}</p>
          ) : null}
        </CardHeader>
        <CardContent>
          <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-4 font-mono text-xs leading-relaxed whitespace-pre-wrap text-zinc-900 md:p-5">
            {contentPreview}
          </div>
        </CardContent>
        <CardFooter className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => navigate(-1)}>
            Back
          </Button>
          <Button asChild variant="outline">
            <Link to={`/audit?entityType=work_instruction&entityId=${instruction.instructionId}`}>Open Audit</Link>
          </Button>

          <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
            <DialogTrigger asChild>
              <Button className="gap-2">
                <KeyRound className="h-4 w-4" />
                Acknowledge and Sign
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Capture Electronic Signature</DialogTitle>
                <DialogDescription>
                  Re-authenticate to sign as “{instruction.signatureRequirement.meaning}”.
                </DialogDescription>
              </DialogHeader>

              <form className="space-y-4" onSubmit={handleSignSubmit}>
                <div className="space-y-2">
                  <Label htmlFor="signature-method">Method</Label>
                  <Select value={method} onValueChange={(value) => setMethod(value as SignatureMethod)}>
                    <SelectTrigger id="signature-method" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="pin">PIN</SelectItem>
                      <SelectItem value="password">Password</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="signature-credential">Credential</Label>
                  <Input
                    id="signature-credential"
                    type="password"
                    autoComplete="off"
                    value={credential}
                    onChange={(event) => setCredential(event.target.value)}
                    required
                  />
                </div>

                <div className="rounded-xl border border-zinc-900/12 bg-zinc-50 p-3 text-xs text-zinc-600">
                  Device ID: <span className="font-mono text-zinc-900">{deviceId}</span>
                </div>

                <DialogFooter>
                  <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>
                    Cancel
                  </Button>
                  <Button type="submit" disabled={signMutation.isPending || credential.length === 0}>
                    {signMutation.isPending ? "Signing..." : "Sign"}
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
        </CardFooter>
      </Card>

      <Card>
        <CardHeader>
          <h2 className="text-lg font-semibold text-zinc-900">Version Timeline And Diff</h2>
          <CardDescription>Compare a selected version against the previous published revision.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {versionsQuery.isLoading ? <Skeleton className="h-24 w-full" /> : null}

          <div className="space-y-2">
            {(versionsQuery.data?.items ?? []).map((version) => (
              <button
                key={version.version}
                type="button"
                className={`w-full rounded-md border p-3 text-left ${
                  String(version.version) === activeDiffVersion
                    ? "border-zinc-900 bg-zinc-100"
                    : "border-zinc-200 bg-white"
                }`}
                onClick={() => setSelectedDiffVersion(String(version.version))}
              >
                <p className="text-sm font-medium text-zinc-900">
                  v{version.version} · {version.status}
                </p>
                <p className="mt-1 text-xs text-zinc-600">
                  Created {dayjs(version.createdAt).format("MMM D, YYYY h:mm A")}
                  {version.publishedAt ? ` · Published ${dayjs(version.publishedAt).format("MMM D, YYYY h:mm A")}` : ""}
                </p>
                {version.changeSummary ? (
                  <p className="mt-1 text-xs text-zinc-700">Change summary: {version.changeSummary}</p>
                ) : null}
              </button>
            ))}
          </div>

          {diffQuery.data ? (
            <div className="rounded-md border border-zinc-200 bg-zinc-50 p-3">
              <p className="text-sm font-medium text-zinc-900">
                Diff v{diffQuery.data.baseVersion.version} → v{diffQuery.data.targetVersion.version}
              </p>
              <p className="mt-1 text-xs text-zinc-600">{diffQuery.data.summary.changedPaths} changed paths</p>
              <div className="mt-2 space-y-1">
                {diffQuery.data.changes.slice(0, 20).map((change) => (
                  <p key={`${change.path}-${change.type}`} className="font-mono text-xs text-zinc-700">
                    {change.type.toUpperCase()} · {change.path}
                  </p>
                ))}
                {diffQuery.data.changes.length > 20 ? (
                  <p className="text-xs text-zinc-500">Showing first 20 changes.</p>
                ) : null}
              </div>
            </div>
          ) : null}
        </CardContent>
      </Card>

      {canManageInstructions ? (
        <Card>
          <CardHeader>
            <h2 className="text-lg font-semibold text-zinc-900">Publish Revision</h2>
            <CardDescription>Create a new published version and optionally assign retraining.</CardDescription>
          </CardHeader>
          <CardContent>
            <form className="space-y-4" onSubmit={handlePublishSubmit}>
              <div className="space-y-2">
                <Label htmlFor="publish-content">Content (JSON)</Label>
                <Textarea
                  id="publish-content"
                  rows={12}
                  value={normalizedPublishContent}
                  onChange={(event) => setPublishContent(event.target.value)}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="publish-change-summary">What changed</Label>
                <Textarea
                  id="publish-change-summary"
                  rows={3}
                  value={publishChangeSummary}
                  onChange={(event) => setPublishChangeSummary(event.target.value)}
                  placeholder="Summarize what changed in this revision."
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="publish-due-days">Retraining due in days</Label>
                  <Input
                    id="publish-due-days"
                    type="number"
                    min={1}
                    max={365}
                    value={publishDueInDays}
                    onChange={(event) => setPublishDueInDays(event.target.value)}
                  />
                </div>
                <label className="flex items-center gap-2 text-sm text-zinc-700">
                  <input
                    type="checkbox"
                    checked={assignRetraining}
                    onChange={(event) => setAssignRetraining(event.target.checked)}
                  />
                  Assign retraining on publish
                </label>
              </div>

              <Button type="submit" disabled={publishMutation.isPending}>
                {publishMutation.isPending ? "Publishing..." : "Publish Revision"}
              </Button>
            </form>
          </CardContent>
        </Card>
      ) : null}

      {signatureResult ? (
        <Alert className="border-emerald-300 bg-emerald-50 text-emerald-900">
          <CheckCircle2 />
          <AlertTitle>Signature recorded</AlertTitle>
          <AlertDescription>
            Signed at {dayjs(signatureResult.signedAt).format("MMM D, YYYY h:mm A")}
          </AlertDescription>
        </Alert>
      ) : null}

      {publishResult ? (
        <Alert className="border-blue-300 bg-blue-50 text-blue-900">
          <CheckCircle2 />
          <AlertTitle>Revision published</AlertTitle>
          <AlertDescription>
            Version {publishResult.version} published at {dayjs(publishResult.publishedAt).format("MMM D, YYYY h:mm A")}.
            {" "}Changed paths: {publishResult.diffSummary.changedPaths}.
            {publishResult.changeSummary ? ` Summary: ${publishResult.changeSummary}` : ""}
          </AlertDescription>
        </Alert>
      ) : null}
    </div>
  );
}
