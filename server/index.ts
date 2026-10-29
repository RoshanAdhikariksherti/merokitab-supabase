import "dotenv/config";
import express from "express";
import type { Request, Response, NextFunction } from "express";
import cookieParser from "cookie-parser";
import compression from "compression";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import RedisStore from "rate-limit-redis";
import * as Sentry from "@sentry/node";
import { createLogger, format, transports } from "winston";
import * as fs from "fs";
import * as path from "path";
import swaggerUi from "swagger-ui-express";
import swaggerJsdoc from "swagger-jsdoc";
import { v4 as uuidv4 } from "uuid";
import { registerRoutes } from "./routes";
import { getFirebasePushHealthStatus } from "./routes/helpers";
import { redisClient } from "./redis";
import { escapeHtml } from "./utils/sanitize";
import { isBlobStorageConfigured } from "./services/blob-storage";

const IS_PRODUCTION = process.env.NODE_ENV === "production";

function validateCriticalEnv() {
  const missing: string[] = [];
  if (!process.env.DATABASE_URL?.trim()) missing.push("DATABASE_URL");
  if (!process.env.SUPABASE_URL?.trim() && !process.env.EXPO_PUBLIC_SUPABASE_URL?.trim()) {
    missing.push("SUPABASE_URL");
  }
  if (!process.env.SUPABASE_ANON_KEY?.trim() && !process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY?.trim()) {
    missing.push("SUPABASE_ANON_KEY");
  }
  if (!process.env.ENCRYPTION_KEY?.trim()) missing.push("ENCRYPTION_KEY");
  if (IS_PRODUCTION && !process.env.REDIS_URL?.trim()) {
    missing.push("REDIS_URL");
  }
  if (IS_PRODUCTION && !process.env.CORS_ORIGINS?.trim()) missing.push("CORS_ORIGINS");
  if (missing.length) {
    throw new Error(`FATAL: Missing required environment variables: ${missing.join(", ")}. Refuse to start. Check .env.example and render.yaml (sync:false values must be set in dashboard).`);
  }
  // Warn for missing but non-fatal secrets in production (fail later on use, but surface early)
  if (IS_PRODUCTION) {
    const warnMissing: string[] = [];
    if (!process.env.GOOGLE_OAUTH_CLIENT_IDS?.trim()) warnMissing.push("GOOGLE_OAUTH_CLIENT_IDS");
    if (!process.env.SMTP_HOST?.trim() || !process.env.SMTP_USER?.trim()) warnMissing.push("SMTP (SMTP_HOST/SMTP_USER)");
    if (warnMissing.length) {
      // eslint-disable-next-line no-console
      console.warn(`WARNING: Production missing optional but recommended env vars: ${warnMissing.join(", ")}`);
    }
  }
}

const app = express();
const sentryDsn = process.env.SENTRY_DSN?.trim();

validateCriticalEnv();

const logger = createLogger({
  level: process.env.LOG_LEVEL?.trim() || (IS_PRODUCTION ? "info" : "debug"),
  format: format.combine(format.timestamp(), format.json()),
  transports: [new transports.Console()],
});

if (sentryDsn) {
  Sentry.init({
    dsn: sentryDsn,
    tracesSampleRate: Number(process.env.SENTRY_TRACES_SAMPLE_RATE || 0),
    beforeSend(event) {
      // Strip PII before sending to Sentry: remove emails, tokens, Authorization headers
      const scrub = (str: string) =>
        str
          .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, "[REDACTED_EMAIL]")
          .replace(/Bearer\s+[A-Za-z0-9\-_\.=]+/gi, "Bearer [REDACTED]")
          .replace(/token[^:]*[:=]\s*['"]?[^'"\s]+['"]?/gi, "token=[REDACTED]");
      if (event.request?.headers) {
        for (const h of ["authorization", "cookie", "x-metrics-token", "x-backup-token", "x-reconcile-token"]) {
          if ((event.request.headers as any)[h]) (event.request.headers as any)[h] = "[REDACTED]";
        }
        if ((event.request.headers as any)["Authorization"]) (event.request.headers as any)["Authorization"] = "[REDACTED]";
      }
      if (event.user) event.user = { id: "[REDACTED]" } as any;
      if (event.breadcrumbs) {
        for (const b of event.breadcrumbs) {
          if (b.message) b.message = scrub(b.message);
          if ((b.data as any)?.message) (b.data as any).message = scrub(String((b.data as any).message));
        }
      }
      if (event.exception?.values) {
        for (const ex of event.exception.values) {
          if (ex.value) ex.value = scrub(ex.value);
          if (ex.stacktrace?.frames) {
            for (const f of ex.stacktrace.frames as any[]) {
              if (f.vars) delete f.vars;
            }
          }
        }
      }
      if (event.message) event.message = scrub(event.message);
      return event;
    },
    sendDefaultPii: false,
  });
}

