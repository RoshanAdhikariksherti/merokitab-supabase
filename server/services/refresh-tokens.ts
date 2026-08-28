/**
 * @module refresh-tokens
 * JWT token refresh mechanism: short-lived access tokens + long-lived refresh tokens.
 * Refresh tokens are stored in the database and support rotation & revocation.
 */
import jwt from "jsonwebtoken";
import { v4 as uuidv4 } from "uuid";
import { db } from "../database";
import { buildHashedToken, createSecureToken } from "../routes/helpers";
import { JWT_SECRET } from "../routes/middleware";
import logger from "../utils/logger";

const ACCESS_TOKEN_EXPIRY = "15m";
const REFRESH_TOKEN_EXPIRY_DAYS = 30;
const REFRESH_TOKEN_EXPIRY_MS = REFRESH_TOKEN_EXPIRY_DAYS * 24 * 60 * 60 * 1000;

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  accessTokenExpiresIn: number; // seconds
  refreshTokenExpiresIn: number; // seconds
}

/**
 * Create a new access + refresh token pair for a user.
 * The refresh token is stored hashed in the database.
 */
export async function createTokenPair(userId: string, knownTokenVersion?: number): Promise<TokenPair> {
  const tokenVersion = typeof knownTokenVersion === "number"
    ? knownTokenVersion
    : ((await db.prepare("SELECT token_version FROM users WHERE id = ?").get(userId))?.token_version || 0);
  const accessToken = jwt.sign({ userId, tokenVersion }, JWT_SECRET, { expiresIn: ACCESS_TOKEN_EXPIRY });
  const refreshToken = createSecureToken(48);
  const refreshTokenHash = buildHashedToken(refreshToken);
  const expiresAt = new Date(Date.now() + REFRESH_TOKEN_EXPIRY_MS).toISOString();

  await db.prepare(`
    INSERT INTO refresh_tokens (id, user_id, token_hash, expires_at, created_at)
    VALUES (?, ?, ?, ?, NOW())
  `).run(uuidv4(), userId, refreshTokenHash, expiresAt);

  return {
    accessToken,
    refreshToken,
    accessTokenExpiresIn: 900, // 15 minutes
    refreshTokenExpiresIn: REFRESH_TOKEN_EXPIRY_DAYS * 24 * 60 * 60,
  };
}

/**
 * Refresh an access token using a valid refresh token.
 * Implements token rotation: old refresh token is consumed, new pair is issued.
 * @returns New token pair or null if the refresh token is invalid/expired.
 */
export async function refreshAccessToken(refreshToken: string): Promise<TokenPair | null> {
  const tokenHash = buildHashedToken(refreshToken);

  const tokenRecord = await db.prepare(`
    SELECT id, user_id, expires_at, revoked_at
    FROM refresh_tokens
    WHERE token_hash = ?
    ORDER BY created_at DESC
    LIMIT 1
  `).get(tokenHash);

  if (!tokenRecord) {
    logger.warn("Refresh token not found");
    return null;
  }

  if (tokenRecord.revoked_at) {
    // Token reuse detected — potential token theft. Revoke all tokens for this user.
    // Do not log userId (PII) — log only event type
    logger.warn("Refresh token reuse detected, revoking all tokens for user", { userId: "[REDACTED]" });
    await db.prepare("UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = ? AND revoked_at IS NULL").run(tokenRecord.user_id);
    return null;
  }

  if (Date.parse(tokenRecord.expires_at) <= Date.now()) {
    logger.debug("Refresh token expired");
    return null;
  }

  // Rotate: revoke old token, issue new pair
  await db.prepare("UPDATE refresh_tokens SET revoked_at = NOW() WHERE id = ?").run(tokenRecord.id);

  return createTokenPair(tokenRecord.user_id);
}

/**
 * Revoke a specific refresh token (e.g. on logout).
 */
export async function revokeRefreshToken(refreshToken: string): Promise<void> {
  const tokenHash = buildHashedToken(refreshToken);
  await db.prepare("UPDATE refresh_tokens SET revoked_at = NOW() WHERE token_hash = ? AND revoked_at IS NULL").run(tokenHash);
}

/**
 * Revoke all refresh tokens for a user (e.g. on password change).
 */
export async function revokeAllUserRefreshTokens(userId: string): Promise<void> {
  await db.prepare("UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = ? AND revoked_at IS NULL").run(userId);
}

/**
 * Clean up expired and revoked refresh tokens older than 60 days.
 */
export async function cleanupExpiredRefreshTokens(): Promise<number> {
  const result = await db.prepare(`
    DELETE FROM refresh_tokens
    WHERE expires_at < NOW() - INTERVAL '60 days'
       OR revoked_at < NOW() - INTERVAL '60 days'
  `).run();
  return result.changes;
}
