/**
 * @module middleware
 * Shared Express middleware for authentication and authorization.
 *
 * Authentication is Supabase Auth. The mobile app sends the Supabase access token as the bearer
 * token; this server validates it against the project's /auth/v1/user endpoint and uses the
 * returned user id. The server never holds the JWT signing secret, and identities are cached for
 * a minute so a burst of API calls does not produce a burst of Auth round-trips.
 */
import type { Request, Response, NextFunction } from "express";
import crypto from "crypto";
import { db } from "../database";
import { asBooleanDbFlag } from "./helpers";
import { getCache, setCache } from "../redis";

declare module "express-serve-static-core" {
  interface Request {
    userId?: string;
  }
}

export const IS_PRODUCTION = process.env.NODE_ENV === "production";

const TOKEN_CACHE_TTL_MS = 60_000;
const TOKEN_CACHE_MAX_ENTRIES = 5_000;
const identityCache = new Map<string, { userId: string; expiresAt: number }>();
const mirroredUserIds = new Set<string>();

function supabaseConfig() {
  return {
    url: (process.env.SUPABASE_URL || process.env.EXPO_PUBLIC_SUPABASE_URL || "").replace(/\/+$/, ""),
    anonKey: process.env.SUPABASE_ANON_KEY || process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || "",
  };
}

function tokenCacheKey(token: string) {
  return crypto.createHash("sha256").update(token).digest("base64url");
}

/** Returns the Supabase user id, null for a rejected token, and throws when validation is impossible. */
export async function verifySupabaseAccessToken(token: string): Promise<string | null> {
  const { url, anonKey } = supabaseConfig();
  if (!url || !anonKey) {
    throw new Error(
      "Supabase auth is not configured on the server (set SUPABASE_URL and SUPABASE_ANON_KEY)",
    );
  }

  const cacheKey = tokenCacheKey(token);
  const cached = identityCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.userId;

  const response = await fetch(`${url}/auth/v1/user`, {
    headers: { apikey: anonKey, Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(10_000),
  });

  if (response.status === 401 || response.status === 403) return null;
  if (!response.ok) {
    throw new Error(`Supabase token validation failed (${response.status})`);
  }

  const data = (await response.json()) as { id?: unknown };
  const userId = typeof data?.id === "string" ? data.id : null;
  if (!userId) return null;

  if (identityCache.size >= TOKEN_CACHE_MAX_ENTRIES) identityCache.clear();
  identityCache.set(cacheKey, { userId, expiresAt: Date.now() + TOKEN_CACHE_TTL_MS });
  return userId;
}

function bearerToken(req: Request) {
  return req.headers.authorization?.replace(/^Bearer\s+/i, "").trim() || "";
}

function tokenClaims(token: string) {
  try {
    const payload = JSON.parse(Buffer.from(token.split(".")[1] || "", "base64url").toString("utf8"));
    const meta = payload?.user_metadata || {};
    return {
      email: typeof payload?.email === "string" ? payload.email : "",
      name: typeof meta.name === "string" ? meta.name : typeof meta.full_name === "string" ? meta.full_name : "",
    };
  } catch {
    return { email: "", name: "" };
  }
}

/**
 * Legacy Express tables (books, chats, orders…) key rows by the local users.id, so a Supabase
 * signup must be mirrored there on first authenticated use. The Supabase users table stays the
 * source of truth for the profile; this row only keeps foreign-key-style references resolvable.
 */
async function ensureLocalUserRow(userId: string, token: string) {
  if (mirroredUserIds.has(userId)) return;
  const existing = await db.prepare("SELECT 1 FROM users WHERE id = ?").get(userId);
  if (!existing) {
    const { email, name } = tokenClaims(token);
    try {
      await db.prepare(`
        INSERT INTO users (id, user_id, email, password, name, email_verified, auth_provider)
        VALUES (?, ?, ?, '', ?, 1, 'supabase')
      `).run(userId, userId, email || `${userId}@supabase.local`, name || (email ? email.split("@")[0] : "User"));
    } catch (error) {
      console.error(
        "Failed to mirror Supabase user into local users table:",
        error instanceof Error ? error.message : error,
      );
      return;
    }
  }
  mirroredUserIds.add(userId);
}

/**
 * Requires a valid Supabase session. Sets `req.userId` on success.
 */
export async function authMiddleware(req: Request, res: Response, next: NextFunction) {
  const token = bearerToken(req);
  if (!token) return res.status(401).json({ error: "Not authenticated" });
  try {
    const userId = await verifySupabaseAccessToken(token);
    if (!userId) return res.status(401).json({ error: "Invalid token" });
    await ensureLocalUserRow(userId, token);
    req.userId = userId;
    next();
  } catch (error) {
    console.error(
      "Auth verification unavailable:",
      error instanceof Error ? error.message : error,
    );
    return res.status(503).json({ error: "Authentication service unavailable" });
  }
}

/**
 * Requires a valid Supabase session AND admin privileges.
 */
export async function adminMiddleware(req: Request, res: Response, next: NextFunction) {
  const token = bearerToken(req);
  if (!token) return res.status(401).json({ error: "Not authenticated" });
  try {
    const userId = await verifySupabaseAccessToken(token);
    if (!userId) return res.status(401).json({ error: "Invalid token" });

    const user = await db.prepare("SELECT is_admin FROM users WHERE id = ?").get(userId);
    if (!user) return res.status(401).json({ error: "Invalid token" });
    if (!asBooleanDbFlag(user.is_admin)) {
      return res.status(403).json({ error: "Admin access required" });
    }

    req.userId = userId;
    next();
  } catch (error) {
    console.error(
      "Auth verification unavailable:",
      error instanceof Error ? error.message : error,
    );
    return res.status(503).json({ error: "Authentication service unavailable" });
  }
}

/**
 * Optionally extracts userId from a Supabase session if present (does not require auth).
 */
export async function optionalAuth(req: Request, _res: Response, next: NextFunction) {
  const token = bearerToken(req);
  if (token) {
    try {
      const userId = await verifySupabaseAccessToken(token);
      if (userId) req.userId = userId;
    } catch {
      // Validation unavailable or token invalid; continue as unauthenticated.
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

    const prefix = "cache:";
    const userSuffix = req.userId ? `:${req.userId}` : "";
    const key = `${prefix}${req.originalUrl}${userSuffix}`;

    try {
      const cachedResponse = await getCache<any>(key);
      if (cachedResponse) {
        return res.json(cachedResponse);
      }

      const originalJson = res.json.bind(res);
      res.json = (body: any) => {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          void setCache(key, body, ttlSeconds);
        }
        return originalJson(body);
      };

      next();
    } catch {
      next();
    }
  };
}
