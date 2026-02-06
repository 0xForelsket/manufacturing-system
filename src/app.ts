import express from "express";
import { healthRouter } from "./routes/health.js";
import { authRouter } from "./routes/auth.js";
import { workInstructionRouter } from "./routes/work-instructions.js";
import { auditRouter } from "./routes/audit.js";
import { skillsRouter } from "./routes/skills.js";
import { mesRouter } from "./routes/mes.js";
import { errorHandler, notFoundHandler } from "./middleware/error-handler.js";
import { authenticate } from "./middleware/auth.js";

export const app = express();

app.use(express.json({ limit: "2mb" }));

app.use("/api/v1", healthRouter);
app.use("/api/v1", authRouter);
app.use("/api/v1", authenticate);
app.use("/api/v1", workInstructionRouter);
app.use("/api/v1", skillsRouter);
app.use("/api/v1", mesRouter);
app.use("/api/v1", auditRouter);

app.use(notFoundHandler);
app.use(errorHandler);
