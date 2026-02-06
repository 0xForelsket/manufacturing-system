import type { AuthSession, Permission } from "@/lib/api-types";

const fallbackRolePermissions: Record<string, Permission[]> = {
  planner: ["mes:read", "mes:plan"],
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

function getSessionPermissions(session: AuthSession | null | undefined): Set<Permission> {
  if (!session) {
    return new Set();
  }

  if (session.user.permissions.length > 0) {
    return new Set(session.user.permissions);
  }

  return new Set(fallbackRolePermissions[session.user.role] ?? []);
}

export function hasSessionPermission(
  session: AuthSession | null | undefined,
  permission: Permission
): boolean {
  return getSessionPermissions(session).has(permission);
}

export function hasAnySessionPermission(
  session: AuthSession | null | undefined,
  permissions: Permission[]
): boolean {
  const available = getSessionPermissions(session);
  return permissions.some((permission) => available.has(permission));
}
