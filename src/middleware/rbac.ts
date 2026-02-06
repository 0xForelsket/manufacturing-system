import { NextFunction, Request, Response } from "express";
import { assertPermission } from "../auth/permissions.js";
import type { Permission } from "../auth/types.js";

export function requirePermission(permission: Permission) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    try {
      assertPermission(req, permission);
      next();
    } catch (error) {
      next(error);
    }
  };
}
