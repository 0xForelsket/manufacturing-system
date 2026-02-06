import { ScopeType } from "@prisma/client";

export type Permission =
  | "work_instruction:read"
  | "work_instruction:manage"
  | "signature:create"
  | "skill:read"
  | "skill:manage"
  | "skill:update_self"
  | "mes:read"
  | "mes:plan"
  | "mes:execute"
  | "mes:manage"
  | "audit:read";

export interface AuthUser {
  id: string;
  email: string;
  displayName: string;
  role: string;
  permissions: Permission[];
}

export interface AuthScope {
  scopeType: ScopeType;
  scopeValue: string;
}

export interface AuthContext {
  sessionId: string;
  user: AuthUser;
  scopes: AuthScope[];
}
