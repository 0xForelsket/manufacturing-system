import { useMemo, useState, type FormEvent, type ReactElement } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import dayjs from "dayjs";
import { Link, useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { CheckCircle2, KeyRound, ShieldAlert } from "lucide-react";
import { useAuth } from "@/app/auth-context";
import { isApiRequestError } from "@/lib/api-error";
import type { SignatureCreateResponse, WorkInstructionResponse } from "@/lib/api-types";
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
  const { apiFetch, deviceId } = useAuth();
  const navigate = useNavigate();

  const [dialogOpen, setDialogOpen] = useState(false);
  const [credential, setCredential] = useState("");
  const [method, setMethod] = useState<SignatureMethod>("pin");
  const [signatureResult, setSignatureResult] = useState<SignatureCreateResponse | null>(null);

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

  const contentPreview = useMemo(() => {
    if (!instructionQuery.data) {
      return "";
    }

    return formatInstructionContent(instructionQuery.data.publishedVersion.content);
  }, [instructionQuery.data]);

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

      {signatureResult ? (
        <Alert className="border-emerald-300 bg-emerald-50 text-emerald-900">
          <CheckCircle2 />
          <AlertTitle>Signature recorded</AlertTitle>
          <AlertDescription>
            Signed at {dayjs(signatureResult.signedAt).format("MMM D, YYYY h:mm A")}
          </AlertDescription>
        </Alert>
      ) : null}
    </div>
  );
}
