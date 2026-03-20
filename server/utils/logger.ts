/**
 * @module logger
 * Shared Winston logger instance for all server modules.
 * Replaces raw console.log/warn/error calls so production output
 * is controlled via the LOG_LEVEL environment variable.
 */
import { createLogger, format, transports } from "winston";

const IS_PRODUCTION = process.env.NODE_ENV === "production";

const logger = createLogger({
  level: process.env.LOG_LEVEL?.trim() || (IS_PRODUCTION ? "info" : "debug"),
  format: format.combine(format.timestamp(), format.json()),
  transports: [new transports.Console()],
});

export default logger;
