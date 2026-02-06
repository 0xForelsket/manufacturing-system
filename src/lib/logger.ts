import pino from "pino";
import { env } from "../config.js";

const transport = env.LOG_PRETTY
  ? pino.transport({
      target: "pino-pretty",
      options: {
        colorize: true,
        translateTime: "SYS:standard",
        ignore: "pid,hostname"
      }
    })
  : undefined;

export const logger = pino(
  {
    level: env.LOG_LEVEL,
    base: {
      service: "mes-api"
    },
    timestamp: pino.stdTimeFunctions.isoTime
  },
  transport
);
