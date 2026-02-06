import { app } from "./app.js";
import { env } from "./config.js";
import { logger } from "./lib/logger.js";

app.listen(env.PORT, () => {
  logger.info(
    {
      port: env.PORT,
      requireEscalationWorker: env.HEALTH_REQUIRE_ESCALATION_WORKER
    },
    `API listening on http://localhost:${env.PORT}`
  );
});
