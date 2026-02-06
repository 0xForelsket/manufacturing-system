import express from "express";
import { healthRouter } from "./routes/health.js";
import { authRouter } from "./routes/auth.js";
import { scanRouter } from "./routes/scan.js";
import { workInstructionRouter } from "./routes/work-instructions.js";
import { auditRouter } from "./routes/audit.js";
import { issueRouter } from "./routes/issues.js";
import { formsRouter } from "./routes/forms.js";
import { feedRouter } from "./routes/feed.js";
import { skillsRouter } from "./routes/skills.js";
import { huddleRouter } from "./routes/huddle.js";
import { mesRouter } from "./routes/mes.js";
import { errorHandler, notFoundHandler } from "./middleware/error-handler.js";
import { authenticate } from "./middleware/auth.js";

export const app = express();

app.use(express.json({ limit: "2mb" }));

app.use("/api/v1", healthRouter);
app.use("/api/v1", authRouter);
app.use("/api/v1", authenticate);
app.use("/api/v1", scanRouter);
app.use("/api/v1", workInstructionRouter);
app.use("/api/v1", auditRouter);
app.use("/api/v1", issueRouter);
app.use("/api/v1", formsRouter);
app.use("/api/v1", feedRouter);
app.use("/api/v1", skillsRouter);
app.use("/api/v1", huddleRouter);
app.use("/api/v1", mesRouter);

app.use(notFoundHandler);
app.use(errorHandler);
