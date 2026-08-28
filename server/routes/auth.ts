/**
 * @module routes/auth
 * Authentication routes: signup, login, social login, email verification,
 * password reset, 2FA, avatar, account deletion, privacy export.
 *
 * @route POST /api/auth/signup
 * @route POST /api/auth/verify-email
 * @route POST /api/auth/resend-verification
 * @route POST /api/auth/login
 * @route POST /api/auth/forgot-password
 * @route POST /api/auth/reset-password
 * @route POST /api/auth/social
 * @route GET  /api/auth/google-proxy
 * @route GET  /api/auth/google-oauth-url
 * @route GET  /oauthredirect
 * @route GET  /api/auth/me
 * @route PUT  /api/auth/profile
 * @route PUT  /api/auth/password
 * @route POST /api/auth/2fa/enable
 * @route POST /api/auth/2fa/disable
 * @route POST /api/auth/avatar
 * @route DELETE /api/auth/account
 * @route GET  /api/privacy/export
 * @route POST /api/privacy/delete
 * @route POST /api/auth/refresh
 * @route POST /api/auth/logout
 */
import type { Express } from "express";
import bcrypt from "bcryptjs";
import { v4 as uuidv4 } from "uuid";
import { db } from "../database";
import { verifySocialIdentity } from "../services/social-auth";
import {
  createTokenPair,
  refreshAccessToken,
  revokeRefreshToken,
  revokeAllUserRefreshTokens,
} from "../services/refresh-tokens";
import { authMiddleware, optionalAuth, IS_PRODUCTION, cacheMiddleware } from "./middleware";
import { deleteCache, deleteCachePattern } from "../redis";
import { encryptField, decryptField } from "../utils/encryption";
import { escapeHtml } from "../utils/sanitize";
import {
  parseBody,
  buildHashedToken,
  createNumericCode,
  createSecureToken,
  addMinutes,
  boolFromUnknown,
  getSellerLevel,
  detectImageFormat,
  compressAndSaveImage,
  anonymizeUserData,
  imageUpload,
  validateFilesBuffer,
  ALLOWED_IMAGE_MIME_TYPES,
  sendPasswordResetEmail,
  sendEmailVerificationEmail,
} from "./helpers";
import {
  signupSchema,
  loginSchema,
  socialLoginSchema,
  updateProfileSchema,
  updatePasswordSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  verifyEmailSchema,
  deleteAccountSchema,
  toggleTwoFactorSchema,
  refreshTokenSchema,
} from "./schemas";
import t from "../i18n";
import logger from "../utils/logger";

const ENABLE_SOCIAL_AUTH_TIMING_LOGS = process.env.SOCIAL_AUTH_TIMING_LOGS === "true";

/** Encode a value as a JS string literal that is safe inside a <script> block. */
function toSafeJsString(value: string): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003C")
    .replace(/>/g, "\\u003E")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

function nowMs() {
  return Number(process.hrtime.bigint()) / 1_000_000;
}

