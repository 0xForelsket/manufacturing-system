import { Router } from "express";
import { mesRouter as legacyMesRouter } from "../mes.js";
import { exceptionsRoutes } from "./exceptions.routes.js";
import { handoversRoutes } from "./handovers.routes.js";
import { kpiRoutes } from "./kpi.routes.js";
import { plannerRoutes } from "./planner.routes.js";
import { workOrdersRoutes } from "./work-orders.routes.js";

export const mesRouter = Router();

mesRouter.use(kpiRoutes);
mesRouter.use(workOrdersRoutes);
mesRouter.use(exceptionsRoutes);
mesRouter.use(handoversRoutes);
mesRouter.use(plannerRoutes);
mesRouter.use(legacyMesRouter);
