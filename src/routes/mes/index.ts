import { Router } from "express";
import { exceptionsRoutes } from "./exceptions.routes.js";
import { handoversRoutes } from "./handovers.routes.js";
import { integrationRoutes } from "./integration.routes.js";
import { kpiRoutes } from "./kpi.routes.js";
import { maintenanceRoutes } from "./maintenance.routes.js";
import { plannerRoutes } from "./planner.routes.js";
import { preferencesRoutes } from "./preferences.routes.js";
import { qualityRoutes } from "./quality.routes.js";
import { traceabilityRoutes } from "./traceability.routes.js";
import { workOrdersRoutes } from "./work-orders.routes.js";

export const mesRouter = Router();

mesRouter.use(kpiRoutes);
mesRouter.use(workOrdersRoutes);
mesRouter.use(exceptionsRoutes);
mesRouter.use(handoversRoutes);
mesRouter.use(plannerRoutes);
mesRouter.use(qualityRoutes);
mesRouter.use(maintenanceRoutes);
mesRouter.use(traceabilityRoutes);
mesRouter.use(preferencesRoutes);
mesRouter.use(integrationRoutes);