declare module "http" {
  interface IncomingMessage {
    rawBody: unknown;
  }
}

app.disable("x-powered-by");
app.set("trust proxy", Number(process.env.TRUST_PROXY_HOPS || 1));

function setupSecurityMiddleware(appInstance: express.Application) {
  const chatRateLimitPerMin = Number(process.env.CHAT_RATE_LIMIT_PER_MIN);
  const apiRateLimitPerMin = Number(process.env.API_RATE_LIMIT_PER_MIN);

  appInstance.use(
    helmet({
      xssFilter: true,
      frameguard: { action: "deny" },
      hsts: IS_PRODUCTION
        ? { maxAge: 31536000, includeSubDomains: true, preload: true }
        : false,
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          baseUri: ["'self'"],
          frameAncestors: ["'none'"],
          objectSrc: ["'none'"],
          imgSrc: ["'self'", "data:", "blob:", "https:"],
          styleSrc: ["'self'", "https:"],
          scriptSrc: ["'self'"],
          connectSrc: ["'self'", "https:", "wss:"],
        },
      },
      crossOriginResourcePolicy: { policy: "cross-origin" },
    }),
  );

  const buildLimiter = (options: {
    windowMs: number;
    max: number;
    message: string;
    skip?: (req: Request) => boolean;
  }) =>
    rateLimit({
      ...options,
      ...(IS_PRODUCTION ? {
        // rate-limit-redis's SendCommandFn expects ioredis v4 reply types;
        // the adapter shape is identical at runtime.
        store: new RedisStore({
          sendCommand: (...args: string[]) =>
            redisClient.call(...(args as [string, ...string[]])),
        } as any),
      } : {}),
      standardHeaders: true,
      legacyHeaders: false,
      handler: (_req, res) => {
        res.status(429).json({ error: options.message });
      },
    });

  const signupLimiter = buildLimiter({
    windowMs: 15 * 60 * 1000,
    max: 3,
    message: "Too many signup attempts, please try again later",
  });

  const loginLimiter = buildLimiter({
    windowMs: 60 * 1000,
    max: 5,
    message: "Too many login attempts, please try again later",
  });

  const forgotPasswordLimiter = buildLimiter({
    windowMs: 60 * 60 * 1000,
    max: 3,
    message: "Too many reset attempts, please try again later",
  });

  const otpLimiter = buildLimiter({
    windowMs: 15 * 60 * 1000,
    max: 5,
    message: "Too many verification attempts, please try again later",
  });

  const refreshLimiter = buildLimiter({
    windowMs: 15 * 60 * 1000,
    max: 30,
    message: "Too many refresh attempts, please try again later",
  });

  const paymentLimiter = buildLimiter({
    windowMs: 15 * 60 * 1000,
    max: 10,
    message: "Too many payment requests, please wait and retry",
  });

  const chatLimiter = buildLimiter({
    windowMs: 60 * 1000,
    max: Number.isFinite(chatRateLimitPerMin) ? Math.min(100, Math.max(30, chatRateLimitPerMin)) : 60,
    message: "Too many chat requests, please slow down",
  });

  const uploadLimiter = buildLimiter({
    windowMs: 10 * 60 * 1000,
    max: 30,
    message: "Too many upload attempts, please wait and retry",
  });

  const bookCreateLimiter = buildLimiter({
    windowMs: 60 * 1000,
    max: 20,
    message: "Too many book listings, please wait and retry",
  });

  const orderLimiter = buildLimiter({
    windowMs: 60 * 1000,
    max: 30,
    message: "Too many order requests, please wait and retry",
  });

  const reviewLimiter = buildLimiter({
    windowMs: 60 * 1000,
    max: 20,
    message: "Too many review submissions, please wait and retry",
  });

  const couponLimiter = buildLimiter({
    windowMs: 60 * 60 * 1000,
    max: 10,
    message: "Too many coupon attempts, please try again later",
  });

  const apiLimiter = buildLimiter({
    windowMs: 60 * 1000,
    max: Number.isFinite(apiRateLimitPerMin) ? Math.min(2000, Math.max(200, apiRateLimitPerMin)) : 1000,
    message: "Too many requests, please try again later",
    skip: (req) =>
      req.path.startsWith("/chats") ||
      req.originalUrl.startsWith("/api/chats"),
  });

  appInstance.post("/api/auth/signup", signupLimiter);
  appInstance.post("/api/auth/login", loginLimiter);
  appInstance.post("/api/auth/social", loginLimiter);
  appInstance.post("/api/auth/forgot-password", forgotPasswordLimiter);
  appInstance.post("/api/auth/reset-password", forgotPasswordLimiter);
  appInstance.post("/api/auth/resend-verification", forgotPasswordLimiter);
  appInstance.post("/api/auth/verify-email", otpLimiter);
  appInstance.post("/api/auth/refresh", refreshLimiter);

  appInstance.use("/api/payments", paymentLimiter);
  appInstance.use("/api/wallet", paymentLimiter);
  appInstance.use("/api/chats", chatLimiter);
  appInstance.post("/api/books", bookCreateLimiter);
  appInstance.post("/api/books/detect", uploadLimiter);
  appInstance.put("/api/books/:id", bookCreateLimiter);
  appInstance.post("/api/orders", orderLimiter);
  appInstance.post("/api/reviews", reviewLimiter);
  appInstance.put("/api/reviews/:id", reviewLimiter);
  appInstance.post("/api/coupons/validate", couponLimiter);
  appInstance.post("/api/auth/avatar", uploadLimiter);
  appInstance.use("/api", apiLimiter);
}

