import { Router } from "express";
import { assertLineScope } from "../../auth/permissions.js";
import { requirePermission } from "../../middleware/rbac.js";
import { fetchMesKpiSnapshot } from "../../services/mes-kpi-adapter.js";
import { assertMachineMatchesLine, mesKpiQuerySchema } from "./schemas.js";

export const kpiRoutes = Router();

kpiRoutes.get("/mes/kpis", requirePermission("mes:read"), async (req, res, next) => {
  try {
    const query = mesKpiQuerySchema.parse(req.query);
    assertLineScope(req, query.line);

    if (query.machineId) {
      await assertMachineMatchesLine(query.machineId, query.line);
    }

    const snapshot = await fetchMesKpiSnapshot({
      line: query.line,
      machineId: query.machineId,
      windowMinutes: query.windowMinutes
    });

    res.status(200).json(snapshot);
  } catch (error) {
    next(error);
  }
});
