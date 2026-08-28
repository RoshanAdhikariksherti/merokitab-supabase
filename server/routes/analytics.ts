import type { Express } from "express";
import { v4 as uuidv4 } from "uuid";
import { db } from "../database";
import { adminMiddleware, optionalAuth } from "./middleware";
import { parseBody } from "./helpers";
import {
  analyticsErrorSchema,
  analyticsEventSchema,
  analyticsPerformanceSchema,
} from "./schemas";
import logger from "../utils/logger";

function asTrimmedString(value: unknown, fallback = "") {
  if (typeof value !== "string") return fallback;
  return value.trim();
}

function clampLength(value: string, max: number) {
  if (value.length <= max) return value;
  return value.slice(0, max);
}

function safeJsonString(value: unknown, maxLength = 10_000) {
  try {
    const serialized = JSON.stringify(value ?? {});
    if (!serialized || serialized === "undefined") return "{}";
    return clampLength(serialized, maxLength);
  } catch {
    return "{}";
  }
}

function scrubPiiFromObject(obj: unknown): unknown {
  if (!obj || typeof obj !== "object") return obj;
  const scrubbed: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    const lower = k.toLowerCase();
    if (["email", "phone", "password", "token", "authorization", "cookie", "address", "bio"].includes(lower)) {
      scrubbed[k] = "[REDACTED]";
      continue;
    }
    if (typeof v === "string" && /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/.test(v)) {
      scrubbed[k] = v.replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, "[REDACTED_EMAIL]");
    } else if (typeof v === "object" && v !== null) {
      scrubbed[k] = scrubPiiFromObject(v);
    } else {
      scrubbed[k] = v;
    }
  }
  return scrubbed;
}

function scrubJsonPayload(value: unknown, maxLength = 10_000): string {
  const scrubbed = scrubPiiFromObject(value);
  return safeJsonString(scrubbed, maxLength);
}

function parseHours(rawHours: unknown) {
  const parsed = Number(rawHours);
  if (!Number.isFinite(parsed)) return 24;
  return Math.max(1, Math.min(24 * 14, Math.floor(parsed)));
}

