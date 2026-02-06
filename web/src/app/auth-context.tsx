import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type PropsWithChildren,
  type ReactElement
} from "react";
import { z } from "zod";
import { ApiRequestError, toApiRequestError } from "@/lib/api-error";
import { getOrCreateDeviceId } from "@/lib/device";
import type { AuthSession, Permission } from "@/lib/api-types";

const apiBase = import.meta.env.VITE_API_BASE_URL ?? "/api/v1";
const SESSION_STORAGE_KEY = "cwp.session.v1";

const scopeSchema = z.object({
  scopeType: z.string(),
  scopeValue: z.string()
});

const userSchema = z.object({
  id: z.string(),
  email: z.string().email(),
  displayName: z.string(),
  role: z.string(),
  permissions: z.array(z.string()).default([]).transform((items) => items as Permission[]),
  scopes: z.array(scopeSchema)
});

const sessionSchema: z.ZodType<AuthSession> = z.object({
  tokenType: z.literal("Bearer"),
  accessToken: z.string().min(1),
  accessTokenExpiresAt: z.string(),
  refreshToken: z.string().min(1),
  refreshTokenExpiresAt: z.string(),
  sessionId: z.string().min(1),
  user: userSchema
});

export interface ApiFetchConfig {
  requireAuth?: boolean;
  retryUnauthorized?: boolean;
}

interface ApiRequestInit extends Omit<RequestInit, "body"> {
  body?: unknown;
}

interface AuthContextValue {
  session: AuthSession | null;
  deviceId: string;
  isAuthenticated: boolean;
  login: (email: string, secret: string) => Promise<AuthSession>;
  logout: () => Promise<void>;
  clearSession: () => void;
  apiFetch: <T>(path: string, init?: ApiRequestInit, config?: ApiFetchConfig) => Promise<T>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function loadSessionFromStorage(): AuthSession | null {
  const raw = window.sessionStorage.getItem(SESSION_STORAGE_KEY);
  if (!raw) {
    return null;
  }

  try {
    return sessionSchema.parse(JSON.parse(raw));
  } catch {
    window.sessionStorage.removeItem(SESSION_STORAGE_KEY);
    return null;
  }
}

function persistSession(nextSession: AuthSession | null): void {
  if (!nextSession) {
    window.sessionStorage.removeItem(SESSION_STORAGE_KEY);
    return;
  }

  window.sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(nextSession));
}

function normalizePath(path: string): string {
  return path.startsWith("/") ? path : `/${path}`;
}

function normalizeBody(body: unknown): BodyInit | undefined {
  if (body === undefined || body === null) {
    return undefined;
  }
  if (body instanceof FormData) {
    return body;
  }
  if (typeof body === "string" || body instanceof Blob) {
    return body;
  }
  return JSON.stringify(body);
}

export function AuthProvider({ children }: PropsWithChildren): ReactElement {
  const [session, setSessionState] = useState<AuthSession | null>(() => loadSessionFromStorage());
  const deviceIdRef = useRef<string>(getOrCreateDeviceId());
  const refreshInFlightRef = useRef<Promise<AuthSession | null> | null>(null);

  const setSession = useCallback((nextSession: AuthSession | null) => {
    setSessionState(nextSession);
    persistSession(nextSession);
  }, []);

  const clearSession = useCallback(() => {
    setSession(null);
  }, [setSession]);

  const refreshSession = useCallback(async (): Promise<AuthSession | null> => {
    if (!session?.refreshToken) {
      return null;
    }

    if (refreshInFlightRef.current) {
      return refreshInFlightRef.current;
    }

    const refreshPromise = (async () => {
      const response = await fetch(`${apiBase}/auth/refresh`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ refreshToken: session.refreshToken })
      });

      if (!response.ok) {
        clearSession();
        throw await toApiRequestError(response);
      }

      const nextSession = sessionSchema.parse((await response.json()) as unknown);
      setSession(nextSession);
      return nextSession;
    })();

    refreshInFlightRef.current = refreshPromise;

    try {
      return await refreshPromise;
    } finally {
      refreshInFlightRef.current = null;
    }
  }, [clearSession, session?.refreshToken, setSession]);

  const apiFetch = useCallback(
    async <T,>(path: string, init?: ApiRequestInit, config?: ApiFetchConfig): Promise<T> => {
      const requireAuth = config?.requireAuth ?? true;
      const retryUnauthorized = config?.retryUnauthorized ?? true;
      const url = `${apiBase}${normalizePath(path)}`;

      const execute = async (accessToken?: string): Promise<Response> => {
        const headers = new Headers(init?.headers);
        const normalizedBody = normalizeBody(init?.body);

        if (normalizedBody && !headers.has("Content-Type") && !(normalizedBody instanceof FormData)) {
          headers.set("Content-Type", "application/json");
        }

        if (requireAuth) {
          if (!accessToken) {
            throw new ApiRequestError({
              status: 401,
              code: "UNAUTHORIZED",
              message: "Authentication required"
            });
          }

          headers.set("Authorization", `Bearer ${accessToken}`);
        }

        return fetch(url, {
          ...init,
          headers,
          body: normalizedBody
        });
      };

      const firstAttempt = await execute(session?.accessToken);

      if (firstAttempt.status === 401 && requireAuth && retryUnauthorized && session?.refreshToken) {
        const refreshed = await refreshSession();
        const retryResponse = await execute(refreshed?.accessToken);

        if (!retryResponse.ok) {
          throw await toApiRequestError(retryResponse);
        }

        if (retryResponse.status === 204) {
          return undefined as T;
        }

        return (await retryResponse.json()) as T;
      }

      if (!firstAttempt.ok) {
        throw await toApiRequestError(firstAttempt);
      }

      if (firstAttempt.status === 204) {
        return undefined as T;
      }

      return (await firstAttempt.json()) as T;
    },
    [refreshSession, session?.accessToken, session?.refreshToken]
  );

  const login = useCallback(
    async (email: string, secret: string): Promise<AuthSession> => {
      const response = await fetch(`${apiBase}/auth/login`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ email, secret })
      });

      if (!response.ok) {
        throw await toApiRequestError(response);
      }

      const nextSession = sessionSchema.parse((await response.json()) as unknown);
      setSession(nextSession);
      return nextSession;
    },
    [setSession]
  );

  const logout = useCallback(async (): Promise<void> => {
    if (session?.accessToken) {
      try {
        await fetch(`${apiBase}/auth/logout`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${session.accessToken}`,
            "Content-Type": "application/json"
          },
          body: JSON.stringify({})
        });
      } catch {
        // noop: clear local session regardless of network status.
      }
    }

    clearSession();
  }, [clearSession, session?.accessToken]);

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      deviceId: deviceIdRef.current,
      isAuthenticated: Boolean(session?.accessToken),
      login,
      logout,
      clearSession,
      apiFetch
    }),
    [apiFetch, clearSession, login, logout, session]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) {
    throw new Error("useAuth must be used within AuthProvider");
  }
  return value;
}