function setupHttpsEnforcement(appInstance: express.Application) {
  if (!IS_PRODUCTION) return;

  const allowInsecureLocalHttp =
    process.env.ALLOW_INSECURE_HTTP_IN_PRODUCTION === "true";

  const isPrivateIpv4 = (host: string) =>
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2[0-9]|3[0-1])\./.test(host);

  const isLocalOrPrivateHost = (host: string) =>
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "::1" ||
    isPrivateIpv4(host);

  appInstance.use((req, res, next) => {
    if (req.path === "/healthz" || req.path === "/readyz") return next();
    const forwardedProto = req.header("x-forwarded-proto");
    const isSecure = req.secure || forwardedProto === "https";
    if (allowInsecureLocalHttp && isLocalOrPrivateHost(req.hostname)) return next();
    if (isSecure) return next();
    return res.status(426).json({ error: "HTTPS is required in production" });
  });
}

function parseOrigins(): Set<string> {
  const origins = new Set<string>();

  if (process.env.REPLIT_DEV_DOMAIN) {
    origins.add(`https://${process.env.REPLIT_DEV_DOMAIN}`);
  }

  if (process.env.REPLIT_DOMAINS) {
    process.env.REPLIT_DOMAINS.split(",").forEach((domain) => {
      const trimmed = domain.trim();
      if (trimmed) origins.add(`https://${trimmed}`);
    });
  }

  if (process.env.CORS_ORIGINS) {
    process.env.CORS_ORIGINS.split(",").forEach((originValue) => {
      const rawOrigin = originValue.trim();
      if (!rawOrigin) return;
      const normalized = /^https?:\/\//i.test(rawOrigin)
        ? rawOrigin
        : `https://${rawOrigin}`;
      origins.add(normalized);
    });
  }

  return origins;
}

