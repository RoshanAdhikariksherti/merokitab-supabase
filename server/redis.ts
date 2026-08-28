import Redis from "ioredis";
import logger from "./utils/logger";

const IS_PRODUCTION = process.env.NODE_ENV === "production";
const configuredRedisUrl = process.env.REDIS_URL?.trim() || "";

if (!configuredRedisUrl && IS_PRODUCTION) {
  throw new Error("REDIS_URL is required in production");
}

const REDIS_URL = configuredRedisUrl || "redis://127.0.0.1:6379";

class RedisCacheService {
  private client: Redis;
  private isReady: boolean = false;

  constructor() {
    this.client = new Redis(REDIS_URL, {
      lazyConnect: !IS_PRODUCTION,
      maxRetriesPerRequest: IS_PRODUCTION ? 3 : null,
      retryStrategy(times) {
        if (!IS_PRODUCTION && times > 3) {
          return null;
        }
        const delay = Math.min(times * 50, 2000);
        return delay;
      },
      // Performance optimizations for high concurrency
      enableReadyCheck: false,
      connectTimeout: 60000,
      commandTimeout: 5000,
      // Connection pooling (ioredis handles this internally)
      // Pipeline for batch operations
      enableOfflineQueue: true,
    });

    this.client.on("error", (err) => {
      logger.error("Redis connection error", { error: err.message });
      this.isReady = false;
    });

    this.client.on("connect", () => {
      logger.info("Redis connected successfully");
      this.isReady = true;
    });

    this.client.on("ready", () => {
        this.isReady = true;
    });
  }

  get instance(): Redis {
    return this.client;
  }

  /**
   * Get a value from the cache.
   */
  async get<T>(key: string): Promise<T | null> {
    if (!IS_PRODUCTION && !this.isReady) return null;
    try {
      const data = await this.client.get(key);
      if (!data) return null;
      return JSON.parse(data) as T;
    } catch (err) {
      // Redact userId from cache key (PII) before logging
      const redactedKey = key.replace(/:[a-f0-9-]{8,}$/i, ":[REDACTED]");
      logger.warn("Cache GET error", { key: redactedKey, error: (err as Error).message });
      return null;
    }
  }

  /**
   * Set a value in the cache with an expiration (in seconds).
   */
  async set(key: string, value: any, ttlSeconds: number): Promise<void> {
    if (!IS_PRODUCTION && !this.isReady) return;
    try {
      const stringValue = JSON.stringify(value);
      if (ttlSeconds > 0) {
        await this.client.set(key, stringValue, "EX", ttlSeconds);
      } else {
        await this.client.set(key, stringValue);
      }
    } catch (err) {
      const redactedKey = key.replace(/:[a-f0-9-]{8,}$/i, ":[REDACTED]");
      logger.warn("Cache SET error", { key: redactedKey, error: (err as Error).message });
    }
  }

  /**
   * Delete a specific key from the cache.
   */
  async delete(key: string): Promise<void> {
    try {
      await this.client.del(key);
    } catch (err) {
      const redactedKey = key.replace(/:[a-f0-9-]{8,}$/i, ":[REDACTED]");
      logger.warn("Cache DEL error", { key: redactedKey, error: (err as Error).message });
    }
  }

  /**
   * Delete all keys matching a specific pattern.
   * Uses SCAN to avoid blocking the Redis server.
   */
  async deletePattern(pattern: string): Promise<void> {
    try {
      let cursor = "0";
      do {
        const result = await this.client.scan(cursor, "MATCH", pattern, "COUNT", 100);
        cursor = result[0];
        const keys = result[1];
        if (keys.length > 0) {
          await this.client.del(...keys);
        }
      } while (cursor !== "0");
    } catch (err) {
      logger.warn("Cache delete pattern error", { pattern, error: (err as Error).message });
    }
  }

  /**
   * Batch set multiple cache values for better performance under high load.
   */
  async setBatch(entries: Array<{ key: string; value: any; ttlSeconds: number }>): Promise<void> {
    if (!IS_PRODUCTION && !this.isReady) return;
    if (entries.length === 0) return;

    try {
      const pipeline = this.client.pipeline();
      entries.forEach(({ key, value, ttlSeconds }) => {
        const stringValue = JSON.stringify(value);
        if (ttlSeconds > 0) {
          pipeline.set(key, stringValue, "EX", ttlSeconds);
        } else {
          pipeline.set(key, stringValue);
        }
      });
      await pipeline.exec();
    } catch (err) {
      logger.warn("Cache batch SET error", { error: (err as Error).message });
    }
  }

  /**
   * Get a value from cache, or resolve it using the callback and store it.
   * This solves the "complex caching logic requires careful maintenance" by 
   * automating the check-fetch-store cycle.
   */
  async remember<T>(key: string, ttlSeconds: number, callback: () => Promise<T>): Promise<T> {
      const cached = await this.get<T>(key);
      if (cached !== null) {
          return cached;
      }
      
      const value = await callback();
      if (value !== undefined) {
          await this.set(key, value, ttlSeconds);
      }
      return value;
  }
}

export const redisService = new RedisCacheService();
export const redisClient = redisService.instance; // Export specific instance for backward compatibility

// Export wrapper functions for backward compatibility
export const getCache = <T,>(key: string) => redisService.get<T>(key);
export const setCache = (key: string, value: any, ttl: number) => redisService.set(key, value, ttl);
export const deleteCache = (key: string) => redisService.delete(key);
export const deleteCachePattern = (pattern: string) => redisService.deletePattern(pattern);
export const setCacheBatch = (entries: any[]) => redisService.setBatch(entries);
