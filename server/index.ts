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
import { registerRoutes } from "./routes";
import { getFirebasePushHealthStatus } from "./routes/helpers";
import { redisClient } from "./redis";
import { isBlobStorageConfigured } from "./services/blob-storage";

const app = express();
const IS_PRODUCTION = process.env.NODE_ENV === "production";
const sentryDsn = process.env.SENTRY_DSN?.trim();

const logger = createLogger({
  level: process.env.LOG_LEVEL?.trim() || (IS_PRODUCTION ? "info" : "debug"),
  format: format.combine(format.timestamp(), format.json()),
  transports: [new transports.Console()],
});

if (sentryDsn) {
  Sentry.init({
    dsn: sentryDsn,
    tracesSampleRate: Number(process.env.SENTRY_TRACES_SAMPLE_RATE || 0),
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
          styleSrc: ["'self'", "'unsafe-inline'", "https:"],
          scriptSrc: ["'self'", "'unsafe-inline'"],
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
        store: new RedisStore({
          sendCommand: (...args: string[]) => redisClient.call(...args),
        })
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
    windowMs: 15 * 60 * 1000,
    max: 5,
    message: "Too many login attempts, please try again later",
  });

  const forgotPasswordLimiter = buildLimiter({
    windowMs: 15 * 60 * 1000,
    max: 3,
    message: "Too many reset attempts, please try again later",
  });

  const paymentLimiter = buildLimiter({
    windowMs: 15 * 60 * 1000,
    max: 10,
    message: "Too many payment requests, please wait and retry",
  });

  const chatLimiter = buildLimiter({
    windowMs: 60 * 1000,
    max: Number.isFinite(chatRateLimitPerMin) ? Math.max(300, chatRateLimitPerMin) : 3000,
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
    max: 50,
    message: "Too many review submissions, please wait and retry",
  });

  const apiLimiter = buildLimiter({
    windowMs: 60 * 1000,
    max: Number.isFinite(apiRateLimitPerMin) ? Math.max(1000, apiRateLimitPerMin) : 10000,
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

  appInstance.use("/api/payments", paymentLimiter);
  appInstance.use("/api/wallet", paymentLimiter);
  appInstance.use("/api/chats", chatLimiter);
  appInstance.post("/api/books", bookCreateLimiter);
  appInstance.post("/api/books/detect", uploadLimiter);
  appInstance.put("/api/books/:id", bookCreateLimiter);
  appInstance.post("/api/orders", orderLimiter);
  appInstance.post("/api/reviews", reviewLimiter);
  appInstance.put("/api/reviews/:id", reviewLimiter);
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

      logger.info("api_request", {
        method: req.method,
        path: requestPath,
        statusCode: res.statusCode,
        durationMs,
        ip: req.ip,
        userAgent: req.get("user-agent") || "",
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

  logger.info("landing_page_rendered", { baseUrl, expsUrl });

  const html = landingPageTemplate
    .replace(/BASE_URL_PLACEHOLDER/g, baseUrl)
    .replace(/EXPS_URL_PLACEHOLDER/g, expsUrl)
    .replace(/APP_NAME_PLACEHOLDER/g, appName);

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
  appInstance.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    const error = err as {
      status?: number;
      statusCode?: number;
      message?: string;
    };

    const status = error.status || error.statusCode || 500;
    const message = error.message || "Internal Server Error";

    if (sentryDsn) {
      Sentry.captureException(err);
    }

    logger.error("request_error", {
      status,
      message,
      stack: err instanceof Error ? err.stack : undefined,
    });

    if (res.headersSent) {
      return next(err);
    }

    return res.status(status).json({ message });
  });
}

(async () => {
  setupCors(app);
  setupSecurityMiddleware(app);
  setupHttpsEnforcement(app);
  app.use(compression());
  app.use(cookieParser());
  setupBodyParsing(app);
  setupRequestLogging(app);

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
})();