function setupCors(appInstance: express.Application) {
  const origins = parseOrigins();
  const localhostAllowed =
    !IS_PRODUCTION || process.env.ALLOW_LOCALHOST_CORS === "true";
  if (IS_PRODUCTION && localhostAllowed) {
    console.warn("⚠️  SECURITY: Localhost CORS allowed in production via ALLOW_LOCALHOST_CORS=true");
  }

  const isPrivateIpv4 = (host: string) =>
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2[0-9]|3[0-1])\./.test(host);

  const isLocalDevOrigin = (origin: string) => {
    try {
      const parsed = new URL(origin);
      const host = parsed.hostname || "";
      return (
        (parsed.protocol === "http:" || parsed.protocol === "https:") &&
        (host === "localhost" ||
          host === "127.0.0.1" ||
          host === "::1" ||
          isPrivateIpv4(host))
      );
    } catch {
      return false;
    }
  };

  if (IS_PRODUCTION && origins.size === 0) {
    throw new Error("CORS_ORIGINS must be configured in production");
  }

  appInstance.use((req, res, next) => {
    const origin = req.header("origin");

    // Mobile React Native fetch() sends NO Origin header.
    // Allow these requests to pass through without CORS enforcement.
    if (!origin) return next();

    const allowed = origins.has(origin) || (localhostAllowed && isLocalDevOrigin(origin));
    if (!allowed) {
      if (req.path.startsWith("/api")) {
        return res.status(403).json({ error: "Origin is not allowed by CORS policy" });
      }
      return next();
    }

    res.header("Access-Control-Allow-Origin", origin);
    res.header("Vary", "Origin");
    res.header(
      "Access-Control-Allow-Methods",
      "GET, POST, PUT, DELETE, OPTIONS, PATCH",
    );
    res.header("Access-Control-Allow-Headers", "Content-Type, Authorization");
    res.header("Access-Control-Allow-Credentials", "true");

    if (req.method === "OPTIONS") {
      return res.sendStatus(204);
    }

    return next();
  });
}

function setupSwagger(appInstance: express.Application) {
  const swaggerOptions = {
    swaggerDefinition: {
      openapi: '3.0.0',
      info: {
        title: 'Mero Kitab API',
        version: '1.0.0',
        description: 'API Documentation for Mero Kitab Platform',
      },
      servers: [
        {
          url: '/api',
          description: 'API Base URL',
        },
      ],
      components: {
        securitySchemes: {
          bearerAuth: {
            type: 'http',
            scheme: 'bearer',
            bearerFormat: 'JWT',
          }
        }
      }
    },
    apis: ['./server/routes/*.ts'], // Process decorators within routes
  };

  const swaggerDocs = swaggerJsdoc(swaggerOptions);
  appInstance.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerDocs));
}

function setupBodyParsing(appInstance: express.Application) {
  appInstance.use(
    express.json({
      limit: "2mb",
      verify: (req, _res, buf) => {
        req.rawBody = buf;
      },
    }),
  );

  appInstance.use(express.urlencoded({ extended: false, limit: "2mb" }));
}

function setupRequestLogging(appInstance: express.Application) {
  const configuredSampleRate = Number(process.env.API_LOG_SAMPLE_RATE);
  const sampleRate = Number.isFinite(configuredSampleRate)
    ? Math.max(0, Math.min(1, configuredSampleRate))
    : (IS_PRODUCTION ? 0.05 : 1);
  const slowRequestThresholdMs = Math.max(100, Number(process.env.API_SLOW_LOG_MS || 750));

  appInstance.use((req, res, next) => {
    const start = Date.now();
    const requestPath = req.path;

    res.on("finish", () => {
      if (!requestPath.startsWith("/api")) return;
      const durationMs = Date.now() - start;
      const shouldLog =
        res.statusCode >= 400 ||
        durationMs >= slowRequestThresholdMs ||
        Math.random() < sampleRate;
      if (!shouldLog) return;

      // Do not log IP (PII) or full userAgent — redact for privacy
      logger.info("api_request", {
        method: req.method,
        path: requestPath,
        statusCode: res.statusCode,
        durationMs,
        ip: "[REDACTED]",
        userAgent: "[REDACTED]",
      });
    });

    next();
  });
}

