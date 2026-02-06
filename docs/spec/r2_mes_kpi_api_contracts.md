# R2 MES KPI API Contracts (Mock-First Adapter)

## Conventions
- Base URL: `/api/v1`
- Auth: `Authorization: Bearer <access-token-jwt>`
- Content type: `application/json`
- Time format: ISO 8601 UTC

## Permissions
- `mes:read`
- Default roles: Operator and above (subject to line scope)

## Endpoint

### GET `/api/v1/mes/kpis`
- Purpose: return read-only KPI snapshot data for a scoped line/machine
- Query:
  - `line` (required)
  - `machineId` (optional)
  - `windowMinutes` (optional, default `60`, min `5`, max `720`)
- Behavior:
  - Caller must have line scope to `line`.
  - If `machineId` is provided, machine must exist and belong to `line`.
  - Default adapter mode is `mock` (`MES_KPI_DRIVER=mock`).
  - HTTP adapter mode (`MES_KPI_DRIVER=http`) supports retry + timeout controls.

- Response `200`:

```json
{
  "line": "Line A",
  "machineId": "M-100",
  "windowMinutes": 60,
  "capturedAt": "2026-02-06T00:00:00.000Z",
  "source": {
    "driver": "mock",
    "attempts": 1,
    "timeoutMs": 1500,
    "maxAttempts": 3
  },
  "items": [
    {
      "kpiKey": "throughput_units_per_hour",
      "label": "Throughput",
      "value": 154,
      "unit": "units_per_hour",
      "target": 160,
      "trend": "up",
      "status": "watch",
      "machineId": "M-100",
      "capturedAt": "2026-02-06T00:00:00.000Z"
    }
  ],
  "summary": {
    "onTrack": 1,
    "watch": 0,
    "offTrack": 0
  }
}
```

- Errors:
  - `401 UNAUTHORIZED`
  - `403 FORBIDDEN`
  - `404 MACHINE_NOT_FOUND`
  - `409 MACHINE_LINE_MISMATCH`
  - `422 VALIDATION_ERROR`
  - `500 MES_CONFIG_ERROR` (HTTP mode misconfigured)
  - `502 MES_UPSTREAM_ERROR | MES_UPSTREAM_REJECTED | MES_INVALID_RESPONSE`
  - `504 MES_TIMEOUT`

## Adapter Runtime Controls

Environment variables:
- `MES_KPI_DRIVER`: `mock | http` (default `mock`)
- `MES_KPI_BASE_URL`: upstream base URL, required for `http` mode
- `MES_KPI_TIMEOUT_MS`: per-request timeout in ms (default `1500`)
- `MES_KPI_RETRY_MAX_ATTEMPTS`: total attempts, including initial request (default `3`)
- `MES_KPI_RETRY_BASE_DELAY_MS`: exponential backoff base in ms (default `150`)

Retry behavior:
- Retries apply to `MES_TIMEOUT` and `MES_UPSTREAM_ERROR`.
- Non-retryable upstream rejections (`MES_UPSTREAM_REJECTED`) fail immediately.
