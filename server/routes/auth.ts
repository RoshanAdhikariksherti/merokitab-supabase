/**
 * @module routes/auth
 * Profile and data routes that remain on Express while the app moves to Supabase.
 * Credentials (signup, login, verification, password reset, 2FA) are owned by Supabase Auth
 * and no longer exist here. Requests are authenticated with Supabase access tokens.
 *
 * @route GET  /api/auth/me
 * @route PUT  /api/auth/profile
 * @route POST /api/auth/avatar
 * @route GET  /api/privacy/export
 * @route POST /api/privacy/delete
 */
import type { Express } from "express";
import bcrypt from "bcryptjs";
import { v4 as uuidv4 } from "uuid";
import { db } from "../database";
import { authMiddleware, cacheMiddleware } from "./middleware";
import { deleteCache } from "../redis";
import { encryptField, decryptField } from "../utils/encryption";
import {
  parseBody,
  getSellerLevel,
  detectImageFormat,
  compressAndSaveImage,
  anonymizeUserData,
  imageUpload,
  validateFilesBuffer,
  ALLOWED_IMAGE_MIME_TYPES,
} from "./helpers";
import {
  updateProfileSchema,
  deleteAccountSchema,
} from "./schemas";
import t from "../i18n";
import logger from "../utils/logger";

export function registerAuthRoutes(app: Express) {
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