function getAppName(): string {
  try {
    const appJsonPath = path.resolve(process.cwd(), "app.json");
    const appJsonContent = fs.readFileSync(appJsonPath, "utf-8");
    const appJson = JSON.parse(appJsonContent);
    return appJson.expo?.name || "App Landing Page";
  } catch {
    return "App Landing Page";
  }
}

function serveExpoManifest(platform: string, res: Response) {
  const manifestPath = path.resolve(
    process.cwd(),
    "static-build",
    platform,
    "manifest.json",
  );

  if (!fs.existsSync(manifestPath)) {
    return res
      .status(404)
      .json({ error: `Manifest not found for platform: ${platform}` });
  }

  res.setHeader("expo-protocol-version", "1");
  res.setHeader("expo-sfv-version", "0");
  res.setHeader("content-type", "application/json");

  const manifest = fs.readFileSync(manifestPath, "utf-8");
  res.send(manifest);
}

function serveLandingPage({
  req,
  res,
  landingPageTemplate,
  appName,
}: {
  req: Request;
  res: Response;
  landingPageTemplate: string;
  appName: string;
}) {
  const forwardedProto = req.header("x-forwarded-proto");
  const protocol = forwardedProto || req.protocol || "https";
  const forwardedHost = req.header("x-forwarded-host");
  const host = forwardedHost || req.get("host");
  const baseUrl = `${protocol}://${host}`;
  const expsUrl = `${host}`;

  logger.info("landing_page_rendered", { baseUrl: "[REDACTED]", expsUrl: "[REDACTED]" });

  // Escape all reflections of attacker-controlled Host / x-forwarded-host to prevent XSS
  const safeBaseUrl = escapeHtml(baseUrl);
  const safeExpsUrl = escapeHtml(expsUrl);
  const safeAppName = escapeHtml(appName);
  const html = landingPageTemplate
    .replace(/BASE_URL_PLACEHOLDER/g, safeBaseUrl)
    .replace(/EXPS_URL_PLACEHOLDER/g, safeExpsUrl)
    .replace(/APP_NAME_PLACEHOLDER/g, safeAppName);

  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.status(200).send(html);
}

function configureExpoAndLanding(appInstance: express.Application) {
  const templatePath = path.resolve(
    process.cwd(),
    "server",
    "templates",
    "landing-page.html",
  );
  const landingPageTemplate = fs.readFileSync(templatePath, "utf-8");
  const appName = getAppName();

  logger.info("expo_static_serving_enabled");

  appInstance.use((req: Request, res: Response, next: NextFunction) => {
    if (req.path.startsWith("/api")) {
      return next();
    }

    if (req.path !== "/" && req.path !== "/manifest") {
      return next();
    }

    const platform = req.header("expo-platform");
    if (platform && (platform === "ios" || platform === "android")) {
      return serveExpoManifest(platform, res);
    }

    if (req.path === "/") {
      return serveLandingPage({
        req,
        res,
        landingPageTemplate,
        appName,
      });
    }

    return next();
  });

  appInstance.use("/assets", express.static(path.resolve(process.cwd(), "assets")));
  appInstance.use(express.static(path.resolve(process.cwd(), "static-build")));
  appInstance.use(express.static(path.resolve(process.cwd(), "public")));

  appInstance.get("/app", (_req: Request, res: Response) => {
    const uiPath = path.resolve(process.cwd(), "ui.html");
    if (fs.existsSync(uiPath)) {
      res.sendFile(uiPath);
    } else {
      res.status(404).send("App not found");
    }
  });
}

