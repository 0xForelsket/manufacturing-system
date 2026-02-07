import { Router } from "express";
import { mesRouter as legacyMesRouter } from "../mes.js";
import { kpiRoutes } from "./kpi.routes.js";
import { workOrdersRoutes } from "./work-orders.routes.js";

export const mesRouter = Router();

mesRouter.use(kpiRoutes);
mesRouter.use(workOrdersRoutes);
mesRouter.use(legacyMesRouter);
