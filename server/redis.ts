import Redis from "ioredis";
import logger from "./utils/logger";

const IS_PRODUCTION = process.env.NODE_ENV === "production";
const configuredRedisUrl = process.env.REDIS_URL?.trim() || "";

if (!configuredRedisUrl && IS_PRODUCTION) {
  throw new Error("REDIS_URL is required in production");
}

const REDIS_URL = configuredRedisUrl || "redis://127.0.0.1:6379";

export const redisClient = new Redis(REDIS_URL, {
  lazyConnect: !IS_PRODUCTION,
  maxRetriesPerRequest: IS_PRODUCTION ? 3 : null,
  retryStrategy(times) {
    if (!IS_PRODUCTION && times > 3) {
      return null;
    }
    const delay = Math.min(times * 50, 2000);
    return delay;
  },
});

redisClient.on("error", (err) => {
  logger.error("Redis connection error", { error: err.message });
});

redisClient.on("connect", () => {
  logger.info("Redis connected successfully");
});

/**
 * Get a value from the cache.
 */
export async function getCache<T>(key: string): Promise<T | null> {
  if (!IS_PRODUCTION && redisClient.status !== "ready") return null;
  try {
    const data = await redisClient.get(key);
    if (!data) return null;
    return JSON.parse(data) as T;
  } catch (err) {
    logger.warn("Cache GET error", { key, error: (err as Error).message });
    return null;
  }
}

/**
 * Set a value in the cache with an expiration (in seconds).
 */
export async function setCache(key: string, value: any, ttlSeconds: number): Promise<void> {
  if (!IS_PRODUCTION && redisClient.status !== "ready") return;
  try {
    const stringValue = JSON.stringify(value);
    if (ttlSeconds > 0) {
      await redisClient.set(key, stringValue, "EX", ttlSeconds);
    } else {
      await redisClient.set(key, stringValue);
    }
  } catch (err) {
    logger.warn("Cache SET error", { key, error: (err as Error).message });
  }
}

/**
 * Delete a specific key from the cache.
 */
export async function deleteCache(key: string): Promise<void> {
  try {
    await redisClient.del(key);
  } catch (err) {
    logger.warn("Cache DEL error", { key, error: (err as Error).message });
  }
}

/**
 * Delete all keys matching a specific pattern.
 * Uses SCAN to avoid blocking the Redis server.
 */
export async function deleteCachePattern(pattern: string): Promise<void> {
  try {
    let cursor = "0";
    do {
      const result = await redisClient.scan(cursor, "MATCH", pattern, "COUNT", 100);
      cursor = result[0];
      const keys = result[1];
      if (keys.length > 0) {
        await redisClient.del(...keys);
      }
    } while (cursor !== "0");
  } catch (err) {
    logger.warn("Cache delete pattern error", { pattern, error: (err as Error).message });
  }
}
