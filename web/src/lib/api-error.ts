import type { ApiErrorResponse } from "@/lib/api-types";

export class ApiRequestError extends Error {
  status: number;
  code: string;
  details?: unknown;
  retryAfterSeconds?: number;

  constructor(params: {
    status: number;
    code: string;
    message: string;
    details?: unknown;
    retryAfterSeconds?: number;
  }) {
    super(params.message);
    this.status = params.status;
    this.code = params.code;
    this.details = params.details;
    this.retryAfterSeconds = params.retryAfterSeconds;
  }
}

export function isApiRequestError(value: unknown): value is ApiRequestError {
  return value instanceof ApiRequestError;
}

export async function toApiRequestError(response: Response): Promise<ApiRequestError> {
  let parsed: ApiErrorResponse | null = null;

  try {
    parsed = (await response.json()) as ApiErrorResponse;
  } catch {
    parsed = null;
  }

  const retryAfterHeader = response.headers.get("Retry-After");
  const retryAfterSeconds = retryAfterHeader ? Number.parseInt(retryAfterHeader, 10) : undefined;

  return new ApiRequestError({
    status: response.status,
    code: parsed?.error?.code ?? `HTTP_${response.status}`,
    message: parsed?.error?.message ?? (response.statusText || "Request failed"),
    details: parsed?.error?.details,
    retryAfterSeconds: Number.isFinite(retryAfterSeconds) ? retryAfterSeconds : undefined
  });
}