function setupErrorHandler(appInstance: express.Application) {
  appInstance.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    const error = err as {
      status?: number;
      statusCode?: number;
      message?: string;
    };

    const status = error.status || error.statusCode || 500;
    const message = error.message || "Internal Server Error";
    const correlationId = (req as any).correlationId || res.getHeader("x-request-id") || uuidv4();

    if (sentryDsn) {
      Sentry.captureException(err);
    }

    logger.error("request_error", {
      status,
      message,
      stack: err instanceof Error ? err.stack : undefined,
      correlationId,
      path: req.path,
    });

    if (res.headersSent) {
      return next(err);
    }

    // Never expose stack, query details, or file paths to client — generic message + correlation ID
    const clientMessage = status >= 500 ? "Internal Server Error" : message;
    return res.status(status).json({ message: clientMessage, correlationId });
  });
}

(async () => {
  // Correlation ID middleware — must be first so every log/error can reference it
  app.use((req: Request, res: Response, next: NextFunction) => {
    const correlationId = (req.headers["x-request-id"] as string)?.trim() || uuidv4();
    (req as any).correlationId = correlationId;
    res.setHeader("x-request-id", correlationId);
    next();
  });

  setupCors(app);
  setupSecurityMiddleware(app);
  setupHttpsEnforcement(app);
  app.use(compression());
  app.use(cookieParser());
  setupBodyParsing(app);
  setupRequestLogging(app);
  setupSwagger(app);

  // Quick liveness probe — responds before any heavy middleware
  app.get("/healthz", (_req, res) => res.status(200).json({ status: "ok" }));
  app.get("/readyz", async (_req, res) => {
    const pushHealth = getFirebasePushHealthStatus();
    const redisReady = redisClient.status === "ready" || redisClient.status === "connect";
    const pushRequired = process.env.REQUIRE_FIREBASE_PUSH === "true";
    const azureRequired = process.env.REQUIRE_AZURE_BLOB === "true";
    if (pushRequired && !pushHealth.initialized) {
      return res.status(503).json({
        status: "degraded",
        reason: "firebase_push_not_ready",
        pushHealth,
      });
    }
    if (azureRequired && !isBlobStorageConfigured()) {
      return res.status(503).json({
        status: "degraded",
        reason: "azure_blob_not_configured",
      });
    }
    if (!redisReady) {
      return res.status(503).json({
        status: "degraded",
        reason: "redis_not_ready",
        redisStatus: redisClient.status,
      });
    }
    return res.status(200).json({
      status: "ok",
      redisStatus: redisClient.status,
      pushHealth,
    });
  });

  configureExpoAndLanding(app);

  const server = await registerRoutes(app);
  setupErrorHandler(app);

  const port = parseInt(process.env.PORT || "10000", 10);
  const host = IS_PRODUCTION ? undefined : "0.0.0.0";
  server.listen(port, host, () => {
    const lanNote = host ? ` (accessible on LAN via http://<your-ip>:${port})` : "";
    logger.info("server_started", {
      port,
      host: host || "default",
      url: `http://localhost:${port}`,
      appUrl: `http://localhost:${port}/app`,
      lanNote,
    });
  });

  // ─── Crash safety & graceful shutdown ──────────────────────────────────────
  process.on("unhandledRejection", (reason) => {
    logger.error("unhandledRejection", {
      reason: reason instanceof Error ? reason.stack || reason.message : String(reason),
    });
  });

  process.on("uncaughtException", (err) => {
    logger.error("uncaughtException", { error: err.stack || err.message });
    // Fail fast: an unknown exception may have left the process in a bad state.
    process.exit(1);
  });

  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info("server_shutdown_initiated", { signal });
    // Stop accepting new connections; finish in-flight requests.
    server.close(() => {
      logger.info("server_shutdown_complete", { signal });
      process.exit(0);
    });
    // Hard exit if connections refuse to drain.
    setTimeout(() => process.exit(1), 10_000).unref();
  };

  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
})();