export function registerAuthRoutes(app: Express) {
  /** @route POST /api/auth/signup — Register a new account with email verification */
  app.post("/api/auth/signup", async (req, res) => {
    const input = parseBody(signupSchema, req.body, res);
    if (!input) return;

    try {
      const existing = await db.prepare("SELECT id FROM users WHERE email = ?").get(input.email);
      if (existing) return res.status(400).json({ error: t("auth.email_exists") });
      const hashedPassword = bcrypt.hashSync(input.password, 12);
      const userId = `MK-${new Date().getFullYear()}-${Math.floor(1e4 + Math.random() * 9e4)}`;
      const verificationToken = createNumericCode(6);
      await db.prepare("UPDATE pending_signups SET used_at = NOW(), updated_at = NOW() WHERE email = ? AND used_at IS NULL").run(input.email);
      await db.prepare(`
        INSERT INTO pending_signups (id, email, name, password_hash, reserved_user_id, token_hash, expires_at, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, NOW(), NOW())
      `).run(uuidv4(), input.email, input.name, hashedPassword, userId, buildHashedToken(verificationToken), addMinutes(60 * 24));

      void sendEmailVerificationEmail({
        email: input.email,
        verificationToken: verificationToken,
        verificationCode: verificationToken,
      }).catch((err) => logger.error("Signup email background error", { error: err instanceof Error ? err.message : err }));

      const exposeDevToken = !IS_PRODUCTION && process.env.EXPOSE_DEV_TOKENS === "true";
      return res.status(201).json({
        user: { id: "", user_id: userId, name: input.name, email: input.email, email_verified: 0 },
        verificationRequired: true,
        ...(exposeDevToken ? { devEmailVerificationToken: verificationToken, devEmailVerificationCode: verificationToken } : {}),
      });
    } catch (e: any) {
      const correlationId = (req as any).correlationId || uuidv4();
      logger.error("Signup verify error", { error: e.message, correlationId, stack: e.stack });
      return res.status(500).json({ error: t("auth.signup_failed"), correlationId });
    }
  });

  /** @route POST /api/auth/verify-email — Verify email with 6-digit code */
  app.post("/api/auth/verify-email", async (req, res) => {
    const input = parseBody(verifyEmailSchema, req.body, res);
    if (!input) return;
    const tokenHash = buildHashedToken(input.token);
    const pendingRecord = await db.prepare(`
      SELECT id, email, name, password_hash, reserved_user_id, expires_at, used_at
      FROM pending_signups
      WHERE token_hash = ?
      ORDER BY created_at DESC
      LIMIT 1
    `).get(tokenHash);
    if (pendingRecord) {
      if (pendingRecord.used_at) return res.status(400).json({ error: t("auth.verification_used") });
      if (Date.parse(pendingRecord.expires_at) <= Date.now()) {
        return res.status(400).json({ error: t("auth.verification_expired") });
      }
      const existingByEmail = await db.prepare("SELECT id FROM users WHERE email = ?").get(pendingRecord.email);
      if (existingByEmail) {
        await db.prepare("UPDATE pending_signups SET used_at = NOW(), updated_at = NOW() WHERE id = ?").run(pendingRecord.id);
        return res.status(400).json({ error: t("auth.email_exists") });
      }
      const newUserId = uuidv4();
      await db.transaction(async () => {
        await db.prepare(`
          INSERT INTO users (id, user_id, email, password, name, email_verified, email_verified_at)
          VALUES (?, ?, ?, ?, ?, 1, NOW())
        `).run(newUserId, pendingRecord.reserved_user_id, pendingRecord.email, pendingRecord.password_hash, pendingRecord.name);
        await db.prepare(`
          INSERT INTO notifications (id, user_id, icon, title, message, type)
          VALUES (?, ?, '\u{1F389}', 'Welcome to Mero Kitab!', 'Start buying and selling books today!', 'general')
        `).run(uuidv4(), newUserId);
        await db.prepare("UPDATE pending_signups SET used_at = NOW(), updated_at = NOW() WHERE id = ?").run(pendingRecord.id);
        await db.prepare("UPDATE pending_signups SET used_at = NOW(), updated_at = NOW() WHERE email = ? AND used_at IS NULL").run(pendingRecord.email);
      })();
      return res.json({ message: t("auth.verification_success") });
    }
    const tokenRecord = await db.prepare(`
      SELECT t.id, t.user_id, t.expires_at, t.used_at, u.email_verified
      FROM email_verification_tokens t
      JOIN users u ON u.id = t.user_id
      WHERE t.token_hash = ?
      ORDER BY t.created_at DESC
      LIMIT 1
    `).get(tokenHash);
    if (!tokenRecord) return res.status(400).json({ error: t("auth.verification_invalid") });
    if (boolFromUnknown(tokenRecord.email_verified)) return res.json({ message: t("auth.verification_already") });
    if (tokenRecord.used_at) return res.status(400).json({ error: t("auth.verification_used") });
    if (Date.parse(tokenRecord.expires_at) <= Date.now()) {
      return res.status(400).json({ error: t("auth.verification_expired") });
    }
    await db.transaction(async () => {
      await db.prepare(`
        UPDATE users SET email_verified = 1, email_verified_at = NOW(), updated_at = NOW() WHERE id = ?
      `).run(tokenRecord.user_id);
      await db.prepare("UPDATE email_verification_tokens SET used_at = NOW() WHERE id = ?").run(tokenRecord.id);
      await db.prepare("UPDATE email_verification_tokens SET used_at = NOW() WHERE user_id = ? AND used_at IS NULL").run(tokenRecord.user_id);
    })();
    return res.json({ message: t("auth.verification_success") });
  });

  /** @route POST /api/auth/resend-verification — Resend email verification code */
  app.post("/api/auth/resend-verification", async (req, res) => {
    const input = parseBody(forgotPasswordSchema, req.body, res);
    if (!input) return;
    const user = await db.prepare("SELECT id, email_verified FROM users WHERE email = ?").get(input.email);
    if (user && boolFromUnknown(user.email_verified)) {
      return res.json({ message: t("auth.verification_queued") });
    }
    const verificationToken = createNumericCode(6);
    if (user) {
      await db.prepare(`
        INSERT INTO email_verification_tokens (id, user_id, token_hash, expires_at, created_at)
        VALUES (?, ?, ?, ?, NOW())
      `).run(uuidv4(), user.id, buildHashedToken(verificationToken), addMinutes(60 * 24));
    } else {
      const pending = await db.prepare(`
        SELECT id, email, name, password_hash, reserved_user_id
        FROM pending_signups WHERE email = ? AND used_at IS NULL ORDER BY created_at DESC LIMIT 1
      `).get(input.email);
      if (!pending) {
        return res.json({ message: t("auth.verification_queued") });
      }
      await db.prepare("UPDATE pending_signups SET used_at = NOW(), updated_at = NOW() WHERE email = ? AND used_at IS NULL").run(input.email);
      await db.prepare(`
        INSERT INTO pending_signups (id, email, name, password_hash, reserved_user_id, token_hash, expires_at, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, NOW(), NOW())
      `).run(uuidv4(), pending.email, pending.name, pending.password_hash, pending.reserved_user_id, buildHashedToken(verificationToken), addMinutes(60 * 24));
    }
    void sendEmailVerificationEmail({
      email: user ? user.email : input.email,
      verificationToken,
      verificationCode: verificationToken,
    }).catch((err) => logger.error("Resend verification email error", { error: err instanceof Error ? err.message : err }));

    const exposeDevToken = !IS_PRODUCTION && process.env.EXPOSE_DEV_TOKENS === "true";
    return res.json({
      message: t("auth.verification_queued"),
      ...(exposeDevToken ? { devEmailVerificationToken: verificationToken, devEmailVerificationCode: verificationToken } : {}),
    });
  });

  /** @route POST /api/auth/login — Authenticate with email/password, optional 2FA */
  app.post("/api/auth/login", async (req, res) => {
    const input = parseBody(loginSchema, req.body, res);
    if (!input) return;

    try {
      const user = await db.prepare("SELECT * FROM users WHERE email = ?").get(input.email);
      if (!user) return res.status(401).json({ error: t("auth.invalid_credentials") });
      const valid = bcrypt.compareSync(input.password, user.password);
      if (!valid) return res.status(401).json({ error: t("auth.invalid_credentials") });
      if (!boolFromUnknown(user.email_verified)) {
        return res.status(403).json({ error: t("auth.email_not_verified") });
      }
      if (user.two_factor_enabled) {
        const submittedCode = input.twoFactorCode?.trim() || "";
        if (!submittedCode) {
          const oneTimeCode = createNumericCode(6);
          await db.prepare(`
            INSERT INTO two_factor_codes (id, user_id, code_hash, purpose, expires_at, used_at, created_at)
            VALUES (?, ?, ?, 'login', ?, NULL, NOW())
          `).run(uuidv4(), user.id, buildHashedToken(oneTimeCode), addMinutes(10));
          const exposeDevToken = !IS_PRODUCTION && process.env.EXPOSE_DEV_TOKENS === "true";
          return res.status(202).json({
            requiresTwoFactor: true,
            message: t("auth.2fa_required"),
            ...(exposeDevToken ? { devTwoFactorCode: oneTimeCode } : {}),
          });
        }
        const challenge = await db.prepare(`
          SELECT id, code_hash, expires_at, used_at
          FROM two_factor_codes WHERE user_id = ? AND purpose = 'login' ORDER BY created_at DESC LIMIT 1
        `).get(user.id);
        if (!challenge || challenge.used_at) {
          return res.status(401).json({ error: t("auth.2fa_invalid") });
        }
        if (Date.parse(challenge.expires_at) <= Date.now()) {
          return res.status(401).json({ error: t("auth.2fa_expired") });
        }
        if (buildHashedToken(submittedCode) !== challenge.code_hash) {
          return res.status(401).json({ error: t("auth.2fa_invalid") });
        }
        await db.prepare("UPDATE two_factor_codes SET used_at = NOW() WHERE id = ?").run(challenge.id);
      }

      // Issue short-lived access token + refresh token pair
      const tokenPair = await createTokenPair(user.id, Number(user.token_version || 0));
      return res.json({
        token: tokenPair.accessToken,
        refreshToken: tokenPair.refreshToken,
        accessTokenExpiresIn: tokenPair.accessTokenExpiresIn,
        refreshTokenExpiresIn: tokenPair.refreshTokenExpiresIn,
        user: {
          id: user.id,
          user_id: user.user_id,
          name: user.name,
          email: user.email,
          phone: user.phone,
          address: user.address,
          avatar_url: user.avatar_url,
          bio: user.bio,
          seller_level: user.seller_level,
          total_sold: user.total_sold,
          total_bought: user.total_bought,
          rating: user.rating,
          review_count: user.review_count,
          is_verified: user.is_verified,
          is_admin: user.is_admin,
          role: user.role || "user",
          email_verified: user.email_verified,
          two_factor_enabled: user.two_factor_enabled,
          theme: user.theme,
          language: user.language,
        },
      });
    } catch (e: any) {
      const correlationId = (req as any).correlationId || uuidv4();
      logger.error("Login error", { error: e instanceof Error ? e.message : String(e), correlationId, stack: (e as Error).stack });
      return res.status(500).json({ error: t("general.server_error"), correlationId });
    }
  });

  /** @route POST /api/auth/refresh — Exchange a refresh token for a new access/refresh pair */
  app.post("/api/auth/refresh", async (req, res) => {
    const input = parseBody(refreshTokenSchema, req.body, res);
    if (!input) return;
    const tokenPair = await refreshAccessToken(input.refreshToken);
    if (!tokenPair) {
      return res.status(401).json({ error: t("auth.refresh_invalid") });
    }
    return res.json({
      token: tokenPair.accessToken,
      refreshToken: tokenPair.refreshToken,
      accessTokenExpiresIn: tokenPair.accessTokenExpiresIn,
      refreshTokenExpiresIn: tokenPair.refreshTokenExpiresIn,
    });
  });

  /** @route POST /api/auth/logout — Revoke the current refresh token */
  app.post("/api/auth/logout", async (req, res) => {
    const { refreshToken } = req.body || {};
    if (refreshToken && typeof refreshToken === "string") {
      await revokeRefreshToken(refreshToken);
    }
    return res.json({ message: t("auth.logged_out") });
  });

  /** @route POST /api/auth/forgot-password — Request a password reset code */
  app.post("/api/auth/forgot-password", async (req, res) => {
    const input = parseBody(forgotPasswordSchema, req.body, res);
    if (!input) return;
    const user = await db.prepare("SELECT id, email FROM users WHERE email = ?").get(input.email);
    if (!user) {
      return res.json({ message: t("auth.password_reset_sent") });
    }
    // Secure random token (256-bit, hex 64 chars), single-use, 15-min expiry per spec
    const resetToken = createSecureToken(32);
    const resetCode = resetToken.slice(0, 6);
    await db.prepare(`
      INSERT INTO password_reset_tokens (id, user_id, token_hash, expires_at, created_at)
      VALUES (?, ?, ?, ?, NOW())
    `).run(uuidv4(), user.id, buildHashedToken(resetToken), addMinutes(15));

    void sendPasswordResetEmail({ email: user.email, resetToken, resetCode })
      .catch((err) => logger.error("Password reset email error", { error: err instanceof Error ? err.message : err }));

    const exposeDevToken = !IS_PRODUCTION && process.env.EXPOSE_DEV_TOKENS === "true";
    return res.json({
      message: t("auth.password_reset_sent"),
      ...(exposeDevToken ? { devPasswordResetToken: resetToken, devResetCode: resetCode } : {}),
    });
  });

  /** @route POST /api/auth/reset-password — Reset password using a code */
  app.post("/api/auth/reset-password", async (req, res) => {
    const input = parseBody(resetPasswordSchema, req.body, res);
    if (!input) return;
    const tokenHash = buildHashedToken(input.token);
    const tokenRecord = await db.prepare(`
      SELECT id, user_id, expires_at, used_at
      FROM password_reset_tokens WHERE token_hash = ? ORDER BY created_at DESC LIMIT 1
    `).get(tokenHash);
    if (!tokenRecord) return res.status(400).json({ error: t("auth.reset_invalid") });
    if (tokenRecord.used_at) return res.status(400).json({ error: t("auth.reset_used") });
    if (Date.parse(tokenRecord.expires_at) <= Date.now()) {
      return res.status(400).json({ error: t("auth.reset_expired") });
    }
    const hashedPassword = bcrypt.hashSync(input.newPassword, 12);
    await db.transaction(async () => {
      await db.prepare("UPDATE users SET password = ?, token_version = token_version + 1, updated_at = NOW() WHERE id = ?").run(hashedPassword, tokenRecord.user_id);
      await db.prepare("UPDATE password_reset_tokens SET used_at = NOW() WHERE id = ?").run(tokenRecord.id);
      await db.prepare("UPDATE password_reset_tokens SET used_at = NOW() WHERE user_id = ? AND used_at IS NULL").run(tokenRecord.user_id);
    })();
    // Revoke all refresh tokens on password reset
    await revokeAllUserRefreshTokens(tokenRecord.user_id);
    return res.json({ message: t("auth.password_reset_success") });
  });

  /** @route POST /api/auth/social — Social login (Google) */
  app.post("/api/auth/social", async (req, res) => {
    const input = parseBody(socialLoginSchema, req.body, res);
    if (!input) return;
    const requestStartMs = nowMs();
    const timing: Record<string, number> = {};
    const mark = (stage: string, stageStartMs: number) => {
      timing[stage] = Number((nowMs() - stageStartMs).toFixed(2));
    };
    try {
      const verifyStartMs = nowMs();
      const verifiedProfile = await verifySocialIdentity({
        provider: input.provider,
        idToken: input.idToken || void 0,
        accessToken: input.accessToken || void 0,
        email: input.email || void 0,
        name: input.name || void 0,
      });
      mark("verify_social_identity_ms", verifyStartMs);

      const lookupSocialStartMs = nowMs();
      let user = await db.prepare(`
        SELECT u.* FROM social_accounts s JOIN users u ON u.id = s.user_id
        WHERE s.provider = ? AND s.provider_user_id = ?
      `).get(input.provider, verifiedProfile.providerUserId);
      mark("lookup_by_social_account_ms", lookupSocialStartMs);
      if (!user) {
        const lookupEmailStartMs = nowMs();
        user = await db.prepare("SELECT * FROM users WHERE email = ?").get(verifiedProfile.email);
        mark("lookup_by_email_ms", lookupEmailStartMs);
      }
      if (!user) {
        const createUserStartMs = nowMs();
        const userId = `MK-${new Date().getFullYear()}-${Math.floor(1e4 + Math.random() * 9e4)}`;
        const id = uuidv4();
        const hashedPassword = await bcrypt.hash(uuidv4(), 12);
        await db.prepare(`
          INSERT INTO users (id, user_id, email, password, name, auth_provider, avatar_url, email_verified, email_verified_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, 1, NOW())
        `).run(id, userId, verifiedProfile.email, hashedPassword, verifiedProfile.name || verifiedProfile.email.split("@")[0], input.provider, verifiedProfile.avatarUrl || "");
        user = await db.prepare("SELECT * FROM users WHERE id = ?").get(id);
        mark("create_user_ms", createUserStartMs);
      } else {
        const updateUserStartMs = nowMs();
        await db.prepare(`
          UPDATE users SET auth_provider = ?, email_verified = 1,
            email_verified_at = COALESCE(email_verified_at, NOW()),
            avatar_url = CASE WHEN (avatar_url IS NULL OR avatar_url = '') AND ? != '' THEN ? ELSE avatar_url END,
            updated_at = NOW() WHERE id = ?
        `).run(input.provider, verifiedProfile.avatarUrl || "", verifiedProfile.avatarUrl || "", user.id);
        mark("update_existing_user_ms", updateUserStartMs);
      }
      const upsertSocialStartMs = nowMs();
      await db.prepare(`
        INSERT INTO social_accounts (id, user_id, provider, provider_user_id, provider_email, updated_at)
        VALUES (?, ?, ?, ?, ?, NOW()) ON CONFLICT DO NOTHING
      `).run(uuidv4(), user.id, input.provider, verifiedProfile.providerUserId, verifiedProfile.email);
      mark("upsert_social_account_ms", upsertSocialStartMs);
      // Invalidate the profile cache so the updated social info is visible immediately
      void deleteCachePattern(`cache:/api/auth/me*`);
      // Issue token pair for social login
      const tokenStartMs = nowMs();
      const tokenPair = await createTokenPair(user.id, Number(user.token_version || 0));
      mark("token_issue_ms", tokenStartMs);

      if (ENABLE_SOCIAL_AUTH_TIMING_LOGS) {
        logger.info("auth_social_route_timing", {
          provider: input.provider,
          user_id: "[REDACTED]",
          total_ms: Number((nowMs() - requestStartMs).toFixed(2)),
          ...timing,
        });
      }
      return res.json({
        token: tokenPair.accessToken,
        refreshToken: tokenPair.refreshToken,
        accessTokenExpiresIn: tokenPair.accessTokenExpiresIn,
        refreshTokenExpiresIn: tokenPair.refreshTokenExpiresIn,
        user: {
          id: user.id,
          user_id: user.user_id,
          name: user.name,
          email: user.email,
          avatar_url: user.avatar_url,
          email_verified: user.email_verified,
        },
        social: { provider: input.provider, verified: verifiedProfile.verified },
      });
    } catch (e: any) {
      if (ENABLE_SOCIAL_AUTH_TIMING_LOGS) {
        logger.warn("auth_social_route_timing_failed", {
          provider: input.provider,
          total_ms: Number((nowMs() - requestStartMs).toFixed(2)),
          ...timing,
          error: e?.message || "social auth failed",
        });
      }
      const correlationId = (req as any).correlationId || uuidv4();
      logger.error("Social auth error", { error: e instanceof Error ? e.message : String(e), correlationId, stack: (e as Error).stack });
      return res.status(500).json({ error: t("auth.social_failed"), correlationId });
    }
  });

  /** @route GET /api/auth/google-proxy — Proxy Google OAuth requests to bypass geographic blocks */
  app.get("/api/auth/google-proxy", async (req, res) => {
    const { url } = req.query;
    if (!url || typeof url !== "string") {
      return res.status(400).json({ error: "Missing url parameter" });
    }
    const allowedHosts = ["oauth2.googleapis.com", "www.googleapis.com", "accounts.google.com"];
    try {
      const parsedUrl = new URL(url);
      if (!allowedHosts.includes(parsedUrl.hostname)) {
        return res.status(400).json({ error: "Invalid proxy target" });
      }
    } catch {
      return res.status(400).json({ error: "Invalid URL" });
    }
    try {
      const proxyUrl = process.env.AUTH_PROXY_URL?.trim();
      const fetchOptions: RequestInit = {
        headers: { "User-Agent": "MeroKitab/1.0", Accept: "application/json" },
      };
      let fetchUrl = url;
      if (proxyUrl) {
        fetchUrl = `${proxyUrl}${url.startsWith("?") ? "" : "?"}${url}`;
      }
      const response = await fetch(fetchUrl, fetchOptions);
      const data = await response.json();
      res.status(response.status).json(data);
    } catch (error) {
      logger.error("GoogleProxy request failed", { error: error instanceof Error ? error.message : error });
      res.status(500).json({ error: "Proxy request failed" });
    }
  });

  /** @route GET /api/auth/google-oauth-url — Get Google OAuth initiation URL */
  app.get("/api/auth/google-oauth-url", async (_req, res) => {
    const clientId = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
    const redirectUri = IS_PRODUCTION && process.env.EXPO_PUBLIC_API_URL
      ? `${process.env.EXPO_PUBLIC_API_URL.replace(/\/+$/, "")}/oauthredirect`
      : "https://merokitab.onrender.com/oauthredirect";
    if (!clientId) {
      return res.status(500).json({ error: t("auth.google_not_configured") });
    }
    const scopes = encodeURIComponent("openid profile email");
    const authUrl = `https://accounts.google.com/o/oauth2/v2/auth?client_id=${clientId}&redirect_uri=${encodeURIComponent(redirectUri)}&response_type=code&scope=${scopes}&access_type=offline&prompt=consent`;
    res.json({ authUrl, redirectUri });
  });

  /** @route GET /oauthredirect — Proxy callback page for Google OAuth deep linking */
  app.get("/oauthredirect", (req, res) => {
    const queryStr = req.url.split("?")[1] || "";
    const params = new URLSearchParams(queryStr);
    const state = params.get("state") || "";
    let deepLink = `merokitab://oauthredirect?${queryStr}`;
    let expoGoLink = `exp://127.0.0.1:19000/--/oauthredirect?${queryStr}`;
    if (state.startsWith("exp://") || state.startsWith("merokitab://")) {
      const uriBase = state.split("?")[0];
      const existingParams = state.includes("?") ? state.split("?")[1] : "";
      const combinedParams = [existingParams, queryStr].filter(Boolean).join("&");
      deepLink = `${uriBase}${combinedParams ? "?" + combinedParams : ""}`;
      if (state.startsWith("exp://")) expoGoLink = deepLink;
    }
    // Query params and state are attacker-controllable; escape every reflection:
    // HTML-escape for attribute contexts, JS-safe string encoding for <script>.
    const safeDeepLinkAttr = escapeHtml(deepLink);
    const safeExpoGoLinkAttr = escapeHtml(expoGoLink);
    const safeDeepLinkJs = toSafeJsString(deepLink);
    const safeExpoGoLinkJs = toSafeJsString(expoGoLink);
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'");
    res.send(`
      <!DOCTYPE html>
      <html>
      <head>
        <title>Authenticating...</title>
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <style>
          body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; display: flex; flex-direction: column; align-items: center; justify-content: center; height: 100vh; margin: 0; background: #fafafa; }
          .container { text-align: center; padding: 20px; background: white; border-radius: 12px; box-shadow: 0 4px 12px rgba(0,0,0,0.1); max-width: 400px; width: 90%; }
          .spinner { border: 4px solid rgba(0,0,0,0.1); width: 36px; height: 36px; border-radius: 50%; border-left-color: #2563eb; animation: spin 1s linear infinite; margin: 0 auto 20px auto; }
          @keyframes spin { 0% { transform: rotate(0deg); } 100% { transform: rotate(360deg); } }
          h2 { margin: 0 0 10px 0; color: #111827; }
          p { color: #4B5563; margin-bottom: 20px; }
          a.btn { display: inline-block; background: #2563eb; color: white; padding: 10px 20px; text-decoration: none; border-radius: 6px; font-weight: 500; font-size: 14px; margin: 5px; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="spinner"></div>
          <h2>Sign In Successful!</h2>
          <p>Redirecting back to the app...</p>
          <div id="fallback" style="display: none; margin-top: 15px;">
            <p style="font-size: 13px; color: #6b7280;">If you are not redirected automatically, click below.</p>
            <a href="${safeDeepLinkAttr}" class="btn">Open MeroKitab App</a>
            <br/>
            <a href="${safeExpoGoLinkAttr}" class="btn" style="background:#000;">Open in Expo Go</a>
          </div>
        </div>
        <script>
          if (window.opener && window.opener !== window) {
            window.opener.postMessage(window.location.search, '*');
            setTimeout(() => window.close(), 1500);
          } else {
            window.location.href = ${safeDeepLinkJs};
            setTimeout(() => {
              window.location.href = ${safeExpoGoLinkJs};
              document.getElementById('fallback').style.display = 'block';
            }, 2000);
          }
        </script>
      </body>
      </html>
    `);
  });

  /** @route GET /api/auth/me — Get current user profile */
  app.get("/api/auth/me", authMiddleware, cacheMiddleware(3600), async (req, res) => {
    const user = await db.prepare("SELECT * FROM users WHERE id = ?").get(req.userId);
    if (!user) return res.status(404).json({ error: t("auth.user_not_found") });
    const levelInfo = getSellerLevel(user.total_sold);
    const badges = await db.prepare("SELECT * FROM badges WHERE user_id = ?").all(user.id);
    // Field-level filtering: only return fields the client needs; never leak password hash, token_version, push_token, wallet internals
    const filteredUser = {
      id: user.id,
      user_id: user.user_id,
      name: user.name,
      email: user.email,
      phone: user.phone ? decryptField(user.phone) : null,
      address: user.address ? decryptField(user.address) : null,
      location_name: user.location_name ? decryptField(user.location_name) : null,
      latitude: user.latitude,
      longitude: user.longitude,
      bio: user.bio,
      avatar_url: user.avatar_url,
      instagram_url: user.instagram_url,
      seller_level: user.seller_level,
      total_sold: user.total_sold,
      total_bought: user.total_bought,
      rating: user.rating,
      review_count: user.review_count,
      is_verified: user.is_verified,
      is_admin: user.is_admin,
      role: user.role || "user",
      email_verified: user.email_verified,
      two_factor_enabled: user.two_factor_enabled,
      theme: user.theme,
      language: user.language,
      auth_provider: user.auth_provider,
      created_at: user.created_at,
    };
    res.json({ ...filteredUser, levelInfo, badges });
  });

  /** @route PUT /api/auth/profile — Update user profile fields */
  app.put("/api/auth/profile", authMiddleware, async (req, res) => {
    const input = parseBody(updateProfileSchema, req.body, res);
    if (!input) return;
    const { name, phone, address, bio, instagram_url, language, theme } = input;
    const encryptedPhone = phone ? encryptField(phone) : null;
    const encryptedAddress = address ? encryptField(address) : null;
    const encryptedLocationName = address ? encryptField(address) : null; // location_name is set to address value
    await db.prepare(`
      UPDATE users SET name = COALESCE(?, name), phone = COALESCE(?, phone), address = COALESCE(?, address),
        location_name = CASE WHEN NULLIF(?, '') IS NOT NULL THEN ? ELSE location_name END,
        bio = COALESCE(?, bio), instagram_url = COALESCE(?, instagram_url),
        language = COALESCE(?, language), theme = COALESCE(?, theme), updated_at = NOW()
      WHERE id = ?
    `).run(name, encryptedPhone, encryptedAddress, address, encryptedLocationName, bio, instagram_url, language, theme, req.userId);
    const user = await db.prepare("SELECT * FROM users WHERE id = ?").get(req.userId);
    // Return only whitelisted fields (same filter as GET /me)
    const filteredUser = {
      id: user.id,
      user_id: user.user_id,
      name: user.name,
      email: user.email,
      phone: user.phone ? decryptField(user.phone) : null,
      address: user.address ? decryptField(user.address) : null,
      location_name: user.location_name ? decryptField(user.location_name) : null,
      latitude: user.latitude,
      longitude: user.longitude,
      bio: user.bio,
      avatar_url: user.avatar_url,
      instagram_url: user.instagram_url,
      seller_level: user.seller_level,
      total_sold: user.total_sold,
      total_bought: user.total_bought,
      rating: user.rating,
      review_count: user.review_count,
      is_verified: user.is_verified,
      is_admin: user.is_admin,
      role: user.role || "user",
      email_verified: user.email_verified,
      two_factor_enabled: user.two_factor_enabled,
      theme: user.theme,
      language: user.language,
      auth_provider: user.auth_provider,
      created_at: user.created_at,
    };
    void deleteCache(`cache:/api/auth/me:${req.userId}`);
    res.json(filteredUser);
  });

  /** @route PUT /api/auth/password — Change password (requires old password) */
  app.put("/api/auth/password", authMiddleware, async (req, res) => {
    const input = parseBody(updatePasswordSchema, req.body, res);
    if (!input) return;
    const user = await db.prepare("SELECT password FROM users WHERE id = ?").get(req.userId);
    if (!bcrypt.compareSync(input.oldPassword, user.password)) return res.status(400).json({ error: t("auth.password_incorrect") });
    const hashed = bcrypt.hashSync(input.newPassword, 12);
    await db.prepare("UPDATE users SET password = ?, token_version = token_version + 1, updated_at = NOW() WHERE id = ?").run(hashed, req.userId);
    await db.prepare("UPDATE password_reset_tokens SET used_at = NOW() WHERE user_id = ? AND used_at IS NULL").run(req.userId);
    // Revoke all refresh tokens on password change
    await revokeAllUserRefreshTokens(req.userId!);
    void deleteCache(`cache:/api/auth/me:${req.userId}`);
    res.json({ message: t("auth.password_updated") });
  });

  /** @route POST /api/auth/2fa/enable — Enable two-factor authentication */
  app.post("/api/auth/2fa/enable", authMiddleware, async (req, res) => {
    const input = parseBody(toggleTwoFactorSchema, req.body, res);
    if (!input) return;
    const user = await db.prepare("SELECT password FROM users WHERE id = ?").get(req.userId);
    if (!user) return res.status(404).json({ error: t("auth.user_not_found") });
    if (!bcrypt.compareSync(input.password, user.password)) {
      return res.status(400).json({ error: t("auth.password_invalid") });
    }
    await db.prepare("UPDATE users SET two_factor_enabled = 1, updated_at = NOW() WHERE id = ?").run(req.userId);
    return res.json({ message: t("auth.2fa_enabled") });
  });

  /** @route POST /api/auth/2fa/disable — Disable two-factor authentication */
  app.post("/api/auth/2fa/disable", authMiddleware, async (req, res) => {
    const input = parseBody(toggleTwoFactorSchema, req.body, res);
    if (!input) return;
    const user = await db.prepare("SELECT password FROM users WHERE id = ?").get(req.userId);
    if (!user) return res.status(404).json({ error: t("auth.user_not_found") });
    if (!bcrypt.compareSync(input.password, user.password)) {
      return res.status(400).json({ error: t("auth.password_invalid") });
    }
    await db.prepare("UPDATE users SET two_factor_enabled = 0, updated_at = NOW() WHERE id = ?").run(req.userId);
    await db.prepare("UPDATE two_factor_codes SET used_at = NOW() WHERE user_id = ? AND used_at IS NULL").run(req.userId);
    return res.json({ message: t("auth.2fa_disabled") });
  });

  /** @route POST /api/auth/avatar — Upload a new avatar image */
  app.post("/api/auth/avatar", authMiddleware, imageUpload.single("avatar"), validateFilesBuffer(ALLOWED_IMAGE_MIME_TYPES), async (req, res) => {
    if (!req.file) return res.status(400).json({ error: t("books.no_file") });
    if (!detectImageFormat(req.file.buffer)) {
      return res.status(400).json({ error: t("books.image_invalid") });
    }
    try {
      const user = await db.prepare("SELECT avatar_updated_at FROM users WHERE id = ?").get(req.userId);
      if (user.avatar_updated_at) {
        const lastUpdate = new Date(user.avatar_updated_at);
        const daysSince = (Date.now() - lastUpdate.getTime()) / (1e3 * 60 * 60 * 24);
        if (daysSince < 60) {
          const remainingDays = Math.ceil(60 - daysSince);
          return res.status(400).json({ error: t("auth.avatar_cooldown", { days: remainingDays }) });
        }
      }
      const filename = `avatar-${req.userId}-${Date.now()}.jpg`;
      const result = await compressAndSaveImage(req.file.buffer, "avatars", filename);
      await db.prepare("UPDATE users SET avatar_url = ?, avatar_updated_at = NOW(), updated_at = NOW() WHERE id = ?").run(result.path, req.userId);
      void deleteCache(`cache:/api/auth/me:${req.userId}`);
      return res.json({
        avatar_url: result.path,
        originalSize: result.originalSize,
        compressedSize: result.compressedSize,
        message: t("auth.avatar_updated"),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to process avatar image";
      const status = /image|invalid|dimension|signature/i.test(message) ? 400 : 500;
      const correlationId = (req as any).correlationId || uuidv4();
      if (status >= 500) {
        logger.error("Avatar upload failed", { error: message, correlationId, stack: (error as Error).stack });
        return res.status(status).json({ error: "Internal Server Error", correlationId });
      }
      return res.status(status).json({ error: message });
    }
  });

  /** @route DELETE /api/auth/account — Anonymize and delete user account */
  app.delete("/api/auth/account", authMiddleware, async (req, res) => {
    const input = parseBody(deleteAccountSchema, req.body, res);
    if (!input) return;
    const user = await db.prepare("SELECT password FROM users WHERE id = ?").get(req.userId);
    if (!user) return res.status(404).json({ error: t("auth.user_not_found") });
    if (!bcrypt.compareSync(input.password, user.password)) {
      return res.status(400).json({ error: t("auth.password_invalid") });
    }
    await anonymizeUserData(req.userId!);
    res.json({ message: t("auth.account_deleted") });
  });

  /** @route GET /api/privacy/export — Export personal data as JSON (capped per table) */
  app.get("/api/privacy/export", authMiddleware, async (req, res) => {
    const userId = req.userId;
    const user = await db.prepare("SELECT * FROM users WHERE id = ?").get(userId);
    if (!user) return res.status(404).json({ error: t("auth.user_not_found") });
    // Whitelist profile fields — never expose password, token_version, push_token, wallet internals
    const safeProfile = {
      id: user.id,
      user_id: user.user_id,
      name: user.name,
      email: user.email,
      phone: user.phone ? decryptField(user.phone) : null,
      address: user.address ? decryptField(user.address) : null,
      location_name: user.location_name ? decryptField(user.location_name) : null,
      latitude: user.latitude,
      longitude: user.longitude,
      bio: user.bio,
      avatar_url: user.avatar_url,
      instagram_url: user.instagram_url,
      seller_level: user.seller_level,
      total_sold: user.total_sold,
      total_bought: user.total_bought,
      rating: user.rating,
      review_count: user.review_count,
      is_verified: user.is_verified,
      role: user.role || "user",
      email_verified: user.email_verified,
      theme: user.theme,
      language: user.language,
      created_at: user.created_at,
    };
    // Caps keep the response bounded; the most recent records are exported first.
    const EXPORT_LIMITS = { books: 1000, orders: 500, chats: 200, messages: 2000, transactions: 500, notifications: 500, favorites: 500, reports: 200 };
    const data = {
      profile: safeProfile,
      booksListed: await db.prepare("SELECT id, title, author, description, price, category, categories, condition, is_softcopy, status, image_url, pdf_url, created_at FROM books WHERE seller_id = ? ORDER BY created_at DESC LIMIT ?").all(userId, EXPORT_LIMITS.books),
      ordersBought: await db.prepare("SELECT id, order_number, total_amount, commission, payment_method, payment_status, created_at FROM orders WHERE buyer_id = ? ORDER BY created_at DESC LIMIT ?").all(userId, EXPORT_LIMITS.orders),
      ordersSold: await db.prepare("SELECT id, order_number, total_amount, commission, payment_method, payment_status, created_at FROM orders WHERE seller_id = ? ORDER BY created_at DESC LIMIT ?").all(userId, EXPORT_LIMITS.orders),
      chats: await db.prepare("SELECT id, participant1_id, participant2_id, book_id, last_message_at, created_at FROM chats WHERE participant1_id = ? OR participant2_id = ? ORDER BY last_message_at DESC LIMIT ?").all(userId, userId, EXPORT_LIMITS.chats),
      messages: await db.prepare("SELECT id, chat_id, sender_id, content, message_type, is_read, created_at FROM messages WHERE sender_id = ? ORDER BY created_at DESC LIMIT ?").all(userId, EXPORT_LIMITS.messages),
      transactions: await db.prepare("SELECT id, type, amount, description, status, created_at FROM transactions WHERE user_id = ? ORDER BY created_at DESC LIMIT ?").all(userId, EXPORT_LIMITS.transactions),
      notifications: await db.prepare("SELECT id, title, message, type, is_read, created_at FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT ?").all(userId, EXPORT_LIMITS.notifications),
      favorites: await db.prepare("SELECT id, book_id, created_at FROM favorites WHERE user_id = ? ORDER BY created_at DESC LIMIT ?").all(userId, EXPORT_LIMITS.favorites),
      reports: await db.prepare("SELECT id, report_type, description, status, created_at FROM reports WHERE reporter_id = ? ORDER BY created_at DESC LIMIT ?").all(userId, EXPORT_LIMITS.reports),
      exportLimits: EXPORT_LIMITS,
      generatedAt: new Date().toISOString(),
    };
    res.setHeader("Content-Disposition", `attachment; filename=merokitab-data-export-${Date.now()}.json`);
    res.json(data);
  });

  /** @route POST /api/privacy/delete — Delete all personal data */
  app.post("/api/privacy/delete", authMiddleware, async (req, res) => {
    const input = parseBody(deleteAccountSchema, req.body, res);
    if (!input) return;
    const user = await db.prepare("SELECT password FROM users WHERE id = ?").get(req.userId);
    if (!user) return res.status(404).json({ error: t("auth.user_not_found") });
    if (!bcrypt.compareSync(input.password, user.password)) {
      return res.status(400).json({ error: t("auth.password_invalid") });
    }
    await anonymizeUserData(req.userId!);
    return res.json({ message: t("privacy.data_removed") });
  });
}