export function registerAnalyticsRoutes(app: Express) {
  app.post("/api/analytics/events", optionalAuth, async (req, res) => {
    const input = parseBody(analyticsEventSchema, req.body, res);
    if (!input) return;

    const sessionId = clampLength(input.sessionId, 128);
    const eventName = clampLength(input.eventName, 96);
    const screenName = clampLength(asTrimmedString(input.screenName), 120);
    const buttonName = clampLength(asTrimmedString(input.buttonName), 120);
    const funnelName = clampLength(asTrimmedString(input.funnelName), 96);
    const funnelStep = clampLength(asTrimmedString(input.funnelStep), 96);
    const platform = clampLength(asTrimmedString(input.platform), 40);
    const appVersion = clampLength(asTrimmedString(input.appVersion), 40);
    const deviceOs = clampLength(asTrimmedString(input.deviceOs), 80);
    const networkState = clampLength(asTrimmedString(input.networkState), 40);

    try {
      const propertiesJson = scrubJsonPayload(input.properties);
      const userId = req.userId || null;

      await db.prepare(`
        INSERT INTO analytics_events (
          id, user_id, session_id, event_name, screen_name, button_name,
          funnel_name, funnel_step, properties_json, platform, app_version,
          device_os, network_state
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        uuidv4(),
        userId,
        sessionId,
        eventName,
        screenName,
        buttonName,
        funnelName,
        funnelStep,
        propertiesJson,
        platform,
        appVersion,
        deviceOs,
        networkState,
      );

      await db.prepare(`
        INSERT INTO analytics_logs (
          id, user_id, session_id, log_type, event_name, screen_name, button_name,
          funnel_name, funnel_step, payload_json, platform, app_version, device_os,
          network_state
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        uuidv4(),
        userId,
        sessionId,
        "event",
        eventName,
        screenName,
        buttonName,
        funnelName,
        funnelStep,
        propertiesJson,
        platform,
        appVersion,
        deviceOs,
        networkState,
      );
    } catch (error) {
      logger.error("Failed to persist analytics event", {
        error: error instanceof Error ? error.message : String(error),
      });
      return res.status(500).json({ error: "Failed to ingest analytics event" });
    }

    return res.status(202).json({ accepted: true });
  });

  app.post("/api/analytics/errors", optionalAuth, async (req, res) => {
    const input = parseBody(analyticsErrorSchema, req.body, res);
    if (!input) return;

    const sessionId = clampLength(input.sessionId, 128);
    const errorName = clampLength(asTrimmedString(input.errorName || "Error"), 120);
    const errorMessage = clampLength(input.errorMessage, 2_000);
    const errorStack = clampLength(asTrimmedString(input.errorStack), 8_000);
    const screenName = clampLength(asTrimmedString(input.screenName), 120);
    const source = clampLength(asTrimmedString(input.source || "js"), 40);
    const severity = clampLength(asTrimmedString(input.severity || "error"), 24);
    const platform = clampLength(asTrimmedString(input.platform), 40);
    const appVersion = clampLength(asTrimmedString(input.appVersion), 40);

    try {
      // Scrub PII from errorMessage/stack before persistence
      const scrubbedErrorMessage = errorMessage.replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, "[REDACTED_EMAIL]").replace(/Bearer\s+[A-Za-z0-9\-_\.=]+/gi, "Bearer [REDACTED]");
      const scrubbedErrorStack = errorStack.replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, "[REDACTED_EMAIL]").replace(/Bearer\s+[A-Za-z0-9\-_\.=]+/gi, "Bearer [REDACTED]");
      const contextJson = scrubJsonPayload(input.context);
      const userId = req.userId || null;

      await db.prepare(`
        INSERT INTO app_errors (
          id, user_id, session_id, error_name, error_message, error_stack,
          screen_name, source, severity, context_json, platform, app_version
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        uuidv4(),
        userId,
        sessionId,
        errorName,
        scrubbedErrorMessage,
        scrubbedErrorStack,
        screenName,
        source,
        severity,
        contextJson,
        platform,
        appVersion,
      );

      await db.prepare(`
        INSERT INTO analytics_logs (
          id, user_id, session_id, log_type, screen_name, error_name, error_message,
          error_stack, source, severity, payload_json, platform, app_version
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        uuidv4(),
        userId,
        sessionId,
        "error",
        screenName,
        errorName,
        scrubbedErrorMessage,
        scrubbedErrorStack,
        source,
        severity,
        contextJson,
        platform,
        appVersion,
      );
    } catch (error) {
      logger.error("Failed to persist analytics error", {
        error: error instanceof Error ? error.message : String(error),
      });
      return res.status(500).json({ error: "Failed to ingest analytics error" });
    }

    if (severity === "fatal" || source === "crash") {
      // Avoid PII in logs: redact userId, truncate message, do not log stack
      const scrubbedMessage = errorMessage.replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, "[REDACTED_EMAIL]");
      logger.error("Mobile app fatal error captured", {
        userId: "[REDACTED]",
        sessionId: "[REDACTED]",
        errorName: errorName.replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, "[REDACTED_EMAIL]"),
        errorMessage: scrubbedMessage.slice(0, 200),
        screenName,
      });
    }

    return res.status(202).json({ accepted: true });
  });

  app.post("/api/analytics/performance", optionalAuth, async (req, res) => {
    const input = parseBody(analyticsPerformanceSchema, req.body, res);
    if (!input) return;

    const sessionId = clampLength(input.sessionId, 128);
    const metricName = clampLength(input.metricName, 120);
    const durationMs = input.durationMs;
    const screenName = clampLength(asTrimmedString(input.screenName), 120);
    const category = clampLength(asTrimmedString(input.category || "app"), 40);
    const platform = clampLength(asTrimmedString(input.platform), 40);
    const appVersion = clampLength(asTrimmedString(input.appVersion), 40);

    try {
      const contextJson = scrubJsonPayload(input.context);
      const userId = req.userId || null;

      await db.prepare(`
        INSERT INTO app_performance_metrics (
          id, user_id, session_id, metric_name, duration_ms, screen_name,
          category, context_json, platform, app_version
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        uuidv4(),
        userId,
        sessionId,
        metricName,
        durationMs,
        screenName,
        category,
        contextJson,
        platform,
        appVersion,
      );

      await db.prepare(`
        INSERT INTO analytics_logs (
          id, user_id, session_id, log_type, screen_name, metric_name, duration_ms,
          category, payload_json, platform, app_version
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        uuidv4(),
        userId,
        sessionId,
        "performance",
        screenName,
        metricName,
        durationMs,
        category,
        contextJson,
        platform,
        appVersion,
      );
    } catch (error) {
      logger.error("Failed to persist analytics performance metric", {
        error: error instanceof Error ? error.message : String(error),
      });
      return res.status(500).json({ error: "Failed to ingest analytics performance metric" });
    }

    return res.status(202).json({ accepted: true });
  });

  app.get("/api/admin/analytics/insights", adminMiddleware, async (req, res) => {
    const hours = parseHours(req.query?.hours);

    const topScreens = await db.prepare(`
      SELECT screen_name, COUNT(*)::int AS visits
      FROM analytics_events
      WHERE event_name = 'screen_view'
        AND created_at >= NOW() - ((?::int) * INTERVAL '1 hour')
        AND screen_name <> ''
      GROUP BY screen_name
      ORDER BY visits DESC
      LIMIT 20
    `).all(hours);

    const topButtons = await db.prepare(`
      SELECT button_name, COUNT(*)::int AS clicks
      FROM analytics_events
      WHERE event_name = 'button_click'
        AND created_at >= NOW() - ((?::int) * INTERVAL '1 hour')
        AND button_name <> ''
      GROUP BY button_name
      ORDER BY clicks DESC
      LIMIT 20
    `).all(hours);

    const funnelRows = await db.prepare(`
      SELECT funnel_name, funnel_step, COUNT(*)::int AS total
      FROM analytics_events
      WHERE event_name = 'funnel_step'
        AND created_at >= NOW() - ((?::int) * INTERVAL '1 hour')
        AND funnel_name <> ''
      GROUP BY funnel_name, funnel_step
      ORDER BY funnel_name ASC, total DESC
    `).all(hours);

    const funnelDropOffs = await db.prepare(`
      WITH funnel_sessions AS (
        SELECT
          funnel_name,
          session_id,
          MAX(CASE WHEN funnel_step = 'started' THEN 1 ELSE 0 END) AS started,
          MAX(CASE WHEN funnel_step = 'success' THEN 1 ELSE 0 END) AS success
        FROM analytics_events
        WHERE event_name = 'funnel_step'
          AND created_at >= NOW() - ((?::int) * INTERVAL '1 hour')
          AND funnel_name <> ''
          AND session_id <> ''
        GROUP BY funnel_name, session_id
      ),
      aggregated AS (
        SELECT
          funnel_name,
          SUM(started)::int AS started_sessions,
          SUM(success)::int AS success_sessions
        FROM funnel_sessions
        GROUP BY funnel_name
      )
      SELECT
        funnel_name,
        started_sessions,
        success_sessions,
        GREATEST(started_sessions - success_sessions, 0)::int AS drop_off_sessions,
        CASE
          WHEN started_sessions > 0
            THEN ROUND((GREATEST(started_sessions - success_sessions, 0)::numeric / started_sessions) * 100, 2)
          ELSE 0
        END AS drop_off_rate_pct
      FROM aggregated
      ORDER BY drop_off_sessions DESC, funnel_name ASC
      LIMIT 20
    `).all(hours);

    const recentErrors = await db.prepare(`
      SELECT source, severity, COUNT(*)::int AS total
      FROM app_errors
      WHERE created_at >= NOW() - ((?::int) * INTERVAL '1 hour')
      GROUP BY source, severity
      ORDER BY total DESC
      LIMIT 20
    `).all(hours);

    const slowestMetrics = await db.prepare(`
      SELECT metric_name, ROUND(AVG(duration_ms)::numeric, 2) AS avg_duration_ms,
             ROUND(MAX(duration_ms)::numeric, 2) AS max_duration_ms,
             COUNT(*)::int AS samples
      FROM app_performance_metrics
      WHERE created_at >= NOW() - ((?::int) * INTERVAL '1 hour')
      GROUP BY metric_name
      ORDER BY avg_duration_ms DESC
      LIMIT 15
    `).all(hours);

    return res.json({
      windowHours: hours,
      topScreens,
      topButtons,
      funnelSteps: funnelRows,
      funnelDropOffs,
      errors: recentErrors,
      slowestMetrics,
    });
  });
}
