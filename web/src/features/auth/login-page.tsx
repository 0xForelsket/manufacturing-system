import { useState, type FormEvent, type ReactElement } from "react";
import { LockKeyhole, ShieldCheck, TimerReset, TriangleAlert } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/app/auth-context";
import { ApiRequestError, isApiRequestError } from "@/lib/api-error";
import { errorCodeLabel } from "@/lib/labels";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const demoUsers = [
  { label: "Operator (Line A)", email: "operator1@factory.local", secret: "1234" },
  { label: "Supervisor (Line A)", email: "supervisor1@factory.local", secret: "9999" },
  { label: "Operator (Line B)", email: "operator2@factory.local", secret: "2222" }
];

function renderErrorMessage(error: ApiRequestError | null): string {
  if (!error) {
    return "";
  }

  if (error.code === "ACCOUNT_LOCKED") {
    return "Account is temporarily locked after repeated failed attempts.";
  }

  if (error.code === "RATE_LIMITED") {
    const retry = error.retryAfterSeconds;
    return retry
      ? `Too many attempts. Try again in about ${retry} second${retry === 1 ? "" : "s"}.`
      : "Too many attempts. Please wait before trying again.";
  }

  if (error.code === "INVALID_CREDENTIALS") {
    return "Credentials are invalid. Re-check email and PIN/password.";
  }

  return error.message;
}

export function LoginPage(): ReactElement {
  const navigate = useNavigate();
  const { login } = useAuth();
  const [email, setEmail] = useState("");
  const [secret, setSecret] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<ApiRequestError | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setLoading(true);
    setError(null);

    try {
      await login(email, secret);
      navigate("/scan", { replace: true });
    } catch (nextError) {
      if (isApiRequestError(nextError)) {
        setError(nextError);
      } else {
        setError(
          new ApiRequestError({
            status: 500,
            code: "UNKNOWN",
            message: "Unexpected login failure"
          })
        );
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center px-4 py-10">
      <Card className="w-full max-w-sm">
        <CardHeader className="space-y-2">
          <div className="flex items-center gap-2 text-zinc-500">
            <LockKeyhole className="h-4 w-4" />
            <span className="text-xs font-medium uppercase tracking-wide">Connected Worker</span>
          </div>
          <CardTitle className="text-2xl">Sign in</CardTitle>
          <CardDescription>Enter your credentials to continue.</CardDescription>
        </CardHeader>
        <CardContent>
          <form className="space-y-5" onSubmit={handleSubmit}>
            <div className="space-y-2">
              <Label htmlFor="email">Email</Label>
              <Input
                id="email"
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="you@factory.local"
                autoComplete="username"
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="secret">PIN / Password</Label>
              <Input
                id="secret"
                type="password"
                value={secret}
                onChange={(event) => setSecret(event.target.value)}
                placeholder="Enter PIN or password"
                autoComplete="current-password"
                required
              />
            </div>

            {error ? (
              <Alert variant={error.code === "INVALID_CREDENTIALS" ? "default" : "destructive"}>
                {error.code === "RATE_LIMITED" ? <TimerReset /> : <TriangleAlert />}
                <AlertTitle>{errorCodeLabel(error.code)}</AlertTitle>
                <AlertDescription>{renderErrorMessage(error)}</AlertDescription>
              </Alert>
            ) : null}

            <Button className="h-10 w-full gap-2 text-sm" type="submit" disabled={loading}>
              <ShieldCheck className="h-4 w-4" />
              {loading ? "Signing in..." : "Sign in"}
            </Button>
          </form>

          {import.meta.env.DEV && (
            <div className="mt-6 border-t border-zinc-200 pt-4">
              <p className="mb-2 text-xs font-medium text-zinc-500">Demo Users</p>
              <div className="grid gap-2">
                {demoUsers.map((demo) => (
                  <button
                    key={demo.email}
                    type="button"
                    onClick={() => {
                      setEmail(demo.email);
                      setSecret(demo.secret);
                    }}
                    className="rounded-md border border-zinc-200 px-3 py-2 text-left text-xs transition hover:bg-zinc-50"
                  >
                    <p className="font-medium text-zinc-900">{demo.label}</p>
                    <p className="text-zinc-500">{demo.email}</p>
                  </button>
                ))}
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
