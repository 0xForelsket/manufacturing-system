import { ScopeType } from "@prisma/client";
import { Request } from "express";
import { AppError } from "../lib/errors.js";
import type { AuthContext, Permission } from "./types.js";

const rolePermissions: Record<string, Permission[]> = {
  planner: [
    "mes:read",
    "mes:plan"
  ],
  operator: [
    "work_instruction:read",
    "signature:create",
    "skill:read",
    "skill:update_self",
    "mes:read",
    "mes:execute"
  ],
  supervisor: [
    "work_instruction:read",
    "work_instruction:manage",
    "signature:create",
    "skill:read",
    "skill:manage",
    "mes:read",
    "mes:plan",
    "mes:execute",
    "mes:manage",
    "audit:read"
  ],
  department_manager: [
    "work_instruction:read",
    "work_instruction:manage",
    "signature:create",
    "skill:read",
    "skill:manage",
    "mes:read",
    "mes:plan",
    "mes:execute",
    "mes:manage",
    "audit:read"
  ],
  plant_admin: [
    "work_instruction:read",
    "work_instruction:manage",
    "signature:create",
    "skill:read",
    "skill:manage",
    "mes:read",
    "mes:plan",
    "mes:execute",
    "mes:manage",
    "audit:read"
  ],
  system_admin: [
    "work_instruction:read",
    "work_instruction:manage",
    "signature:create",
    "skill:read",
    "skill:manage",
    "mes:read",
    "mes:plan",
    "mes:execute",
    "mes:manage",
    "audit:read"
  ]
};

const privilegedRoles = new Set(["plant_admin", "system_admin"]);

export function requireAuthContext(req: Request): AuthContext {
  if (!req.auth) {
    throw new AppError(401, "UNAUTHORIZED", "Authentication required");
  }
  return req.auth;
}

export function hasPermission(auth: AuthContext, permission: Permission): boolean {
  const allowed = rolePermissions[auth.user.role] ?? [];
  return allowed.includes(permission);
}

export function listRolePermissions(role: string): Permission[] {
  return rolePermissions[role] ?? [];
}

export function assertPermission(req: Request, permission: Permission): AuthContext {
  const auth = requireAuthContext(req);

  if (!hasPermission(auth, permission)) {
    throw new AppError(403, "FORBIDDEN", `Missing permission ${permission}`);
  }

  return auth;
}

export function assertLineScope(req: Request, line: string): void {
  const auth = requireAuthContext(req);

  if (privilegedRoles.has(auth.user.role)) {
    return;
  }

  const allowed = auth.scopes.some((scope) => {
    if (scope.scopeType === ScopeType.site && (scope.scopeValue === "*" || scope.scopeValue === "main")) {
      return true;
    }

    if (scope.scopeType === ScopeType.line && scope.scopeValue === line) {
      return true;
    }

    return false;
  });

  if (!allowed) {
    throw new AppError(403, "FORBIDDEN", `No scope access for line ${line}`);
  }
}

export function assertAssetScope(req: Request, assetId: string, line: string): void {
  const auth = requireAuthContext(req);

  if (privilegedRoles.has(auth.user.role)) {
    return;
  }

  const hasAssetAccess = auth.scopes.some((scope) => scope.scopeType === ScopeType.asset && scope.scopeValue === assetId);
  if (hasAssetAccess) {
    return;
  }

  assertLineScope(req, line);
}
