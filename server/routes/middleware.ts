/**
 * @module middleware
 * Shared Express middleware for authentication and authorization.
 */
import type { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import crypto from "crypto";
import { db } from "../database";
import { asBooleanDbFlag } from "./helpers";
import { getCache, setCache } from "../redis";

declare module "express-serve-static-core" {
  interface Request {
    userId?: string;
  }
}


const IS_PRODUCTION = process.env.NODE_ENV === "production";
const MIN_JWT_SECRET_LENGTH = 32;

let JWT_SECRET = process.env.JWT_SECRET?.trim() || "";
if (!JWT_SECRET) {
  if (IS_PRODUCTION) {
    throw new Error(`FATAL: JWT_SECRET environment variable is required in production. Generate one with: node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`);
  }
  // Non-production: if JWT_SECRET not set, generate an ephemeral random value.
  // No hardcoded string literal is used — avoids secret-in-source.
  // Warn so developer knows to set a stable value for persistent sessions.
  if (process.env.NODE_ENV === "test") {
    // Test must set JWT_SECRET explicitly via .env.test; warn if missing but allow ephemeral fallback for unit logic
    JWT_SECRET = crypto.randomBytes(32).toString("hex");
    console.warn("WARNING: JWT_SECRET not set in test — using ephemeral random secret. Set JWT_SECRET in .env.test for deterministic tests.");
  } else {
    JWT_SECRET = crypto.randomBytes(32).toString("hex");
    console.warn("WARNING: JWT_SECRET not set — using ephemeral random secret for this run. Set JWT_SECRET in .env for stable sessions.");
  }
}
if (IS_PRODUCTION && JWT_SECRET.length < MIN_JWT_SECRET_LENGTH) {
  throw new Error(`FATAL: JWT_SECRET must be at least ${MIN_JWT_SECRET_LENGTH} characters in production`);
}

export { JWT_SECRET, IS_PRODUCTION };

/**
 * Requires a valid JWT token. Sets `req.userId` on success.
 */
export async function authMiddleware(req: Request, res: Response, next: NextFunction) {
  // Auth is Bearer-header only. Do NOT fall back to cookies — cookies would require httpOnly/secure/sameSite and are not issued by this server.
  const token = req.headers.authorization?.replace("Bearer ", "");
  if (!token) return res.status(401).json({ error: "Not authenticated" });
  try {
    const decoded = jwt.verify(token, JWT_SECRET) as jwt.JwtPayload;
    if (decoded.tokenVersion !== undefined) {
      const user = await db.prepare("SELECT token_version FROM users WHERE id = ?").get(decoded.userId as string);
      if (!user || user.token_version !== decoded.tokenVersion) {
        return res.status(401).json({ error: "Session expired, please login again" });
      }
    }
    req.userId = decoded.userId as string;
    next();
  } catch {
    return res.status(401).json({ error: "Invalid token" });
  }
}

/**
 * Requires a valid JWT token AND admin privileges.
 */
export async function adminMiddleware(req: Request, res: Response, next: NextFunction) {
  const token = req.headers.authorization?.replace("Bearer ", "");
  if (!token) return res.status(401).json({ error: "Not authenticated" });
  try {
    const decoded = jwt.verify(token, JWT_SECRET) as jwt.JwtPayload;
    const userId = decoded.userId as string;

    const user = await db.prepare("SELECT is_admin, token_version FROM users WHERE id = ?").get(userId);
    if (!user) return res.status(401).json({ error: "Invalid token" });
    if (decoded.tokenVersion !== undefined && user.token_version !== decoded.tokenVersion) {
      return res.status(401).json({ error: "Session expired, please login again" });
    }
    if (!asBooleanDbFlag(user.is_admin)) {
      return res.status(403).json({ error: "Admin access required" });
    }

    req.userId = userId;
    next();
  } catch {
    return res.status(401).json({ error: "Invalid token" });
  }
}

/**
 * Optionally extracts userId from JWT if present (does not require auth).
 */
export async function optionalAuth(req: Request, _res: Response, next: NextFunction) {
  const token = req.headers.authorization?.replace("Bearer ", "");
  if (token) {
    try {
      const decoded = jwt.verify(token, JWT_SECRET) as jwt.JwtPayload;
      if (decoded.tokenVersion !== undefined) {
        const user = await db.prepare("SELECT token_version FROM users WHERE id = ?").get(decoded.userId as string);
        if (user && user.token_version === decoded.tokenVersion) {
          req.userId = decoded.userId as string;
        }
      } else {
        req.userId = decoded.userId as string;
      }
    } catch {
      // Token invalid; continue as unauthenticated
    }
  }
  next();
}

/**
 * Generic caching middleware for GET endpoints.
 * Uses req.originalUrl and req.userId (if present) to generate a unique cache key.
 */
export function cacheMiddleware(ttlSeconds: number) {
  return async (req: Request, res: Response, next: NextFunction) => {
    if (req.method !== "GET") {
      return next();
    }
    
    // Generate cache key
    const prefix = "cache:";
    const userSuffix = req.userId ? `:${req.userId}` : "";
    const key = `${prefix}${req.originalUrl}${userSuffix}`;

    try {
      const cachedResponse = await getCache<any>(key);
      if (cachedResponse) {
        return res.json(cachedResponse);
      }

      // Hijack res.json to cache the output before sending
      const originalJson = res.json.bind(res);
      res.json = (body: any) => {
        // Prevent caching error responses implicitly (optional, but good practice). Or just let it do it if that's intended.
        if (res.statusCode >= 200 && res.statusCode < 300) {
           void setCache(key, body, ttlSeconds);
        }
        return originalJson(body);
      };

      next();
    } catch (err) {
      next();
    }
  };
}
