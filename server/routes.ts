import "dotenv/config";
import express from "express";
import type { Express, Request, Response, NextFunction } from "express";
import { createServer, type Server } from "node:http";
import crypto from "node:crypto";
import { Server as SocketIOServer } from "socket.io";
import { db, initDatabase, createDatabaseBackup, pruneOldBackups } from "./database";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import multer from "multer";
import sharp from "sharp";
import path from "path";
import fs from "fs";
import { v4 as uuidv4 } from "uuid";
import { z } from "zod";
import { PDFDocument } from "pdf-lib";
import {
  buildEsewaPaymentForm,
  initiateKhaltiPayment,
  markOrderPaymentCompleted,
  markOrderPaymentFailed,
  reconcileOrderPayment,
  verifyEsewaPayment,
  verifyKhaltiPayment,
  verifyKhaltiWebhookSignature,
} from "./services/payments";
import { verifySocialIdentity } from "./services/social-auth";
import { uploadBuffer } from "./services/blob-storage";

declare global {
  namespace Express {
    interface Request {
      userId?: string;
    }
  }
}

var IS_PRODUCTION = process.env.NODE_ENV === "production";
var MIN_JWT_SECRET_LENGTH = 32;
var JWT_SECRET = process.env.JWT_SECRET?.trim() || (!IS_PRODUCTION ? "mk-dev-insecure-jwt-secret-change-me" : "");
var UPLOAD_DIR = path.resolve(process.cwd(), "uploads");
var FIREBASE_SERVER_KEY = process.env.FIREBASE_SERVER_KEY?.trim() || "";
if (!JWT_SECRET) {
  throw new Error(`FATAL: JWT_SECRET environment variable is required in production. Generate one with: node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`);
}
if (IS_PRODUCTION && JWT_SECRET.length < MIN_JWT_SECRET_LENGTH) {
  throw new Error(`FATAL: JWT_SECRET must be at least ${MIN_JWT_SECRET_LENGTH} characters in production`);
}
if (!process.env.JWT_SECRET && !IS_PRODUCTION) {
  console.warn(
    "WARN: JWT_SECRET not found. Using development fallback secret. Set JWT_SECRET in .env before production deployment."
  );
}
if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });
if (!fs.existsSync(path.join(UPLOAD_DIR, "books"))) fs.mkdirSync(path.join(UPLOAD_DIR, "books"), { recursive: true });
if (!fs.existsSync(path.join(UPLOAD_DIR, "avatars"))) fs.mkdirSync(path.join(UPLOAD_DIR, "avatars"), { recursive: true });
if (!fs.existsSync(path.join(UPLOAD_DIR, "chats"))) fs.mkdirSync(path.join(UPLOAD_DIR, "chats"), { recursive: true });
var storage = multer.memoryStorage();
var MAX_IMAGE_UPLOAD_BYTES = 8 * 1024 * 1024;
var MAX_PDF_UPLOAD_BYTES = 12 * 1024 * 1024;
var WS_CHAT_RATE_LIMIT_PER_10S = (() => {
  const configured = Number(process.env.WS_CHAT_RATE_LIMIT_PER_10S);
  if (Number.isFinite(configured)) return Math.max(50, configured);
  return 400;
})();
var ALLOWED_IMAGE_MIME_TYPES = /* @__PURE__ */ new Set(["image/jpeg", "image/jpg", "image/png", "image/webp"]);
var ALLOWED_BOOK_MIME_TYPES = /* @__PURE__ */ new Set(["image/jpeg", "image/jpg", "image/png", "image/webp", "application/pdf"]);
var imageUpload = multer({
  storage,
  limits: { fileSize: MAX_IMAGE_UPLOAD_BYTES, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_IMAGE_MIME_TYPES.has(file.mimetype.toLowerCase())) cb(null, true);
    else cb(new Error("Only image files allowed"));
  }
});
var bookUpload = multer({
  storage,
  limits: { fileSize: MAX_PDF_UPLOAD_BYTES, files: 2 },
  fileFilter: (_req, file, cb) => {
    const mime = file.mimetype.toLowerCase();
    if (ALLOWED_BOOK_MIME_TYPES.has(mime)) cb(null, true);
    else cb(new Error("Only image and PDF files allowed"));
  }
});
var emailSchema = z.string().trim().email().max(254).transform((value) => value.toLowerCase());
var passwordSchema = z.string().min(8, "Password must be at least 8 characters").max(128, "Password must be at most 128 characters").regex(/[A-Za-z]/, "Password must include a letter").regex(/[0-9]/, "Password must include a number");
var signupSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: emailSchema,
  password: passwordSchema
});
var loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1),
  twoFactorCode: z.string().trim().length(6).optional()
});
var socialLoginSchema = z.object({
  provider: z.enum(["google"]),
  idToken: z.string().trim().optional(),
  accessToken: z.string().trim().optional(),
  email: z.string().trim().optional(),
  name: z.string().trim().optional()
});
var updateProfileSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  phone: z.string().trim().max(32).optional(),
  address: z.string().trim().max(255).optional(),
  bio: z.string().trim().max(500).optional(),
  instagram_url: z.string().trim().max(255).optional(),
  language: z.string().trim().max(24).optional(),
  theme: z.string().trim().max(40).optional()
});
var updatePasswordSchema = z.object({
  oldPassword: z.string().min(1),
  newPassword: passwordSchema
});
var forgotPasswordSchema = z.object({
  email: emailSchema
});
var resetPasswordSchema = z.object({
  token: z.string().trim().min(6).max(256),
  newPassword: passwordSchema
});
var createBookSchema = z.object({
  title: z.string().trim().min(2).max(255),
  author: z.string().trim().max(255).optional(),
  publisher: z.string().trim().max(255).optional(),
  description: z.string().trim().max(2e3).optional(),
  price: z.coerce.number().nonnegative().max(1e6),
  original_price: z.coerce.number().nonnegative().max(1e6).optional(),
  condition: z.string().trim().max(40).optional(),
  category: z.string().trim().max(60).optional(),
  categories: z.string().trim().max(500).optional(),
  is_softcopy: z.union([z.string(), z.number(), z.boolean()]).optional(),
  language: z.string().trim().max(60).optional(),
  pages: z.coerce.number().int().min(0).max(2e4).optional(),
  negotiable: z.union([z.string(), z.number(), z.boolean()]).optional(),
  pickup_location: z.string().trim().max(255).optional()
});
var BOOK_CATEGORIES = [
  "Fiction",
  "Science",
  "Education",
  "Technology",
  "Literature",
  "Children",
  "History",
  "Self-Help",
  "Softcopy"
];
var createOrderSchema = z.object({
  paymentMethod: z.enum(["esewa", "khalti"]),
  deliveryAddress: z.string().trim().max(255).optional()
});
var initiateEsewaSchema = z.object({
  orderId: z.string().trim().min(1).max(128),
  successUrl: z.string().trim().url(),
  failureUrl: z.string().trim().url()
});
var initiateKhaltiSchema = z.object({
  orderId: z.string().trim().min(1).max(128),
  returnUrl: z.string().trim().url(),
  websiteUrl: z.string().trim().url()
});
var verifyPaymentSchema = z.object({
  orderId: z.string().trim().min(1).max(128),
  transactionUuid: z.string().trim().optional(),
  pidx: z.string().trim().optional()
});
var createChatSchema = z.object({
  recipientId: z.string().trim().min(1).max(128),
  bookId: z.string().trim().min(1).max(128),
  message: z.string().trim().max(2e3).optional()
});
var sendChatMessageSchema = z.object({
  content: z.string().trim().min(1).max(2e3),
  type: z.enum(["text", "image"]).optional(),
  replyToMessageId: z.string().trim().min(1).max(128).optional()
});
var editChatMessageSchema = z.object({
  content: z.string().trim().min(1).max(2e3)
});
var reactChatMessageSchema = z.object({
  emoji: z.string().trim().max(8)
});
var forwardChatMessageSchema = z.object({
  targetChatId: z.string().trim().min(1).max(128)
});
var updateLocationSchema = z.object({
  latitude: z.coerce.number().min(-90).max(90),
  longitude: z.coerce.number().min(-180).max(180),
  locationName: z.string().trim().max(120).optional()
});
var savePushTokenSchema = z.object({
  token: z.string().trim().min(10).max(512),
  platform: z.string().trim().max(32).optional()
});
var aiChatSchema = z.object({
  message: z.string().trim().min(1).max(500)
});
var verifyEmailSchema = z.object({
  token: z.string().trim().min(6).max(256)
});
var deleteAccountSchema = z.object({
  password: z.string().min(1)
});
var toggleTwoFactorSchema = z.object({
  password: z.string().min(1)
});
function respondValidationError(res: Response, error: z.ZodError) {
  return res.status(400).json({
    error: "Validation failed",
    details: error.issues.map((issue) => ({
      path: issue.path.join("."),
      message: issue.message,
      code: issue.code
    }))
  });
}
function parseBody<T>(schema: z.ZodSchema<T>, body: unknown, res: Response): T | null {
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    respondValidationError(res, parsed.error);
    return null;
  }
  return parsed.data;
}
function buildHashedToken(rawToken: string) {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}
function createSecureToken(bytes: number = 32) {
  return crypto.randomBytes(bytes).toString("hex");
}
function addMinutes(minutes: number) {
  return new Date(Date.now() + minutes * 60 * 1e3).toISOString();
}
function boolFromUnknown(value: unknown) {
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value === 1;
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    return normalized === "true" || normalized === "1";
  }
  return false;
}
function toNumber(value: unknown, fallback: number = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}
function parseReactionJson(value: unknown): Record<string, string> {
  if (typeof value !== "string" || !value.trim()) return {};
  try {
    const parsed = JSON.parse(value);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const output: Record<string, string> = {};
    for (const [key, reaction] of Object.entries(parsed)) {
      if (!key || typeof reaction !== "string") continue;
      const trimmed = reaction.trim();
      if (!trimmed) continue;
      output[key] = trimmed;
    }
    return output;
  } catch {
    return {};
  }
}
function serializeReactionJson(value: any): string {
  const safe = value && typeof value === "object" ? value : {};
  return JSON.stringify(safe);
}
function buildReactionSummary(reactionByUser: Record<string, string>): { emoji: string; count: number }[] {
  const counts: Record<string, number> = {};
  for (const emoji of Object.values(reactionByUser || {})) {
    if (!emoji) continue;
    counts[emoji] = (counts[emoji] || 0) + 1;
  }
  return Object.entries(counts).map(([emoji, count]) => ({ emoji, count }));
}
function mapChatMessageForResponse(messageRow: any): any {
  const reactionByUser = parseReactionJson(messageRow?.reaction_json);
  const isDeleted = toNumber(messageRow?.is_deleted) === 1;
  const originalSize = Math.max(0, Math.floor(toNumber(messageRow?.original_size, 0)));
  const compressedSize = Math.max(0, Math.floor(toNumber(messageRow?.compressed_size, 0)));
  return {
    ...messageRow,
    is_deleted: isDeleted ? 1 : 0,
    is_read: toNumber(messageRow?.is_read) === 1 ? 1 : 0,
    original_size: originalSize > 0 ? originalSize : null,
    compressed_size: compressedSize > 0 ? compressedSize : null,
    reaction_json: serializeReactionJson(reactionByUser),
    reaction_by_user: reactionByUser,
    reactions: buildReactionSummary(reactionByUser),
    reply_to_message_id: messageRow?.reply_to_message_id || "",
    reply_preview: messageRow?.reply_preview || "",
    edited_at: messageRow?.edited_at || "",
    deleted_at: messageRow?.deleted_at || ""
  };
}
function createNumericCode(length = 6) {
  let output = "";
  for (let i = 0; i < length; i += 1) {
    output += Math.floor(Math.random() * 10).toString();
  }
  return output;
}
var smtpTransportPromise: Promise<any> | null = null;
async function getSmtpTransport(): Promise<any> {
  if (smtpTransportPromise) return smtpTransportPromise;
  smtpTransportPromise = (async () => {
    const host = process.env.SMTP_HOST?.trim();
    const user = process.env.SMTP_USER?.trim();
    const pass = process.env.SMTP_PASS?.trim();
    const port = Number(process.env.SMTP_PORT || "587");
    const secure = process.env.SMTP_SECURE === "true" || port === 465;
    if (!host || !user || !pass) {
      if (!IS_PRODUCTION) {
        console.log("SMTP not configured. Skipping email delivery.");
      }
      return null;
    }
    try {
      const nodemailer = await import("nodemailer");
      const transport = nodemailer.createTransport({
        host,
        port,
        secure,
        auth: { user, pass }
      });
      await transport.verify();
      return transport;
    } catch (error) {
      console.error("SMTP setup failed:", error);
      smtpTransportPromise = null;
      return null;
    }
  })();
  return smtpTransportPromise;
}
async function sendPasswordResetEmail(options: { resetCode: string; resetToken: string; email: string }) {
  const transport = await getSmtpTransport();
  if (!transport) return false;
  const from = process.env.SMTP_FROM?.trim() || process.env.SMTP_USER?.trim() || "no-reply@merokitab.local";
  const resetBaseUrl = process.env.RESET_PASSWORD_BASE_URL?.trim() || "";
  const separator = resetBaseUrl.includes("?") ? "&" : "?";
  const resetUrl = resetBaseUrl ? `${resetBaseUrl}${separator}token=${encodeURIComponent(options.resetToken)}` : "";
  const textLines = [
    "Mero Kitab password reset request",
    "",
    `Reset Code: ${options.resetCode}`,
    resetUrl ? `Reset Link: ${resetUrl}` : "",
    "",
    "This code/link will expire in 30 minutes.",
    "If you did not request this, please ignore this email."
  ].filter(Boolean);
  const html = `
    <div style="font-family: Arial, sans-serif; line-height: 1.5; color: #111;">
      <h2 style="margin-bottom: 12px;">Mero Kitab Password Reset</h2>
      <p>Your password reset code is:</p>
      <p style="font-size: 28px; font-weight: 700; letter-spacing: 6px; margin: 12px 0;">${options.resetCode}</p>
      ${resetUrl ? `<p>You can also reset directly using this link:<br/><a href="${resetUrl}">${resetUrl}</a></p>` : ""}
      <p style="margin-top: 16px;">This code/link expires in 30 minutes.</p>
      <p>If you did not request this, you can safely ignore this email.</p>
    </div>
  `;
  try {
    const smtpTransport = transport;
    await smtpTransport.sendMail({
      from,
      to: options.email,
      subject: "Mero Kitab Password Reset Code",
      text: textLines.join("\n"),
      html
    });
    return true;
  } catch (error) {
    console.error("Failed to send password reset email:", error);
    return false;
  }
}
async function sendEmailVerificationEmail(options: { verificationToken: string; verificationCode?: string; email: string }) {
  const transport = await getSmtpTransport();
  if (!transport) return false;
  const from = process.env.SMTP_FROM?.trim() || process.env.SMTP_USER?.trim() || "no-reply@merokitab.local";
  const verifyBaseUrl = process.env.EMAIL_VERIFICATION_BASE_URL?.trim() || "";
  const separator = verifyBaseUrl.includes("?") ? "&" : "?";
  const verifyUrl = verifyBaseUrl ? `${verifyBaseUrl}${separator}token=${encodeURIComponent(options.verificationCode || "")}` : "";
  const textLines = [
    "Mero Kitab email verification",
    "",
    `Verification Code: ${options.verificationCode || ""}`,
    verifyUrl ? `Verification Link: ${verifyUrl}` : "",
    "",
    "This code/link will expire in 24 hours.",
    "If you did not create this account, please ignore this email."
  ].filter(Boolean);
  const html = `
    <div style="font-family: Arial, sans-serif; line-height: 1.5; color: #111;">
      <h2 style="margin-bottom: 12px;">Verify Your Mero Kitab Email</h2>
      <p>Your verification code is:</p>
      <p style="font-size: 28px; font-weight: 700; letter-spacing: 6px; margin: 12px 0;">${options.verificationCode || ""}</p>
      ${verifyUrl ? `<p>You can also verify using this link:<br/><a href="${verifyUrl}">${verifyUrl}</a></p>` : ""}
      <p style="margin-top: 16px;">This code/link expires in 24 hours.</p>
    </div>
  `;
  try {
    await transport.sendMail({
      from,
      to: options.email,
      subject: "Mero Kitab Email Verification Code",
      text: textLines.join("\n"),
      html
    });
    return true;
  } catch (error) {
    console.error("Failed to send verification email:", error);
    return false;
  }
}
async function anonymizeUserData(userId: string) {
  const deletedEmail = `deleted+${Date.now()}@example.invalid`;
  const deletedUserId = `DELETED-${Date.now()}`;
  const replacementPassword = bcrypt.hashSync(createSecureToken(24), 12);
  await db.transaction(async () => {
    const chatIds = await db.prepare("SELECT id FROM chats WHERE participant1_id = ? OR participant2_id = ?").all(userId, userId);
    for (const chat of chatIds) {
      await db.prepare("DELETE FROM messages WHERE chat_id = ?").run(chat.id);
    }
    await db.prepare("DELETE FROM chats WHERE participant1_id = ? OR participant2_id = ?").run(userId, userId);
    await db.prepare("DELETE FROM favorites WHERE user_id = ?").run(userId);
    await db.prepare("DELETE FROM cart WHERE user_id = ?").run(userId);
    await db.prepare("DELETE FROM notifications WHERE user_id = ?").run(userId);
    await db.prepare("DELETE FROM social_accounts WHERE user_id = ?").run(userId);
    await db.prepare("DELETE FROM password_reset_tokens WHERE user_id = ?").run(userId);
    await db.prepare("DELETE FROM email_verification_tokens WHERE user_id = ?").run(userId);
    await db.prepare("DELETE FROM badges WHERE user_id = ?").run(userId);
    await db.prepare("DELETE FROM reports WHERE reporter_id = ? OR reported_user_id = ?").run(userId, userId);
    await db.prepare("DELETE FROM reviews WHERE reviewer_id = ?").run(userId);
    await db.prepare("UPDATE reviews SET reviewed_user_id = NULL WHERE reviewed_user_id = ?").run(userId);
    await db.prepare(`
      UPDATE users
      SET user_id = ?,
          email = ?,
          password = ?,
          name = 'Deleted User',
          phone = '',
          address = '',
          bio = '',
          avatar_url = '',
          instagram_url = '',
          auth_provider = 'deleted',
          email_verified = 0,
          email_verified_at = NULL,
          notifications_enabled = 0,
          updated_at = NOW()
      WHERE id = ?
    `).run(deletedUserId, deletedEmail, replacementPassword, userId);
  })();
}
function authMiddleware(req: Request, res: Response, next: NextFunction) {
  const token = req.headers.authorization?.replace("Bearer ", "") || req.cookies?.token;
  if (!token) return res.status(401).json({ error: "Not authenticated" });
  try {
    const decoded = jwt.verify(token, JWT_SECRET) as jwt.JwtPayload;
    req.userId = decoded.userId as string;
    next();
  } catch {
    return res.status(401).json({ error: "Invalid token" });
  }
}

async function adminMiddleware(req: Request, res: Response, next: NextFunction) {
  const token = req.headers.authorization?.replace("Bearer ", "") || req.cookies?.token;
  if (!token) return res.status(401).json({ error: "Not authenticated" });
  try {
    const decoded = jwt.verify(token, JWT_SECRET) as jwt.JwtPayload;
    const userId = decoded.userId as string;
    
    const user = await db.prepare("SELECT is_admin FROM users WHERE id = ?").get(userId);
    if (!user || !asBooleanDbFlag(user.is_admin)) {
      return res.status(403).json({ error: "Admin access required" });
    }
    
    req.userId = userId;
    next();
  } catch {
    return res.status(401).json({ error: "Invalid token" });
  }
}
function optionalAuth(req: Request, _res: Response, next: NextFunction) {
  const token = req.headers.authorization?.replace("Bearer ", "") || req.cookies?.token;
  if (token) {
    try {
      const decoded = jwt.verify(token, JWT_SECRET) as jwt.JwtPayload;
      req.userId = decoded.userId as string;
    } catch {
    }
  }
  next();
}
async function resolveUserId(identifier: string) {
  const value = (identifier || "").trim();
  if (!value) return null;
  const user = await db.prepare(
    "SELECT id FROM users WHERE id = ? OR user_id = ? OR phone = ? LIMIT 1"
  ).get(value, value, value);
  return user?.id || null;
}
async function uploadToBlob(buffer: Buffer, subdir: string, filename: string) {
  const format2 = detectImageFormat(buffer);
  if (!format2) {
    throw new Error("Unsupported or invalid image data");
  }
  const metadata = await sharp(buffer, { failOn: "error" }).metadata();
  if (!metadata.width || !metadata.height) {
    throw new Error("Could not read image dimensions");
  }
  if (metadata.width < 200 || metadata.height < 200) {
    throw new Error("Image must be at least 200x200 pixels");
  }
  if (metadata.width > 6e3 || metadata.height > 6e3) {
    throw new Error("Image dimensions are too large");
  }
  const originalSize = buffer.length;
  const prepared = sharp(buffer).rotate().resize(900, 1200, { fit: "inside", withoutEnlargement: true });
  const highResolution = (metadata.width || 0) * (metadata.height || 0) > 2e6;
  const jpegQuality = highResolution ? 62 : 68;
  const jpegBuffer = await prepared.clone().jpeg({ quality: jpegQuality, mozjpeg: true, progressive: true }).toBuffer();
  const webpBuffer = await prepared.clone().webp({ quality: Math.max(58, jpegQuality - 3), effort: 6, smartSubsample: true }).toBuffer();
  const candidates = [
    { buffer, ext: format2.ext, contentType: format2.mime },
    { buffer: jpegBuffer, ext: "jpg", contentType: "image/jpeg" },
    { buffer: webpBuffer, ext: "webp", contentType: "image/webp" },
  ];
  let chosen = candidates[0];
  for (const candidate of candidates.slice(1)) {
    if (candidate.buffer.length < chosen.buffer.length) {
      chosen = candidate;
    }
  }
  const baseFilename = filename.replace(/\.[a-z0-9]+$/i, "");
  const finalFilename = `${baseFilename}.${chosen.ext}`;
  const storagePath = `${subdir}/${finalFilename}`;
  const cloudUrl = await uploadBuffer({
    blobPath: storagePath,
    buffer: chosen.buffer,
    contentType: chosen.contentType
  });
  if (!cloudUrl) {
    const outputPath = path.join(UPLOAD_DIR, subdir, finalFilename);
    await fs.promises.writeFile(outputPath, chosen.buffer);
  }
  return {
    path: cloudUrl || `/uploads/${subdir}/${finalFilename}`,
    originalSize,
    compressedSize: chosen.buffer.length,
    format: chosen.ext
  };
}
async function compressAndSaveImage(buffer: Buffer, subdir: string, filename: string) {
  const format2 = detectImageFormat(buffer);
  if (!format2) {
    throw new Error("Unsupported or invalid image data");
  }
  const metadata = await sharp(buffer, { failOn: "error" }).metadata();
  if (!metadata.width || !metadata.height) {
    throw new Error("Could not read image dimensions");
  }
  if (metadata.width < 200 || metadata.height < 200) {
    throw new Error("Image must be at least 200x200 pixels");
  }
  if (metadata.width > 6e3 || metadata.height > 6e3) {
    throw new Error("Image dimensions are too large");
  }
  const originalSize = buffer.length;
  const prepared = sharp(buffer).rotate().resize(900, 1200, { fit: "inside", withoutEnlargement: true });
  const highResolution = (metadata.width || 0) * (metadata.height || 0) > 2e6;
  const jpegQuality = highResolution ? 62 : 68;
  const jpegBuffer = await prepared.clone().jpeg({ quality: jpegQuality, mozjpeg: true, progressive: true }).toBuffer();
  const webpBuffer = await prepared.clone().webp({ quality: Math.max(58, jpegQuality - 3), effort: 6, smartSubsample: true }).toBuffer();
  const candidates = [
    { buffer, ext: format2.ext, contentType: format2.mime },
    { buffer: jpegBuffer, ext: "jpg", contentType: "image/jpeg" },
    { buffer: webpBuffer, ext: "webp", contentType: "image/webp" },
  ];
  let chosen = candidates[0];
  for (const candidate of candidates.slice(1)) {
    if (candidate.buffer.length < chosen.buffer.length) {
      chosen = candidate;
    }
  }
  const baseFilename = filename.replace(/\.[a-z0-9]+$/i, "");
  const finalFilename = `${baseFilename}.${chosen.ext}`;
  const storagePath = `${subdir}/${finalFilename}`;
  const cloudUrl = await uploadBuffer({
    blobPath: storagePath,
    buffer: chosen.buffer,
    contentType: chosen.contentType
  });
  if (!cloudUrl) {
    const outputPath = path.join(UPLOAD_DIR, subdir, finalFilename);
    await fs.promises.writeFile(outputPath, chosen.buffer);
  }
  return {
    path: cloudUrl || `/uploads/${subdir}/${finalFilename}`,
    originalSize,
    compressedSize: chosen.buffer.length,
    format: chosen.ext
  };
}
async function uploadFile(options: { buffer: Buffer; subdir: string; filename: string; contentType: string }) {
  const storagePath = `${options.subdir}/${options.filename}`;
  const cloudUrl = await uploadBuffer({
    blobPath: storagePath,
    buffer: options.buffer,
    contentType: options.contentType
  });
  if (cloudUrl) return cloudUrl;
  const outputPath = path.join(UPLOAD_DIR, options.subdir, options.filename);
  await fs.promises.writeFile(outputPath, options.buffer);
  return `/uploads/${storagePath}`;
}
async function saveUploadBuffer(options) {
  const storagePath = `${options.subdir}/${options.filename}`;
  const cloudUrl = await uploadBuffer({
    blobPath: storagePath,
    buffer: options.buffer,
    contentType: options.contentType
  });
  if (cloudUrl) return cloudUrl;
  const outputPath = path.join(UPLOAD_DIR, options.subdir, options.filename);
  await fs.promises.writeFile(outputPath, options.buffer);
  return `/uploads/${storagePath}`;
}
function detectImageFormat(buffer: Buffer) {
  if (buffer.length < 12) return null;
  const isJpeg = buffer[0] === 255 && buffer[1] === 216 && buffer[2] === 255;
  if (isJpeg) return { mime: "image/jpeg", ext: "jpg" };
  const isPng = buffer[0] === 137 && buffer[1] === 80 && buffer[2] === 78 && buffer[3] === 71 && buffer[4] === 13 && buffer[5] === 10 && buffer[6] === 26 && buffer[7] === 10;
  if (isPng) return { mime: "image/png", ext: "png" };
  const isWebp = buffer[0] === 82 && buffer[1] === 73 && buffer[2] === 70 && buffer[3] === 70 && buffer[8] === 87 && buffer[9] === 69 && buffer[10] === 66 && buffer[11] === 80;
  if (isWebp) return { mime: "image/webp", ext: "webp" };
  return null;
}
function detectPdfFormat(buffer) {
  return buffer.length >= 5 && buffer.subarray(0, 5).toString("utf8") === "%PDF-";
}
async function compressPdfBuffer(buffer) {
  if (!detectPdfFormat(buffer)) {
    throw new Error("Invalid PDF file signature");
  }
  const originalSize = buffer.length;
  try {
    const document = await PDFDocument.load(buffer, { ignoreEncryption: false });
    const optimizedBytes = await document.save({
      useObjectStreams: true,
      addDefaultPage: false,
      updateFieldAppearances: false,
    });
    const optimizedBuffer = Buffer.from(optimizedBytes);
    if (!detectPdfFormat(optimizedBuffer)) {
      throw new Error("Optimized PDF signature mismatch");
    }
    const useOptimized = originalSize <= 0 || optimizedBuffer.length <= originalSize;
    const chosenBuffer = useOptimized ? optimizedBuffer : buffer;
    return {
      buffer: chosenBuffer,
      originalSize,
      compressedSize: chosenBuffer.length,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "PDF optimization failed";
    throw new Error(`Invalid or unsupported PDF file: ${message}`);
  }
}
function guessBookTitleFromFilename(originalName) {
  if (!originalName) return "";
  const rawBase = path.parse(originalName).name;
  const cleaned = rawBase.replace(/[_-]+/g, " ").replace(/\b(img|image|photo|scan|screenshot|whatsapp|camera|pic|book|cover)\b/gi, " ").replace(/\b\d{3,}\b/g, " ").replace(/\s+/g, " ").trim();
  if (cleaned.length < 4) return "";
  if (/^[0-9\s]+$/.test(cleaned)) return "";
  const words = cleaned.split(" ").slice(0, 8);
  return words.map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()).join(" ");
}
function normalizeCategory(value) {
  const raw = value.trim();
  if (BOOK_CATEGORIES.includes(raw)) {
    return raw;
  }
  const lower = raw.toLowerCase();
  if (lower.includes("academic") || lower.includes("entrance") || lower.includes("school")) return "Education";
  if (lower.includes("tech")) return "Technology";
  if (lower.includes("science")) return "Science";
  if (lower.includes("history")) return "History";
  if (lower.includes("children") || lower.includes("kids")) return "Children";
  if (lower.includes("self")) return "Self-Help";
  if (lower.includes("soft") || lower.includes("digital") || lower.includes("pdf")) return "Softcopy";
  return "Fiction";
}
function parseBookCategories(rawCategories: string | string[], fallbackCategory?: string): string[] {
  const output = /* @__PURE__ */ new Set<string>();
  const addCategory = (value: string) => {
    if (!value.trim()) return;
    output.add(normalizeCategory(value));
  };
  if (typeof rawCategories === "string" && rawCategories.trim()) {
    const text = rawCategories.trim();
    try {
      const parsed = JSON.parse(text);
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (typeof item === "string") addCategory(item);
        }
      } else {
        addCategory(text);
      }
    } catch {
      text.split(",").forEach(addCategory);
    }
  } else if (Array.isArray(rawCategories)) {
    rawCategories.forEach(item => {
      if (typeof item === 'string') addCategory(item);
    });
  }
  if (typeof fallbackCategory === "string" && fallbackCategory.trim()) {
    addCategory(fallbackCategory);
  }
  if (output.size === 0) {
    output.add("Fiction");
  }
  return Array.from(output);
}
function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
async function createSoftcopyCoverImage(options: { title: string; author: string; sellerName: string; categories: string[] }) {
  const filename = `softcopy-cover-${uuidv4()}-${Date.now()}.jpg`;
  const categoryLine = options.categories.filter((item) => item !== "Softcopy").slice(0, 2).join(" \xB7 ");
  const safeTitle = escapeHtml(options.title || "Digital Book");
  const effectiveAuthor = options.author && options.author.trim() && !/^unknown(\s+author)?$/i.test(options.author.trim()) ? options.author.trim() : options.sellerName || "Seller";
  const safeAuthor = escapeHtml(effectiveAuthor);
  const safeCategories = escapeHtml(categoryLine || "Softcopy");
  const themes = [
    { name: "yellow", from: "#F59E0B", to: "#EAB308" },
    { name: "red", from: "#EF4444", to: "#B91C1C" },
    { name: "blue", from: "#2563EB", to: "#1E3A8A" },
    { name: "green", from: "#16A34A", to: "#14532D" },
    { name: "purple", from: "#7C3AED", to: "#4C1D95" },
    { name: "pink", from: "#EC4899", to: "#9D174D" },
    { name: "sky", from: "#0EA5E9", to: "#0369A1" },
    { name: "dark", from: "#111827", to: "#030712" },
    { name: "grey", from: "#6B7280", to: "#374151" },
    { name: "orange", from: "#F97316", to: "#9A3412" }
  ];
  const chosenTheme = themes[Math.floor(Math.random() * themes.length)];
  const svg = `
    <svg width="600" height="800" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="g1" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="${chosenTheme.from}" />
          <stop offset="100%" stop-color="${chosenTheme.to}" />
        </linearGradient>
      </defs>
      <rect width="600" height="800" fill="url(#g1)"/>
      <rect x="38" y="38" width="524" height="724" rx="24" fill="rgba(0,0,0,0.18)" stroke="rgba(255,255,255,0.18)"/>
      <text x="70" y="120" fill="rgba(255,255,255,0.9)" font-size="24" font-family="Arial">SOFTCOPY PDF</text>
      <text x="70" y="190" fill="#FFFFFF" font-size="44" font-family="Arial" font-weight="bold">${safeTitle}</text>
      <text x="70" y="235" fill="rgba(255,255,255,0.92)" font-size="24" font-family="Arial">by ${safeAuthor}</text>
      <text x="70" y="272" fill="rgba(255,255,255,0.82)" font-size="20" font-family="Arial">${safeCategories}</text>
      <rect x="70" y="320" width="460" height="380" rx="18" fill="rgba(255,255,255,0.12)"/>
      <text x="300" y="540" text-anchor="middle" fill="#FFFFFF" font-size="96" font-family="Arial" font-weight="bold">PDF</text>
    </svg>
  `;
  const coverBuffer = await sharp(Buffer.from(svg)).jpeg({ quality: 70, mozjpeg: true }).toBuffer();
  return saveUploadBuffer({
    subdir: "books",
    filename,
    buffer: coverBuffer,
    contentType: "image/jpeg"
  });
}
async function detectIfBookImage(buffer: Buffer) {
  const format2 = detectImageFormat(buffer);
  if (!format2) {
    return { isBook: false, confidence: 0, reasons: ["invalid_format"] };
  }
  if (buffer.length < 8e3) {
    return { isBook: false, confidence: 0.12, reasons: ["too_small"] };
  }
  let metadata;
  let stats;
  try {
    const image = sharp(buffer, { failOn: "error" }).rotate();
    metadata = await image.metadata();
    stats = await image.stats();
  } catch {
    return { isBook: false, confidence: 0, reasons: ["unreadable_image"] };
  }
  const width = metadata.width || 0;
  const height = metadata.height || 0;
  if (!width || !height) {
    return { isBook: false, confidence: 0, reasons: ["missing_dimensions"] };
  }
  const aspect = height / width;
  const channelEntropy = stats.channels.length ? stats.channels.reduce((sum, channel) => sum + channel.entropy, 0) / stats.channels.length : 0;
  const channelStdev = stats.channels.length ? stats.channels.reduce((sum, channel) => sum + channel.stdev, 0) / stats.channels.length : 0;
  const edgeDensity = await calculateEdgeDensity(buffer);
  let score = 0;
  const reasons: string[] = [];
  if (height >= 260 && width >= 180) {
    score += 0.2;
    reasons.push("min_dimensions_ok");
  } else {
    reasons.push("low_dimensions");
  }
  if (aspect >= 1.15 && aspect <= 1.9) {
    score += 0.24;
    reasons.push("book_like_aspect");
  } else if (aspect >= 0.9 && aspect <= 2.3) {
    score += 0.1;
    reasons.push("possible_aspect");
  } else {
    reasons.push("bad_aspect");
  }
  if (channelEntropy >= 3.2 && channelEntropy <= 7.8) {
    score += 0.22;
    reasons.push("entropy_ok");
  } else {
    reasons.push("entropy_out_of_range");
  }
  if (channelStdev >= 20 && channelStdev <= 90) {
    score += 0.18;
    reasons.push("contrast_ok");
  } else {
    reasons.push("contrast_out_of_range");
  }
  if (edgeDensity >= 0.03 && edgeDensity <= 0.35) {
    score += 0.16;
    reasons.push("edge_density_ok");
  } else {
    reasons.push("edge_density_out_of_range");
  }
  const confidence = Number(Math.max(0, Math.min(0.99, score)).toFixed(2));
  const isBook = confidence >= 0.62 && aspect >= 1.05;
  return { isBook, confidence, reasons };
}
async function calculateEdgeDensity(buffer: Buffer): Promise<number> {
  try {
    const { data, info } = await sharp(buffer).rotate().resize(360, 540, { fit: "inside", withoutEnlargement: true }).grayscale().convolve({
      width: 3,
      height: 3,
      kernel: [
        -1,
        -1,
        -1,
        -1,
        8,
        -1,
        -1,
        -1,
        -1
      ]
    }).raw().toBuffer({ resolveWithObject: true });
    if (!info.width || !info.height) return 0;
    let strongEdges = 0;
    for (let i = 0; i < data.length; i += 1) {
      if (data[i] >= 48) strongEdges += 1;
    }
    return strongEdges / data.length;
  } catch {
    return 0;
  }
}
function getDistance(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 10) / 10;
}
function hasValidCoordinates(lat: number, lon: number): boolean {
  const parsedLat = Number(lat);
  const parsedLon = Number(lon);
  if (!Number.isFinite(parsedLat) || !Number.isFinite(parsedLon)) return false;
  if (parsedLat < -90 || parsedLat > 90) return false;
  if (parsedLon < -180 || parsedLon > 180) return false;
  if (Math.abs(parsedLat) < 1e-6 && Math.abs(parsedLon) < 1e-6) return false;
  return true;
}

function asBooleanDbFlag(value: any): boolean {
  if (value === true || value === 1) return true;
  const normalized = String(value || "").trim().toLowerCase();
  return normalized === "1" || normalized === "true" || normalized === "t";
}

async function withDistributedJobLock(lockKey: string, task: () => Promise<any>): Promise<boolean> {
  const parsedLockKey = Number(lockKey);
  if (!Number.isSafeInteger(parsedLockKey)) {
    throw new Error(`Invalid advisory lock key: ${lockKey}`);
  }
  const row = await db.prepare("SELECT pg_try_advisory_lock(CAST(? AS BIGINT)) as locked").get(parsedLockKey);
  const locked = asBooleanDbFlag(row?.locked);
  if (!locked) return false;
  try {
    await task();
    return true;
  } finally {
    try {
      await db.prepare("SELECT pg_advisory_unlock(CAST(? AS BIGINT)) as unlocked").get(parsedLockKey);
    } catch {
    }
  }
}
async function sendFirebasePush(options: { tokens: string[]; title: string; body: string; data?: Record<string, any> }) {
  const uniqueTokens = Array.from(new Set(options.tokens.filter(Boolean))).slice(0, 1000);
  if (!uniqueTokens.length || !FIREBASE_SERVER_KEY) {
    return { sent: 0, skipped: true };
  }

  try {
    const response = await fetch("https://fcm.googleapis.com/fcm/send", {
      method: "POST",
      headers: {
        Authorization: `key=${FIREBASE_SERVER_KEY}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        registration_ids: uniqueTokens,
        priority: "high",
        notification: {
          title: options.title,
          body: options.body,
          sound: "default"
        },
        data: options.data || {}
      })
    });

    if (response.ok) {
      const result = await response.json().catch(() => ({}));
      return { sent: result.success || 0, skipped: false };
    }
  } catch (error) {
    console.error("FCM push error:", error);
  }

  return { sent: 0, skipped: false };
}
async function notifyNearbyUsersAboutNewBook({ bookId, sellerId, sellerName, bookTitle, latitude, longitude, locationName, radiusKm }: { bookId: string; sellerId: any; sellerName: string; bookTitle: string; latitude: number; longitude: number; locationName: string; radiusKm?: number }) {
  const radius = Math.max(1, Math.min(30, radiusKm || 8));
  const candidates = await db.prepare(`
    SELECT id, push_token, latitude, longitude, notifications_enabled
    FROM users
    WHERE id != ? AND notifications_enabled = 1
  `).all(sellerId);
  const nearby = candidates.map((user: any) => ({
    ...user,
    distance: getDistance(latitude, longitude, user.latitude, user.longitude)
  })).filter((user) => user.distance <= radius);
  if (!nearby.length) return { recipients: 0, pushed: 0 };
  const title = "New Book Near You";
  const message = `${sellerName} listed "${bookTitle}" near ${locationName}.`;
  const insertNotification = db.prepare(`
    INSERT INTO notifications (id, user_id, icon, title, message, type, reference_id)
    VALUES (?, ?, '\xF0\u0178\u201C\u0161', ?, ?, 'promo', ?)
  `);
  const tx = db.transaction(async (rows: any[]) => {
    for (const row of rows) {
      await insertNotification.run(uuidv4(), row.id, title, message, bookId);
    }
  });
  await tx(nearby);
  const pushResult = await sendFirebasePush({
    tokens: nearby.map((row: any) => row.push_token).filter(Boolean),
    title,
    body: message,
    data: {
      type: "nearby_book",
      bookId: bookId
    }
  });
  return { recipients: nearby.length, pushed: pushResult.sent };
}
function toSearchTokens(query: string): string[] {
  return query.toLowerCase().split(/[^a-z0-9]+/).map((token) => token.trim()).filter(Boolean).slice(0, 12);
}
function buildSupportBotReply(message: string): string {
  const q = message.toLowerCase();
  if (/sell|listing|post/.test(q)) {
    return "To sell on MeroKitab, add a clear cover photo, price, and description. Verified sellers with accurate details close deals faster.";
  }
  if (/buy|checkout|order|payment|khalti|esewa/.test(q)) {
    return "For buying, browse nearby books, confirm condition in chat, then place order with eSewa or Khalti. Keep all negotiation in app chat for support records.";
  }
  if (/softcopy|pdf|digital/.test(q)) {
    return "Digital listings should include a readable PDF and clear title metadata. Buyers can preview a limited section before purchasing full access.";
  }
  if (/report|fraud|fake|scam/.test(q)) {
    return "Use the report feature from book/seller pages with a clear reason and evidence. MeroKitab can review repeated abuse and restrict accounts.";
  }
  if (/chat|negotiat|bargain|price/.test(q)) {
    return "Best negotiation flow: ask condition, edition, delivery area, and final price. Confirm meeting place and payment method before checkout.";
  }
  return "MeroKitab helps with second-hand and digital books: listing guidance, buyer safety, payments, and seller trust. Ask about selling, buying, PDF, or reports.";
}
function getSellerLevel(totalSold: number) {
  const levels = [
    { min: 0, name: "Seed", icon: "\xC3\xB0\xC5\xB8\xC5\u2019\xC2\xB1", next: "Sapling", nextTarget: 8 },
    { min: 8, name: "Sapling", icon: "\xC3\xB0\xC5\xB8\xC5\u2019\xC2\xBF", next: "Tree", nextTarget: 25 },
    { min: 25, name: "Tree", icon: "\xC3\xB0\xC5\xB8\xC5\u2019\xC2\xB2", next: "Forest", nextTarget: 60 },
    { min: 60, name: "Forest", icon: "\xC3\xB0\xC5\xB8\xC5\u2019\xC2\xB3", next: "Camp", nextTarget: 120 },
    { min: 120, name: "Camp", icon: "\xC3\xB0\xC5\xB8\xC2\x8F\xE2\u20AC\xA2\xC3\xAF\xC2\xB8\xC2\x8F", next: "Hotel", nextTarget: 250 },
    { min: 250, name: "Hotel", icon: "\xC3\xB0\xC5\xB8\xC2\x8F\xC2\xA8", next: "Max", nextTarget: 999 }
  ];
  let current = levels[0];
  for (const lvl of levels) {
    if (totalSold >= lvl.min) current = lvl;
  }
  return {
    level: levels.indexOf(current) + 1,
    name: current.name,
    icon: current.icon,
    nextName: current.next,
    nextTarget: current.nextTarget
  };
}
export async function registerRoutes(app: Express): Promise<Server> {
  await initDatabase();
  try {
    await db.exec("ALTER TABLE messages ADD COLUMN IF NOT EXISTS reply_to_message_id TEXT");
    await db.exec("ALTER TABLE messages ADD COLUMN IF NOT EXISTS reply_preview TEXT");
    await db.exec("ALTER TABLE messages ADD COLUMN IF NOT EXISTS reaction_json TEXT NOT NULL DEFAULT '{}'");
    await db.exec("ALTER TABLE messages ADD COLUMN IF NOT EXISTS is_deleted SMALLINT NOT NULL DEFAULT 0");
    await db.exec("ALTER TABLE messages ADD COLUMN IF NOT EXISTS original_size INTEGER");
    await db.exec("ALTER TABLE messages ADD COLUMN IF NOT EXISTS compressed_size INTEGER");
    await db.exec("ALTER TABLE messages ADD COLUMN IF NOT EXISTS edited_at TIMESTAMPTZ");
    await db.exec("ALTER TABLE messages ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ");
    await db.exec("ALTER TABLE users ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMPTZ DEFAULT NOW()");
  } catch (error) {
    console.warn("Chat enhancement migration warning:", error);
  }
  await db.prepare(
    "UPDATE books SET status = 'active', created_at = COALESCE(created_at, NOW()), updated_at = COALESCE(updated_at, NOW()) WHERE status IS NULL OR TRIM(status) = ''",
  ).run();
  let sendRealtimeToUser: (userId: any, payload: any) => void = () => { };
  async function emitPaymentStatusEvent(orderId: string, source: string) {
    const order = await db.prepare(`
      SELECT id, order_number, buyer_id, seller_id, payment_method, payment_status,
             payment_reference, payment_failed_reason, payment_verified_at, total_amount, updated_at
      FROM orders
      WHERE id = ?
    `).get(orderId);
    if (!order) return;
    const payload = {
      type: "payment_status",
      source,
      order: {
        id: order.id,
        order_number: order.order_number,
        payment_method: order.payment_method,
        payment_status: order.payment_status,
        payment_reference: order.payment_reference,
        payment_failed_reason: order.payment_failed_reason,
        total_amount: order.total_amount,
        updated_at: order.updated_at
      },
      timestamp: (/* @__PURE__ */ new Date()).toISOString()
    };
    sendRealtimeToUser(order.buyer_id, payload);
    if (order.seller_id !== order.buyer_id) {
      sendRealtimeToUser(order.seller_id, payload);
    }
  }
  function queuePaymentStatusEvent(orderId: string, source: string) {
    void emitPaymentStatusEvent(orderId, source).catch((error) => {
      console.error("Payment status event dispatch failed:", error);
    });
  }
  app.use("/uploads", (req, res, next) => {
    res.setHeader("Cache-Control", "public, max-age=86400");
    next();
  }, express.static(UPLOAD_DIR));
  app.post("/api/auth/signup", async (req, res) => {
    const input = parseBody(signupSchema, req.body, res);
    if (!input) return;
    try {
      const existing = await db.prepare("SELECT id FROM users WHERE email = ?").get(input.email);
      if (existing) return res.status(400).json({ error: "Email already registered" });
      const hashedPassword = bcrypt.hashSync(input.password, 12);
      const userId = `MK-${(/* @__PURE__ */ new Date()).getFullYear()}-${Math.floor(1e4 + Math.random() * 9e4)}`;
      const verificationToken = createNumericCode(6);
      await db.prepare("UPDATE pending_signups SET used_at = NOW(), updated_at = NOW() WHERE email = ? AND used_at IS NULL").run(input.email);
      await db.prepare(`
        INSERT INTO pending_signups (id, email, name, password_hash, reserved_user_id, token_hash, expires_at, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, NOW(), NOW())
      `).run(uuidv4(), input.email, input.name, hashedPassword, userId, buildHashedToken(verificationToken), addMinutes(60 * 24));
      // Send email in background to prevent blocking the response and timing out
      void sendEmailVerificationEmail({
        email: input.email,
        verificationToken: verificationToken,
        verificationCode: verificationToken
      }).catch(err => console.error("Signup email background error:", err));

      const exposeDevToken = !IS_PRODUCTION && process.env.EXPOSE_DEV_TOKENS !== "false";
      return res.status(201).json({
        user: { id: "", user_id: userId, name: input.name, email: input.email, email_verified: 0 },
        verificationRequired: true,
        ...exposeDevToken ? { devEmailVerificationToken: verificationToken, devEmailVerificationCode: verificationToken } : {}
      });
    } catch (e: any) {
      console.error("Signup verify error:", e);
      return res.status(500).json({ error: "Verification failed", message: e.message });
    }
  });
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
      if (pendingRecord.used_at) return res.status(400).json({ error: "Verification token already used" });
      if (Date.parse(pendingRecord.expires_at) <= Date.now()) {
        return res.status(400).json({ error: "Verification token has expired" });
      }
      const existingByEmail = await db.prepare("SELECT id FROM users WHERE email = ?").get(pendingRecord.email);
      if (existingByEmail) {
        await db.prepare("UPDATE pending_signups SET used_at = NOW(), updated_at = NOW() WHERE id = ?").run(pendingRecord.id);
        return res.status(400).json({ error: "Email already registered. Please login." });
      }
      const newUserId = uuidv4();
      await db.transaction(async () => {
        await db.prepare(`
          INSERT INTO users (id, user_id, email, password, name, email_verified, email_verified_at)
          VALUES (?, ?, ?, ?, ?, 1, NOW())
        `).run(newUserId, pendingRecord.reserved_user_id, pendingRecord.email, pendingRecord.password_hash, pendingRecord.name);
        await db.prepare(`
          INSERT INTO notifications (id, user_id, icon, title, message, type)
          VALUES (?, ?, '\xC3\xB0\xC5\xB8\xC5\xBD\xE2\u20AC\xB0', 'Welcome to Mero Kitab!', 'Start buying and selling books today!', 'general')
        `).run(uuidv4(), newUserId);
        await db.prepare("UPDATE pending_signups SET used_at = NOW(), updated_at = NOW() WHERE id = ?").run(pendingRecord.id);
        await db.prepare("UPDATE pending_signups SET used_at = NOW(), updated_at = NOW() WHERE email = ? AND used_at IS NULL").run(pendingRecord.email);
      })();
      return res.json({ message: "Email verified successfully" });
    }
    const tokenRecord = await db.prepare(`
      SELECT t.id, t.user_id, t.expires_at, t.used_at, u.email_verified
      FROM email_verification_tokens t
      JOIN users u ON u.id = t.user_id
      WHERE t.token_hash = ?
      ORDER BY t.created_at DESC
      LIMIT 1
    `).get(tokenHash);
    if (!tokenRecord) return res.status(400).json({ error: "Invalid verification token" });
    if (boolFromUnknown(tokenRecord.email_verified)) return res.json({ message: "Email already verified" });
    if (tokenRecord.used_at) return res.status(400).json({ error: "Verification token already used" });
    if (Date.parse(tokenRecord.expires_at) <= Date.now()) {
      return res.status(400).json({ error: "Verification token has expired" });
    }
    await db.transaction(async () => {
      await db.prepare(`
        UPDATE users
        SET email_verified = 1, email_verified_at = NOW(), updated_at = NOW()
        WHERE id = ?
      `).run(tokenRecord.user_id);
      await db.prepare("UPDATE email_verification_tokens SET used_at = NOW() WHERE id = ?").run(tokenRecord.id);
      await db.prepare("UPDATE email_verification_tokens SET used_at = NOW() WHERE user_id = ? AND used_at IS NULL").run(tokenRecord.user_id);
    })();
    return res.json({ message: "Email verified successfully" });
  });
  app.post("/api/auth/resend-verification", async (req, res) => {
    const input = parseBody(forgotPasswordSchema, req.body, res);
    if (!input) return;
    const user = await db.prepare("SELECT id, email_verified FROM users WHERE email = ?").get(input.email);
    if (user && boolFromUnknown(user.email_verified)) {
      return res.json({ message: "If this email exists, a verification message has been queued." });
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
        FROM pending_signups
        WHERE email = ? AND used_at IS NULL
        ORDER BY created_at DESC
        LIMIT 1
      `).get(input.email);
      if (!pending) {
        return res.json({ message: "If this email exists, a verification message has been queued." });
      }
      await db.prepare("UPDATE pending_signups SET used_at = NOW(), updated_at = NOW() WHERE email = ? AND used_at IS NULL").run(input.email);
      await db.prepare(`
        INSERT INTO pending_signups (id, email, name, password_hash, reserved_user_id, token_hash, expires_at, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, NOW(), NOW())
      `).run(uuidv4(), pending.email, pending.name, pending.password_hash, pending.reserved_user_id, buildHashedToken(verificationToken), addMinutes(60 * 24));
    }
    // Send email in background to prevent blocking the response and timing out
    void sendEmailVerificationEmail({
      email: user ? user.email : input.email,
      verificationToken: verificationToken,
      verificationCode: verificationToken
    }).catch(err => console.error("Resend verification email background error:", err));

    const exposeDevToken = !IS_PRODUCTION && process.env.EXPOSE_DEV_TOKENS !== "false";
    return res.json({
      message: "If this email exists, a verification message has been queued.",
      ...exposeDevToken ? { devEmailVerificationToken: verificationToken, devEmailVerificationCode: verificationToken } : {}
    });
  });
  app.post("/api/auth/login", async (req, res) => {
    const input = parseBody(loginSchema, req.body, res);
    if (!input) return;
    try {
      const user = await db.prepare("SELECT * FROM users WHERE email = ?").get(input.email);
      if (!user) return res.status(401).json({ error: "Invalid email or password" });
      const valid = bcrypt.compareSync(input.password, user.password);
      if (!valid) return res.status(401).json({ error: "Invalid email or password" });
      if (!boolFromUnknown(user.email_verified)) {
        return res.status(403).json({ error: "Email not verified. Please verify your email first." });
      }
      if (user.two_factor_enabled) {
        const submittedCode = input.twoFactorCode?.trim() || "";
        if (!submittedCode) {
          const oneTimeCode = createNumericCode(6);
          await db.prepare(`
            INSERT INTO two_factor_codes (id, user_id, code_hash, purpose, expires_at, used_at, created_at)
            VALUES (?, ?, ?, 'login', ?, NULL, NOW())
          `).run(uuidv4(), user.id, buildHashedToken(oneTimeCode), addMinutes(10));
          const exposeDevToken = !IS_PRODUCTION && process.env.EXPOSE_DEV_TOKENS !== "false";
          return res.status(202).json({
            requiresTwoFactor: true,
            message: "Two-factor code required. Please verify login with the 6-digit code.",
            ...exposeDevToken ? { devTwoFactorCode: oneTimeCode } : {}
          });
        }
        const challenge = await db.prepare(`
          SELECT id, code_hash, expires_at, used_at
          FROM two_factor_codes
          WHERE user_id = ? AND purpose = 'login'
          ORDER BY created_at DESC
          LIMIT 1
        `).get(user.id);
        if (!challenge || challenge.used_at) {
          return res.status(401).json({ error: "Invalid two-factor code" });
        }
        if (Date.parse(challenge.expires_at) <= Date.now()) {
          return res.status(401).json({ error: "Two-factor code has expired" });
        }
        if (buildHashedToken(submittedCode) !== challenge.code_hash) {
          return res.status(401).json({ error: "Invalid two-factor code" });
        }
        await db.prepare("UPDATE two_factor_codes SET used_at = NOW() WHERE id = ?").run(challenge.id);
      }
      const token = jwt.sign({ userId: user.id }, JWT_SECRET, { expiresIn: "30d" });
      return res.json({
        token,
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
          role: user.role || 'user',
          email_verified: user.email_verified,
          two_factor_enabled: user.two_factor_enabled,
          theme: user.theme,
          language: user.language
        }
      });
    } catch (e) {
      return res.status(500).json({ error: e.message || "Login failed" });
    }
  });
  app.post("/api/auth/forgot-password", async (req, res) => {
    const input = parseBody(forgotPasswordSchema, req.body, res);
    if (!input) return;
    const user = await db.prepare("SELECT id, email FROM users WHERE email = ?").get(input.email);
    if (!user) {
      return res.json({ message: "If this email is registered, a reset link has been sent." });
    }
    const resetToken = createNumericCode(6);
    const resetCode = resetToken;
    await db.prepare(`
      INSERT INTO password_reset_tokens (id, user_id, token_hash, expires_at, created_at)
      VALUES (?, ?, ?, ?, NOW())
    `).run(uuidv4(), user.id, buildHashedToken(resetToken), addMinutes(30));
    const resetBaseUrl = process.env.RESET_PASSWORD_BASE_URL?.trim() || "";
    if (resetBaseUrl && !IS_PRODUCTION) {
      const separator = resetBaseUrl.includes("?") ? "&" : "?";
      const resetUrl = `${resetBaseUrl}${separator}token=${encodeURIComponent(resetToken)}`;
      console.log(`DEV PASSWORD RESET URL for ${user.email}: ${resetUrl}`);
    }
    // Send email in background to prevent blocking the response and timing out
    void sendPasswordResetEmail({
      email: user.email,
      resetToken,
      resetCode
    }).catch(err => console.error("Password reset email background error:", err));

    const exposeDevToken = !IS_PRODUCTION && process.env.EXPOSE_DEV_TOKENS !== "false";
    return res.json({
      message: "If this email is registered, a reset code has been sent.",
      ...exposeDevToken ? { devPasswordResetToken: resetToken, devResetCode: resetCode } : {}
    });
  });
  app.post("/api/auth/reset-password", async (req, res) => {
    const input = parseBody(resetPasswordSchema, req.body, res);
    if (!input) return;
    const tokenHash = buildHashedToken(input.token);
    const tokenRecord = await db.prepare(`
      SELECT id, user_id, expires_at, used_at
      FROM password_reset_tokens
      WHERE token_hash = ?
      ORDER BY created_at DESC
      LIMIT 1
    `).get(tokenHash);
    if (!tokenRecord) return res.status(400).json({ error: "Invalid reset token" });
    if (tokenRecord.used_at) return res.status(400).json({ error: "Reset token already used" });
    if (Date.parse(tokenRecord.expires_at) <= Date.now()) {
      return res.status(400).json({ error: "Reset token has expired" });
    }
    const hashedPassword = bcrypt.hashSync(input.newPassword, 12);
    await db.transaction(async () => {
      await db.prepare("UPDATE users SET password = ?, updated_at = NOW() WHERE id = ?").run(hashedPassword, tokenRecord.user_id);
      await db.prepare("UPDATE password_reset_tokens SET used_at = NOW() WHERE id = ?").run(tokenRecord.id);
      await db.prepare("UPDATE password_reset_tokens SET used_at = NOW() WHERE user_id = ? AND used_at IS NULL").run(tokenRecord.user_id);
    })();
    return res.json({ message: "Password has been reset successfully" });
  });
  app.post("/api/auth/social", async (req, res) => {
    const input = parseBody(socialLoginSchema, req.body, res);
    if (!input) return;
    try {
      const verifiedProfile = await verifySocialIdentity({
        provider: input.provider,
        idToken: input.idToken || void 0,
        accessToken: input.accessToken || void 0,
        email: input.email || void 0,
        name: input.name || void 0
      });
      let user = await db.prepare(`
        SELECT u.*
        FROM social_accounts s
        JOIN users u ON u.id = s.user_id
        WHERE s.provider = ? AND s.provider_user_id = ?
      `).get(input.provider, verifiedProfile.providerUserId);
      if (!user) {
        user = await db.prepare("SELECT * FROM users WHERE email = ?").get(verifiedProfile.email);
      }
      if (!user) {
        const userId = `MK-${(/* @__PURE__ */ new Date()).getFullYear()}-${Math.floor(1e4 + Math.random() * 9e4)}`;
        const id = uuidv4();
        const hashedPassword = bcrypt.hashSync(uuidv4(), 12);
        await db.prepare(`
          INSERT INTO users (id, user_id, email, password, name, auth_provider, avatar_url, email_verified, email_verified_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, 1, NOW())
        `).run(
          id,
          userId,
          verifiedProfile.email,
          hashedPassword,
          verifiedProfile.name || verifiedProfile.email.split("@")[0],
          input.provider,
          verifiedProfile.avatarUrl || ""
        );
        user = await db.prepare("SELECT * FROM users WHERE id = ?").get(id);
      } else {
        await db.prepare(`
          UPDATE users
          SET auth_provider = ?,
              email_verified = 1,
              email_verified_at = COALESCE(email_verified_at, NOW()),
              avatar_url = CASE WHEN (avatar_url IS NULL OR avatar_url = '') AND ? != '' THEN ? ELSE avatar_url END,
              updated_at = NOW()
          WHERE id = ?
        `).run(input.provider, verifiedProfile.avatarUrl || "", verifiedProfile.avatarUrl || "", user.id);
      }
      await db.prepare(`
        INSERT INTO social_accounts (id, user_id, provider, provider_user_id, provider_email, updated_at)
        VALUES (?, ?, ?, ?, ?, NOW())
        ON CONFLICT DO NOTHING
      `).run(uuidv4(), user.id, input.provider, verifiedProfile.providerUserId, verifiedProfile.email);
      const latestUser = await db.prepare("SELECT * FROM users WHERE id = ?").get(user.id);
      const token = jwt.sign({ userId: latestUser.id }, JWT_SECRET, { expiresIn: "30d" });
      return res.json({
        token,
        user: {
          id: latestUser.id,
          user_id: latestUser.user_id,
          name: latestUser.name,
          email: latestUser.email,
          avatar_url: latestUser.avatar_url,
          email_verified: latestUser.email_verified
        },
        social: {
          provider: input.provider,
          verified: verifiedProfile.verified
        }
      });
    } catch (e) {
      return res.status(500).json({ error: e.message || "Social login failed" });
    }
  });

  // OAuth Proxy - Bypass geographic restrictions by routing Google OAuth through server
  app.get("/api/auth/google-proxy", async (req, res) => {
    const { url } = req.query;
    if (!url || typeof url !== 'string') {
      return res.status(400).json({ error: 'Missing url parameter' });
    }

    // Only allow Google OAuth URLs
    const allowedHosts = ['oauth2.googleapis.com', 'www.googleapis.com', 'accounts.google.com'];
    try {
      const parsedUrl = new URL(url);
      if (!allowedHosts.includes(parsedUrl.hostname)) {
        return res.status(400).json({ error: 'Invalid proxy target' });
      }
    } catch {
      return res.status(400).json({ error: 'Invalid URL' });
    }

    try {
      const proxyUrl = process.env.AUTH_PROXY_URL?.trim();
      const fetchOptions: RequestInit = {
        headers: {
          'User-Agent': 'MeroKitab/1.0',
          'Accept': 'application/json',
        },
      };

      let fetchUrl = url;
      if (proxyUrl) {
        // Use proxy for the request
        fetchUrl = `${proxyUrl}${url.startsWith('?') ? '' : '?'}${url}`;
      }

      const response = await fetch(fetchUrl, fetchOptions);
      const data = await response.json();
      res.status(response.status).json(data);
    } catch (error) {
      console.error('[GoogleProxy] Request failed:', error);
      res.status(500).json({ error: 'Proxy request failed' });
    }
  });

  // OAuth Initiation - Get Google OAuth URL from server (bypasses client-side Google blocks)
  app.get("/api/auth/google-oauth-url", async (req, res) => {
    const clientId = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
    const redirectUri = process.env.EXPO_PUBLIC_API_URL 
      ? `${process.env.EXPO_PUBLIC_API_URL.replace(/\/+$/, '')}/oauthredirect`
      : 'https://auth.expo.io/@merokitabs-organization/merokitab';
    
    if (!clientId) {
      return res.status(500).json({ error: 'Google OAuth not configured' });
    }

    const scopes = encodeURIComponent('openid profile email');
    const authUrl = `https://accounts.google.com/o/oauth2/v2/auth?client_id=${clientId}&redirect_uri=${encodeURIComponent(redirectUri)}&response_type=code&scope=${scopes}&access_type=offline&prompt=consent`;
    
    res.json({ authUrl, redirectUri });
  });

  // Proxy callback for Google OAuth
  app.get("/oauthredirect", (req, res) => {
    const queryStr = req.url.split("?")[1] || "";
    const params = new URLSearchParams(queryStr);
    const state = params.get("state") || "";

    // Default fallback deep links
    let deepLink = `merokitab://oauthredirect?${queryStr}`;
    let expoGoLink = `exp://127.0.0.1:19000/--/oauthredirect?${queryStr}`;

    // If 'state' contains a deep link (passed by client), use it as the primary target.
    // This allows localhost/LAN development builds to work via the Render proxy.
    if (state.startsWith("exp://") || state.startsWith("merokitab://")) {
      const uriBase = state.split("?")[0];
      const existingParams = state.includes("?") ? state.split("?")[1] : "";
      const combinedParams = [existingParams, queryStr].filter(Boolean).join("&");
      deepLink = `${uriBase}${combinedParams ? "?" + combinedParams : ""}`;
      
      if (state.startsWith("exp://")) {
        expoGoLink = deepLink;
      }
    }
    
    res.setHeader("Content-Type", "text/html; charset=utf-8");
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
            <a href="${deepLink}" class="btn">Open MeroKitab App</a>
            <br/>
            <a href="${expoGoLink}" class="btn" style="background:#000;">Open in Expo Go</a>
          </div>
        </div>
        <script>
          // In web browser context (popup), message back to opener
          if (window.opener && window.opener !== window) {
            window.opener.postMessage(window.location.search, '*');
            setTimeout(() => window.close(), 1500);
          } else {
            // Mobile app browser, redirect to deep link
            window.location.href = "${deepLink}";
            setTimeout(() => {
              window.location.href = "${expoGoLink}";
              document.getElementById('fallback').style.display = 'block';
            }, 2000);
          }
        </script>
      </body>
      </html>
    `);
  });

  app.get("/api/auth/me", authMiddleware, async (req, res) => {
    const user = await db.prepare("SELECT * FROM users WHERE id = ?").get(req.userId);
    if (!user) return res.status(404).json({ error: "User not found" });
    const levelInfo = getSellerLevel(user.total_sold);
    const badges = await db.prepare("SELECT * FROM badges WHERE user_id = ?").all(user.id);
    const { password, ...safeUser } = user;
    res.json({ ...safeUser, levelInfo, badges });
  });
  app.put("/api/auth/profile", authMiddleware, async (req, res) => {
    const input = parseBody(updateProfileSchema, req.body, res);
    if (!input) return;
    const { name, phone, address, bio, instagram_url, language, theme } = input;
    await db.prepare(`
      UPDATE users SET name = COALESCE(?, name), phone = COALESCE(?, phone), address = COALESCE(?, address),
        location_name = CASE WHEN NULLIF(?, '') IS NOT NULL THEN ? ELSE location_name END,
        bio = COALESCE(?, bio), instagram_url = COALESCE(?, instagram_url),
        language = COALESCE(?, language), theme = COALESCE(?, theme), updated_at = NOW()
      WHERE id = ?
    `).run(name, phone, address, address, address, bio, instagram_url, language, theme, req.userId);
    const user = await db.prepare("SELECT * FROM users WHERE id = ?").get(req.userId);
    const { password, ...safeUser } = user;
    res.json(safeUser);
  });
  app.put("/api/auth/password", authMiddleware, async (req, res) => {
    const input = parseBody(updatePasswordSchema, req.body, res);
    if (!input) return;
    const { oldPassword, newPassword } = input;
    const user = await db.prepare("SELECT password FROM users WHERE id = ?").get(req.userId);
    if (!bcrypt.compareSync(oldPassword, user.password)) return res.status(400).json({ error: "Current password is incorrect" });
    const hashed = bcrypt.hashSync(newPassword, 12);
    await db.prepare("UPDATE users SET password = ?, updated_at = NOW() WHERE id = ?").run(hashed, req.userId);
    await db.prepare("UPDATE password_reset_tokens SET used_at = NOW() WHERE user_id = ? AND used_at IS NULL").run(req.userId);
    res.json({ message: "Password updated successfully" });
  });
  app.post("/api/auth/2fa/enable", authMiddleware, async (req, res) => {
    const input = parseBody(toggleTwoFactorSchema, req.body, res);
    if (!input) return;
    const user = await db.prepare("SELECT password FROM users WHERE id = ?").get(req.userId);
    if (!user) return res.status(404).json({ error: "User not found" });
    if (!bcrypt.compareSync(input.password, user.password)) {
      return res.status(400).json({ error: "Invalid password" });
    }
    await db.prepare("UPDATE users SET two_factor_enabled = 1, updated_at = NOW() WHERE id = ?").run(req.userId);
    return res.json({ message: "Two-factor authentication enabled" });
  });
  app.post("/api/auth/2fa/disable", authMiddleware, async (req, res) => {
    const input = parseBody(toggleTwoFactorSchema, req.body, res);
    if (!input) return;
    const user = await db.prepare("SELECT password FROM users WHERE id = ?").get(req.userId);
    if (!user) return res.status(404).json({ error: "User not found" });
    if (!bcrypt.compareSync(input.password, user.password)) {
      return res.status(400).json({ error: "Invalid password" });
    }
    await db.prepare("UPDATE users SET two_factor_enabled = 0, updated_at = NOW() WHERE id = ?").run(req.userId);
    await db.prepare("UPDATE two_factor_codes SET used_at = NOW() WHERE user_id = ? AND used_at IS NULL").run(req.userId);
    return res.json({ message: "Two-factor authentication disabled" });
  });
  app.post("/api/auth/avatar", authMiddleware, imageUpload.single("avatar"), async (req, res) => {
    if (!req.file) return res.status(400).json({ error: "No file uploaded" });
    if (!detectImageFormat(req.file.buffer)) {
      return res.status(400).json({ error: "Invalid image file signature" });
    }
    try {
      const user = await db.prepare("SELECT avatar_updated_at FROM users WHERE id = ?").get(req.userId);
      if (user.avatar_updated_at) {
        const lastUpdate = new Date(user.avatar_updated_at);
        const daysSince = (Date.now() - lastUpdate.getTime()) / (1e3 * 60 * 60 * 24);
        if (daysSince < 60) {
          const remainingDays = Math.ceil(60 - daysSince);
          return res.status(400).json({ error: `You can change your avatar again in ${remainingDays} days` });
        }
      }
      const filename = `avatar-${req.userId}-${Date.now()}.jpg`;
      const result = await compressAndSaveImage(req.file.buffer, "avatars", filename);
      await db.prepare("UPDATE users SET avatar_url = ?, avatar_updated_at = NOW(), updated_at = NOW() WHERE id = ?").run(result.path, req.userId);
      return res.json({
        avatar_url: result.path,
        originalSize: result.originalSize,
        compressedSize: result.compressedSize,
        message: "Avatar updated! Next change available in 60 days."
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to process avatar image";
      const status = /image|invalid|dimension|signature/i.test(message) ? 400 : 500;
      return res.status(status).json({ error: message });
    }
  });
  app.delete("/api/auth/account", authMiddleware, async (req, res) => {
    const input = parseBody(deleteAccountSchema, req.body, res);
    if (!input) return;
    const user = await db.prepare("SELECT password FROM users WHERE id = ?").get(req.userId);
    if (!user) return res.status(404).json({ error: "User not found" });
    if (!bcrypt.compareSync(input.password, user.password)) {
      return res.status(400).json({ error: "Invalid password" });
    }
    await anonymizeUserData(req.userId!);
    res.json({ message: "Account anonymized and personal data removed" });
  });
  app.get("/api/privacy/export", authMiddleware, async (req, res) => {
    const userId = req.userId;
    const user = await db.prepare("SELECT * FROM users WHERE id = ?").get(userId);
    if (!user) return res.status(404).json({ error: "User not found" });
    const { password, ...safeProfile } = user;
    const data = {
      profile: safeProfile,
      booksListed: await db.prepare("SELECT * FROM books WHERE seller_id = ? ORDER BY created_at DESC").all(userId),
      ordersBought: await db.prepare("SELECT * FROM orders WHERE buyer_id = ? ORDER BY created_at DESC").all(userId),
      ordersSold: await db.prepare("SELECT * FROM orders WHERE seller_id = ? ORDER BY created_at DESC").all(userId),
      chats: await db.prepare("SELECT * FROM chats WHERE participant1_id = ? OR participant2_id = ? ORDER BY last_message_at DESC").all(userId, userId),
      messages: await db.prepare("SELECT * FROM messages WHERE sender_id = ? ORDER BY created_at DESC").all(userId),
      transactions: await db.prepare("SELECT * FROM transactions WHERE user_id = ? ORDER BY created_at DESC").all(userId),
      notifications: await db.prepare("SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC").all(userId),
      favorites: await db.prepare("SELECT * FROM favorites WHERE user_id = ? ORDER BY created_at DESC").all(userId),
      reports: await db.prepare("SELECT * FROM reports WHERE reporter_id = ? OR reported_user_id = ? ORDER BY created_at DESC").all(userId, userId),
      generatedAt: (/* @__PURE__ */ new Date()).toISOString()
    };
    res.setHeader("Content-Disposition", `attachment; filename=merokitab-data-export-${Date.now()}.json`);
    res.json(data);
  });
  app.post("/api/privacy/delete", authMiddleware, async (req, res) => {
    const input = parseBody(deleteAccountSchema, req.body, res);
    if (!input) return;
    const user = await db.prepare("SELECT password FROM users WHERE id = ?").get(req.userId);
    if (!user) return res.status(404).json({ error: "User not found" });
    if (!bcrypt.compareSync(input.password, user.password)) {
      return res.status(400).json({ error: "Invalid password" });
    }
    await anonymizeUserData(req.userId!);
    return res.json({ message: "Personal data removed successfully" });
  });
  app.get("/api/books", optionalAuth, async (req, res) => {
    const qp = req.query;
    const category = qp.category as string | undefined;
    const condition = qp.condition as string | undefined;
    const search = qp.search as string | undefined;
    const sort = qp.sort as string | undefined;
    const minPrice = qp.minPrice;
    const maxPrice = qp.maxPrice;
    const negotiable = qp.negotiable as string | undefined;
    const near = qp.near as string | undefined;
    const radius = qp.radius;
    const lat = qp.lat;
    const lng = qp.lng;
    const softcopy = qp.softcopy as string | undefined;
    const is_softcopy = qp.is_softcopy as string | undefined;
    const pageNumber = Math.max(1, toNumber(qp.page, 1));
    const limitNumber = Math.max(1, Math.min(100, toNumber(qp.limit, 20)));
    let userLat;
    let userLng;
    if (lat !== void 0 && lng !== void 0) {
      userLat = toNumber(lat);
      userLng = toNumber(lng);
    } else if (req.userId) {
      const userCoords = await db.prepare("SELECT latitude, longitude FROM users WHERE id = ?").get(req.userId);
      if (userCoords) {
        userLat = toNumber(userCoords.latitude);
        userLng = toNumber(userCoords.longitude);
      }
    }
    const hasUserCoords = hasValidCoordinates(userLat, userLng);

    const whereClauses = ["b.status = 'active'"];
    const whereParams: unknown[] = [];

    if (category && category !== "All") {
      whereClauses.push("(b.category = ? OR strpos(',' || b.categories || ',', ',' || ? || ',') > 0)");
      whereParams.push(category, category);
    }
    if (condition) {
      whereClauses.push("b.condition = ?");
      whereParams.push(condition);
    }
    if (search) {
      whereClauses.push("(b.title LIKE ? OR b.author LIKE ? OR b.publisher LIKE ?)");
      whereParams.push(`%${search}%`, `%${search}%`, `%${search}%`);
    }
    if (minPrice) {
      whereClauses.push("b.price >= ?");
      whereParams.push(toNumber(minPrice));
    }
    if (maxPrice) {
      whereClauses.push("b.price <= ?");
      whereParams.push(toNumber(maxPrice));
    }
    if (negotiable === "true") {
      whereClauses.push("b.negotiable = 1");
    }
    if (softcopy === "true" || is_softcopy === "true") {
      whereClauses.push("(b.is_softcopy = 1 OR b.category = 'Softcopy' OR strpos(',' || b.categories || ',', ',Softcopy,') > 0)");
    }

    const DISTANCE_SQL = "(6371 * acos(least(1, greatest(-1, cos(radians(?)) * cos(radians(b.latitude)) * cos(radians(b.longitude) - radians(?)) + sin(radians(?)) * sin(radians(b.latitude))))))";
    if (near === "true" && radius && hasUserCoords) {
      const nearRadiusKm = Math.max(0.1, Math.min(100, toNumber(radius, 5)));
      whereClauses.push(`b.latitude IS NOT NULL AND b.longitude IS NOT NULL AND ${DISTANCE_SQL} <= ?`);
      whereParams.push(userLat, userLng, userLat, nearRadiusKm);
    }

    const favoriteUserId = req.userId || null;
    let query = `
      SELECT
        b.id,
        b.seller_id,
        b.title,
        b.author,
        b.publisher,
        b.description,
        b.price,
        b.original_price,
        b.condition,
        b.category,
        b.categories,
        b.is_softcopy,
        b.pdf_url,
        b.negotiable,
        b.image_url,
        b.latitude,
        b.longitude,
        b.location_name,
        b.status,
        b.created_at,
        b.updated_at,
        b.pickup_location,
        u.user_id as seller_user_id,
        u.name as seller_name,
        u.avatar_url as seller_avatar,
        u.location_name as seller_location,
        CASE
          WHEN CAST(? AS TEXT) IS NULL THEN 0
          WHEN EXISTS (SELECT 1 FROM favorites f WHERE f.user_id = CAST(? AS TEXT) AND f.book_id = b.id) THEN 1
          ELSE 0
        END as is_favorited
      FROM books b
      JOIN users u ON b.seller_id = u.id
      WHERE ${whereClauses.join(" AND ")}
    `;
    const queryParams = [favoriteUserId, favoriteUserId, ...whereParams];

    if ((sort === "near" || near === "true") && hasUserCoords) {
      query += ` ORDER BY ${DISTANCE_SQL} ASC, b.created_at DESC`;
      queryParams.push(userLat, userLng, userLat);
    } else if (sort === "price_low") {
      query += " ORDER BY b.price ASC";
    } else if (sort === "price_high") {
      query += " ORDER BY b.price DESC";
    } else if (sort === "popular") {
      query += " ORDER BY b.views DESC, b.favorites_count DESC";
    } else {
      query += " ORDER BY b.created_at DESC";
    }

    const offset = (pageNumber - 1) * limitNumber;
    query += " LIMIT ? OFFSET ?";
    queryParams.push(limitNumber, offset);

    const booksRaw = await db.prepare(query).all(...queryParams) as any[];
    const books = booksRaw.map((row: any) => {
      const distance = hasUserCoords && hasValidCoordinates(row.latitude, row.longitude)
        ? getDistance(userLat, userLng, row.latitude, row.longitude)
        : null;
      const rawFavorited = row.is_favorited;
      const isFavorited = rawFavorited === true ||
        rawFavorited === 1 ||
        String(rawFavorited).toLowerCase() === "1" ||
        String(rawFavorited).toLowerCase() === "true" ||
        String(rawFavorited).toLowerCase() === "t";
      return {
        ...row,
        distance,
        is_favorited: isFavorited,
      };
    });

    const totalQuery = `SELECT COUNT(*) as count FROM books b WHERE ${whereClauses.join(" AND ")}`;
    const total = await db.prepare(totalQuery).get(...whereParams);
    res.json({ books, total: Number(total?.count || 0), page: pageNumber, limit: limitNumber });
  });
  app.get("/api/books/:id", optionalAuth, async (req, res) => {
    const book = await db.prepare(`
      SELECT b.*, u.name as seller_name, u.avatar_url as seller_avatar, u.rating as seller_rating,
        u.review_count as seller_review_count, u.is_verified as seller_verified, u.total_sold as seller_total_sold,
        u.seller_level, u.user_id as seller_user_id, u.bio as seller_bio, u.location_name as seller_location,
        u.instagram_url as seller_instagram
      FROM books b JOIN users u ON b.seller_id = u.id WHERE b.id = ?
    `).get(req.params.id);
    if (!book) return res.status(404).json({ error: "Book not found" });
    await db.prepare("UPDATE books SET views = views + 1 WHERE id = ?").run(req.params.id);
    const sellerLevel = getSellerLevel(toNumber(book.seller_total_sold, 0));
    const reviews = await db.prepare(`
      SELECT r.*, u.name as reviewer_name, u.avatar_url as reviewer_avatar
      FROM reviews r JOIN users u ON r.reviewer_id = u.id
      WHERE r.book_id = ? ORDER BY r.created_at DESC LIMIT 10
    `).all(req.params.id) as any[];
    const isFavorited = (req as any).userId ? !!await db.prepare("SELECT 1 FROM favorites WHERE user_id = ? AND book_id = ?").get((req as any).userId, req.params.id) : false;
    res.json({ ...book, reviews, is_favorited: isFavorited, seller_level_info: sellerLevel });
  });
  app.post(
    "/api/books",
    authMiddleware,
    bookUpload.fields([
      { name: "image", maxCount: 1 },
      { name: "pdf", maxCount: 1 }
    ]),
    async (req, res) => {
      const input = parseBody(createBookSchema, req.body, res);
      if (!input) return;
      try {
        const files = (req.files as any) || {};
        const imageFile = files.image?.[0] as Express.Multer.File | undefined;
        const pdfFile = files.pdf?.[0] as Express.Multer.File | undefined;
        const categories = parseBookCategories(input.categories || "", input.category || "");
        let isSoftcopy = boolFromUnknown(input.is_softcopy) || categories.includes("Softcopy") || Boolean(pdfFile);
        const priceValue = toNumber(input.price, 0);
        if (!isSoftcopy && priceValue <= 1) {
          const hasSoftcopyHint = /softcopy|soft copy|pdf|digital|ebook/i.test(String(input.category || "")) || /softcopy|soft copy|pdf|digital|ebook/i.test(String(input.categories || ""));
          if (hasSoftcopyHint) {
            isSoftcopy = true;
          }
        }
        if (isSoftcopy && !categories.includes("Softcopy")) {
          categories.push("Softcopy");
        }
        if (!isSoftcopy && priceValue <= 0) {
          return res.status(400).json({ error: "Price must be greater than 0 for physical books." });
        }
        if (isSoftcopy) {
          const softcopyPriceRaw = toNumber(input.price, 1);
          const softcopyPrice = softcopyPriceRaw <= 1 ? 1 : softcopyPriceRaw;
          const validSoftcopyPrice = softcopyPrice === 1 || softcopyPrice >= 9 && softcopyPrice <= 29;
          if (!validSoftcopyPrice) {
            return res.status(400).json({ error: "Softcopy price must be Free (1) or between Rs. 9 and Rs. 29." });
          }
          input.price = softcopyPrice;
        }
        const primaryCategory = categories.find((item) => item !== "Softcopy") || (isSoftcopy ? "Softcopy" : categories[0] || "Fiction");
        let imageUrl = "";
        let pdfUrl = "";
        let mlResult: any = {};
        const filenameSuggestion = imageFile ? guessBookTitleFromFilename(imageFile.originalname) : "";
        if (imageFile) {
          if (!detectImageFormat(imageFile.buffer)) {
            return res.status(400).json({ error: "Invalid image file signature" });
          }
          const detection = await detectIfBookImage(imageFile.buffer);
          if (!detection.isBook) {
            return res.status(400).json({
              error: "Image rejected: Not detected as a book image. Please upload a clear photo of the book cover.",
              confidence: detection.confidence,
              reasons: detection.reasons,
              isBook: false
            });
          }
          const filename = `book-${uuidv4()}-${Date.now()}.jpg`;
          const result = await compressAndSaveImage(imageFile.buffer, "books", filename);
          imageUrl = result.path;
          mlResult = {
            detected_title: filenameSuggestion,
            detected_publisher: "",
            confidence: detection.confidence,
            reasons: detection.reasons,
            originalSize: result.originalSize,
            compressedSize: result.compressedSize,
            format: result.format
          };
        }
        if (pdfFile) {
          if (!pdfFile.mimetype.toLowerCase().includes("pdf") || !detectPdfFormat(pdfFile.buffer)) {
            return res.status(400).json({ error: "Invalid PDF file" });
          }
          const compressedPdf = await compressPdfBuffer(pdfFile.buffer);
          const pdfFilename = `book-${uuidv4()}-${Date.now()}.pdf`;
          pdfUrl = await saveUploadBuffer({
            subdir: "books",
            filename: pdfFilename,
            buffer: compressedPdf.buffer,
            contentType: "application/pdf"
          });
        }
        const user = await db.prepare("SELECT name, phone, latitude, longitude, location_name FROM users WHERE id = ?").get(req.userId) as { name: string; phone: string; latitude: number; longitude: number; location_name: string } | undefined;
        if (!user) {
          return res.status(404).json({ error: "Seller not found" });
        }
        if (!String(user.phone || "").trim()) {
          return res.status(400).json({ error: "Please add a phone number before listing a book." });
        }
        const authorRaw = String(input.author || "").trim();
        const effectiveAuthor = authorRaw && !/^unknown(\s+author)?$/i.test(authorRaw) ? authorRaw : "";
        const sellerHasCoords = hasValidCoordinates(user.latitude, user.longitude);
        const sellerLatitude = sellerHasCoords ? toNumber(user.latitude) : null;
        const sellerLongitude = sellerHasCoords ? toNumber(user.longitude) : null;
        if (isSoftcopy && !imageUrl) {
          imageUrl = await createSoftcopyCoverImage({
            title: input.title,
            author: effectiveAuthor || "Unknown",
            sellerName: String(user.name || "Seller"),
            categories
          });
        }
        const id = uuidv4();
        const insertBook = db.transaction(async () => {
          await db.prepare(`
            INSERT INTO books (
              id, seller_id, title, author, publisher, description, price, original_price, condition,
              category, categories, is_softcopy, pdf_url, language, pages, negotiable, image_url,
              ml_detected_title, ml_detected_publisher, ml_confidence, latitude, longitude, location_name, image_compressed, pickup_location,
              status, created_at, updated_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), NOW())
          `).run(
            id,
            req.userId,
            input.title,
            effectiveAuthor,
            input.publisher || "",
            input.description || "",
            input.price,
            input.original_price || 0,
            input.condition || "Good",
            primaryCategory,
            categories.join(","),
            isSoftcopy ? 1 : 0,
            pdfUrl,
            input.language || "English",
            input.pages || 0,
            boolFromUnknown(input.negotiable) ? 1 : 0,
            imageUrl,
            String(mlResult.detected_title || ""),
            String(mlResult.detected_publisher || ""),
            toNumber(mlResult.confidence, 0),
            sellerLatitude,
            sellerLongitude,
            user.location_name,
            imageUrl ? 1 : 0,
            input.pickup_location || "",
            "active"
          );
        });
        await insertBook();
        if (sellerHasCoords) {
          void notifyNearbyUsersAboutNewBook({
            bookId: id,
            sellerId: req.userId,
            sellerName: String(user.name || "A seller"),
            bookTitle: input.title,
            latitude: toNumber(user.latitude),
            longitude: toNumber(user.longitude),
            locationName: String(user.location_name || "your area")
          });
        }
        broadcastToAll({
          type: "new_book",
          book: {
            id,
            seller_id: req.userId,
            title: input.title,
            author: effectiveAuthor,
            publisher: input.publisher || "",
            description: input.description || "",
            price: input.price,
            original_price: input.original_price || 0,
            condition: input.condition || "Good",
            category: primaryCategory,
            categories: categories.join(","),
            is_softcopy: isSoftcopy ? 1 : 0,
            pdf_url: pdfUrl,
            image_url: imageUrl,
            latitude: sellerLatitude,
            longitude: sellerLongitude,
            location_name: user.location_name,
            status: "active",
            created_at: new Date().toISOString()
          }
        });
        res.json({
          id,
          image_url: imageUrl,
          pdf_url: pdfUrl,
          categories,
          is_softcopy: isSoftcopy,
          ml_result: mlResult,
          message: "Book listed successfully!"
        });
      } catch (e) {
        const message = (e as Error)?.message || "Unable to create book";
        const status = /image|pdf|invalid|dimension|signature|reject/i.test(message) ? 400 : 500;
        res.status(status).json({ error: message });
      }
    }
  );
  app.post("/api/books/detect", authMiddleware, imageUpload.single("image"), async (req, res) => {
    try {
      if (!req.file) return res.status(400).json({ error: "No image uploaded" });
      if (!detectImageFormat(req.file.buffer)) return res.status(400).json({ error: "Invalid image file signature" });
      const detection = await detectIfBookImage(req.file.buffer);
      const suggestedTitle = guessBookTitleFromFilename(req.file.originalname);
      if (!detection.isBook) {
        return res.json({
          isBook: false,
          confidence: detection.confidence,
          reasons: detection.reasons,
          message: "This does not appear to be a book image. Verify your book cover picture and try again.",
          suggestedTitle
        });
      }
      const filename = `temp-${uuidv4()}-${Date.now()}.jpg`;
      const result = await compressAndSaveImage(req.file.buffer, "books", filename);
      res.json({
        isBook: true,
        confidence: detection.confidence,
        reasons: detection.reasons,
        imageUrl: result.path,
        originalSize: result.originalSize,
        compressedSize: result.compressedSize,
        format: result.format,
        suggestedTitle
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to process image";
      const status = /image|invalid|dimension|signature|reject/i.test(message) ? 400 : 500;
      return res.status(status).json({ error: message });
    }
  });
  app.put(
    "/api/books/:id",
    authMiddleware,
    bookUpload.fields([
      { name: "image", maxCount: 1 },
      { name: "pdf", maxCount: 1 }
    ]),
    async (req, res) => {
      try {
        const book = await db.prepare("SELECT seller_id, is_softcopy, price, image_url, pdf_url FROM books WHERE id = ?").get(req.params.id) as { seller_id: string; is_softcopy: number; price: number; image_url: string; pdf_url: string } | undefined;
        if (!book) return res.status(404).json({ error: "Book not found" });
        if (book.seller_id !== req.userId) return res.status(403).json({ error: "Not your book" });

        const files = (req.files || {}) as any;
        const imageFile: Express.Multer.File | undefined = files.image?.[0];
        const pdfFile: Express.Multer.File | undefined = files.pdf?.[0];

        const title = req.body?.title !== undefined ? String(req.body.title) : null;
        const author = req.body?.author !== undefined ? String(req.body.author) : null;
        const description = req.body?.description !== undefined ? String(req.body.description) : null;
        const condition = req.body?.condition !== undefined ? String(req.body.condition) : null;
        const status =
          req.body?.status === "active" || req.body?.status === "sold"
            ? String(req.body.status)
            : null;

        const rawPrice = req.body?.price;
        const hasPriceUpdate = rawPrice !== undefined && String(rawPrice).trim() !== "";
        const parsedPrice = hasPriceUpdate ? Number(rawPrice) : null;
        if (hasPriceUpdate && !Number.isFinite(parsedPrice as number)) {
          return res.status(400).json({ error: "Invalid price value" });
        }

        let imageUrl: string | null = null;
        let pdfUrl: string | null = null;

        if (imageFile) {
          if (!detectImageFormat(imageFile.buffer)) {
            return res.status(400).json({ error: "Invalid image file signature" });
          }
          const detection = await detectIfBookImage(imageFile.buffer);
          if (!detection.isBook) {
            return res.status(400).json({
              error: "Image rejected: Not detected as a book image. Please upload a clear photo of the book cover.",
              confidence: detection.confidence,
              reasons: detection.reasons,
              isBook: false
            });
          }
          const filename = `book-${uuidv4()}-${Date.now()}.jpg`;
          const result = await compressAndSaveImage(imageFile.buffer, "books", filename);
          imageUrl = result.path;
        }

        if (pdfFile) {
          if (!pdfFile.mimetype.toLowerCase().includes("pdf") || !detectPdfFormat(pdfFile.buffer)) {
            return res.status(400).json({ error: "Invalid PDF file" });
          }
          const compressedPdf = await compressPdfBuffer(pdfFile.buffer);
          const pdfFilename = `book-${uuidv4()}-${Date.now()}.pdf`;
          pdfUrl = await saveUploadBuffer({
            subdir: "books",
            filename: pdfFilename,
            buffer: compressedPdf.buffer,
            contentType: "application/pdf"
          });
        }

        const nextIsSoftcopy = toNumber(book.is_softcopy) === 1 || Boolean(pdfFile);
        if (hasPriceUpdate) {
          const nextPrice = Number(parsedPrice);
          if (!nextIsSoftcopy && nextPrice <= 0) {
            return res.status(400).json({ error: "Price must be greater than 0 for physical books." });
          }
          if (nextIsSoftcopy) {
            const validSoftcopyPrice = nextPrice === 1 || nextPrice >= 9 && nextPrice <= 29;
            if (!validSoftcopyPrice) {
              return res.status(400).json({ error: "Softcopy price must be Free (1) or between Rs. 9 and Rs. 29." });
            }
          }
        }

        await db.prepare(`
          UPDATE books
          SET title = COALESCE(?, title),
              author = COALESCE(?, author),
              price = COALESCE(?, price),
              description = COALESCE(?, description),
              condition = COALESCE(?, condition),
              status = COALESCE(?, status),
              image_url = COALESCE(?, image_url),
              pdf_url = COALESCE(?, pdf_url),
              is_softcopy = COALESCE(?, is_softcopy),
              updated_at = NOW()
          WHERE id = ?
        `).run(
          title,
          author,
          hasPriceUpdate ? Number(parsedPrice) : null,
          description,
          condition,
          status,
          imageUrl,
          pdfUrl,
          pdfFile ? 1 : null,
          req.params.id
        );

        res.json({
          message: "Book updated",
          image_url: imageUrl || book.image_url,
          pdf_url: pdfUrl || book.pdf_url
        });
      } catch (e) {
        const message = (e as Error)?.message || "Unable to update book";
        const statusCode = /image|pdf|invalid|dimension|signature|reject/i.test(message) ? 400 : 500;
        res.status(statusCode).json({ error: message });
      }
    }
  );

  // --- Admin Endpoints ---

  app.get("/api/admin/users", adminMiddleware, async (req, res) => {
    try {
      const users = await db.prepare(`
        SELECT id, user_id, email, name, phone, address, is_verified, is_admin, role, seller_level, created_at
        FROM users
        ORDER BY created_at DESC
      `).all();
      res.json({ users });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  app.get("/api/admin/users/:id", adminMiddleware, async (req, res) => {
    try {
      const user = await db.prepare(`
        SELECT id, user_id, email, name, phone, address, bio, avatar_url, 
               is_verified, is_admin, role, seller_level, rating, review_count,
               total_sold, total_bought, created_at
        FROM users
        WHERE id = ?
      `).get(req.params.id);
      
      if (!user) {
        return res.status(404).json({ error: "User not found" });
      }
      
      res.json({ user });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  app.put("/api/admin/users/:id", adminMiddleware, async (req, res) => {
    try {
      const { is_verified, is_admin, seller_level, role } = req.body;
      const validRoles = ['owner', 'admin', 'staff', 'seller', 'buyer', 'user'];
      const safeRole = role && validRoles.includes(role) ? role : null;
      
      // Determine is_admin based on role if role is being set
      let computedIsAdmin = is_admin !== undefined ? (is_admin ? 1 : 0) : null;
      if (safeRole) {
        computedIsAdmin = (safeRole === 'owner' || safeRole === 'admin') ? 1 : 0;
      }

      await db.prepare(`
        UPDATE users
        SET is_verified = COALESCE(?, is_verified),
            is_admin = COALESCE(?, is_admin),
            role = COALESCE(?, role),
            seller_level = COALESCE(?, seller_level),
            updated_at = NOW()
        WHERE id = ?
      `).run(
        is_verified !== undefined ? (is_verified ? 1 : 0) : null,
        computedIsAdmin,
        safeRole,
        seller_level !== undefined ? Number(seller_level) : null,
        req.params.id
      );
      res.json({ message: "User updated successfully" });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  app.delete("/api/admin/users/:id", adminMiddleware, async (req, res) => {
    try {
      await anonymizeUserData(String(req.params.id));
      res.json({ message: "User account anonymized" });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  app.put("/api/admin/books/:id/status", adminMiddleware, async (req, res) => {
    try {
      const { status } = req.body;
      if (!["active", "rejected", "sold", "reserved", "deleted"].includes(status)) {
        return res.status(400).json({ error: "Invalid status" });
      }
      await db.prepare("UPDATE books SET status = ?, updated_at = NOW() WHERE id = ?").run(status, req.params.id);
      res.json({ message: `Book status updated to ${status}` });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  app.get("/api/admin/reports", adminMiddleware, async (req, res) => {
    try {
      const reports = await db.prepare(`
        SELECT r.*, u.name as reporter_name, target.name as reported_name
        FROM reports r
        JOIN users u ON r.reporter_id = u.id
        LEFT JOIN users target ON r.reported_user_id = target.id
        ORDER BY r.created_at DESC
      `).all();
      res.json({ reports });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });
  app.post("/api/favorites/:bookId", authMiddleware, async (req, res) => {
    try {
      const insertResult = await db.prepare("INSERT INTO favorites (id, user_id, book_id) VALUES (?, ?, ?) ON CONFLICT DO NOTHING").run(uuidv4(), req.userId, req.params.bookId);
      if (insertResult.changes > 0) {
        await db.prepare("UPDATE books SET favorites_count = favorites_count + 1 WHERE id = ?").run(req.params.bookId);
      }
      res.json({ message: "Added to favorites" });
    } catch (e) {
      res.status(500).json({ error: (e as Error).message });
    }
  });
  app.delete("/api/favorites/:bookId", authMiddleware, async (req, res) => {
    const result = await db.prepare("DELETE FROM favorites WHERE user_id = ? AND book_id = ?").run(req.userId, req.params.bookId);
    if (result.changes) await db.prepare("UPDATE books SET favorites_count = GREATEST(0, favorites_count - 1) WHERE id = ?").run(req.params.bookId);
    res.json({ message: "Removed from favorites" });
  });
  app.get("/api/favorites", authMiddleware, async (req, res) => {
    const favorites = await db.prepare(`
      SELECT b.*, u.name as seller_name, u.avatar_url as seller_avatar, f.created_at as favorited_at
      FROM favorites f JOIN books b ON f.book_id = b.id JOIN users u ON b.seller_id = u.id
      WHERE f.user_id = ? ORDER BY f.created_at DESC
    `).all(req.userId);
    res.json({ favorites });
  });
  app.get("/api/cart", authMiddleware, async (req, res) => {
    const items = await db.prepare(`
      SELECT c.*, b.title, b.author, b.price, b.original_price, b.condition, b.image_url, b.is_softcopy, b.seller_id,
        u.name as seller_name FROM cart c JOIN books b ON c.book_id = b.id JOIN users u ON b.seller_id = u.id
      WHERE c.user_id = ?
    `).all(req.userId) as any[];
    const subtotal = items.reduce((sum, item) => {
      const unitPrice = toNumber(item.is_softcopy) === 1 && toNumber(item.price) <= 1 ? 0 : toNumber(item.price);
      return sum + unitPrice * toNumber(item.quantity, 1);
    }, 0);
    const commission = Math.round(subtotal * 0.05);
    res.json({ items, subtotal, commission, total: subtotal + commission });
  });
  app.post("/api/cart", authMiddleware, async (req, res) => {
    const { bookId } = req.body;
    const book = await db.prepare("SELECT * FROM books WHERE id = ? AND status = 'active'").get(bookId) as any;
    if (!book) return res.status(400).json({ error: "Book not available" });
    if (book.seller_id === req.userId) return res.status(400).json({ error: "You cannot add your own listing to cart" });
    const existing = await db.prepare("SELECT id FROM cart WHERE user_id = ? AND book_id = ?").get(req.userId, bookId) as any;
    if (existing) return res.status(400).json({ error: "Already in cart" });
    await db.prepare("INSERT INTO cart (id, user_id, book_id) VALUES (?, ?, ?)").run(uuidv4(), req.userId, bookId);
    res.json({ message: "Added to cart" });
  });
  app.delete("/api/cart/:bookId", authMiddleware, async (req, res) => {
    await db.prepare("DELETE FROM cart WHERE user_id = ? AND book_id = ?").run(req.userId, req.params.bookId);
    res.json({ message: "Removed from cart" });
  });
  app.delete("/api/cart", authMiddleware, async (req, res) => {
    await db.prepare("DELETE FROM cart WHERE user_id = ?").run(req.userId);
    res.json({ message: "Cart cleared" });
  });
  app.put("/api/cart/:bookId", authMiddleware, async (req, res) => {
    const { quantity } = req.body;
    await db.prepare("UPDATE cart SET quantity = ? WHERE user_id = ? AND book_id = ?").run(Math.max(1, Number(quantity)), req.userId, req.params.bookId);
    res.json({ message: "Quantity updated" });
  });
  app.post("/api/orders", authMiddleware, async (req, res) => {
    const input = parseBody(createOrderSchema, req.body, res);
    if (!input) return;
    const paymentMethod = input.paymentMethod;
    const deliveryAddress = input.deliveryAddress?.trim() || "";
    const user = await db.prepare("SELECT * FROM users WHERE id = ?").get(req.userId) as any;
    if (!user) return res.status(404).json({ error: "User not found" });
    try {
      const resultPromise = db.transaction(async () => {
        const cartItems = await db.prepare(`
          SELECT c.*, b.price, b.seller_id, b.title, b.status
          FROM cart c
          JOIN books b ON c.book_id = b.id
          WHERE c.user_id = ?
        `).all(req.userId) as any[];
        if (!cartItems.length) {
          throw new Error("Cart is empty");
        }
        const unavailable = cartItems.filter((item) => item.status !== "active");
        if (unavailable.length > 0) {
          throw new Error("One or more books are no longer available");
        }
        const sellerGroups = /* @__PURE__ */ new Map();
        for (const item of cartItems) {
          if (!sellerGroups.has(item.seller_id)) sellerGroups.set(item.seller_id, []);
          sellerGroups.get(item.seller_id).push(item);
        }
        if (sellerGroups.size > 1) {
          throw new Error("Checkout currently supports one seller at a time. Please place separate orders per seller.");
        }
        const orders: { id: string; orderNumber: string; paymentReference: string }[] = [];
        let total = 0;
        for (const [sellerId, items] of sellerGroups) {
          const orderId = uuidv4();
          const orderNumber: string = `${Date.now()}-${Math.floor(Math.random() * 1e4)}-${orders.length + 1}`;
          const orderTotal = items.reduce((sum, item) => sum + item.price * item.quantity, 0);
          const orderComm = Math.round(orderTotal * 0.05);
          const orderGrandTotal = orderTotal + orderComm;
          const paymentReference = paymentMethod === "esewa" ? orderId : "";
          await db.prepare(`
            INSERT INTO orders (
              id, order_number, buyer_id, seller_id, total_amount, commission, payment_method, payment_status,
              payment_reference, payment_provider_data, delivery_address, buyer_latitude, buyer_longitude
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?)
          `).run(
            orderId,
            orderNumber,
            req.userId,
            sellerId,
            orderGrandTotal,
            orderComm,
            paymentMethod,
            paymentReference,
            JSON.stringify({ initiatedAt: (/* @__PURE__ */ new Date()).toISOString() }),
            deliveryAddress || user.address,
            user.latitude,
            user.longitude
          );
          for (const item of items) {
            await db.prepare("INSERT INTO order_items (id, order_id, book_id, price, quantity) VALUES (?, ?, ?, ?, ?)").run(uuidv4(), orderId, item.book_id, item.price, item.quantity);
            const reserveResult = await db.prepare(
              "UPDATE books SET status = 'reserved', updated_at = NOW() WHERE id = ? AND status = 'active'"
            ).run(item.book_id);
            if (reserveResult.changes === 0) {
              throw new Error(`Book "${item.title}" is no longer available`);
            }
          }
          await db.prepare(`
            INSERT INTO notifications (id, user_id, icon, title, message, type, reference_id)
            VALUES (?, ?, '\xC3\xA2\xC2\x8F\xC2\xB3', 'Payment Pending', ?, 'payment', ?)
          `).run(uuidv4(), req.userId, `Complete payment for order #${orderNumber} to confirm.`, orderId);
          orders.push({ id: orderId, orderNumber, paymentReference });
          total += orderGrandTotal;
        }
        await db.prepare("DELETE FROM cart WHERE user_id = ?").run(req.userId);
        return { orders, total };
      })();
      const result = await resultPromise as any;
      const autoConfirmInDev = process.env.NODE_ENV !== "production" && process.env.AUTO_CONFIRM_PAYMENTS_IN_DEV !== "false";
      if (autoConfirmInDev) {
        for (const order of result.orders) {
          await markOrderPaymentCompleted(db, {
            orderId: order.id,
            provider: paymentMethod,
            reference: order.paymentReference || order.id,
            payload: { source: "dev_auto_confirm" },
            eventType: "auto_confirm"
          });
          queuePaymentStatusEvent(order.id, "auto_confirm");
        }
      } else {
        for (const order of result.orders) {
          queuePaymentStatusEvent(order.id, "order_created");
        }
      }
      return res.json({
        orders: result.orders,
        total: result.total,
        paymentRequired: !autoConfirmInDev,
        message: autoConfirmInDev ? "Order placed successfully!" : "Order created. Complete payment to confirm."
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to place order";
      if (message.includes("Cart") || message.includes("available") || message.includes("one seller")) {
        return res.status(400).json({ error: message });
      }
      return res.status(500).json({ error: message });
    }
  });
  app.get("/api/orders", authMiddleware, async (req, res) => {
    const { type = "bought", status } = req.query;
    let query;
    let params;
    if (type === "sold") {
      query = "SELECT o.*, u.name as buyer_name FROM orders o JOIN users u ON o.buyer_id = u.id WHERE o.seller_id = ?";
      params = [req.userId];
    } else {
      query = "SELECT o.*, u.name as seller_name FROM orders o JOIN users u ON o.seller_id = u.id WHERE o.buyer_id = ?";
      params = [req.userId];
    }
    if (status && status !== "all") {
      query += " AND o.delivery_status = ?";
      params.push(status);
    }
    query += " ORDER BY o.created_at DESC";
    const orders = await db.prepare(query).all(...params);
    if (orders.length === 0) return res.json({ orders });

    const orderIds = orders
      .map((order) => String(order.id || "").trim())
      .filter(Boolean);
    if (orderIds.length === 0) return res.json({ orders });

    const placeholders = orderIds.map(() => "?").join(", ");
    const itemRows = await db.prepare(`
      SELECT oi.*, b.title, b.author, b.image_url, b.condition
      FROM order_items oi
      JOIN books b ON oi.book_id = b.id
      WHERE oi.order_id IN (${placeholders})
    `).all(...orderIds);

    const itemsByOrderId = /* @__PURE__ */ new Map();
    for (const row of itemRows) {
      const key = String(row.order_id || "");
      if (!itemsByOrderId.has(key)) itemsByOrderId.set(key, []);
      itemsByOrderId.get(key).push(row);
    }

    const ordersWithItems = orders.map((order) => ({
      ...order,
      items: itemsByOrderId.get(String(order.id || "")) || [],
    }));

    res.json({ orders: ordersWithItems });
  });
  app.get("/api/orders/:id", authMiddleware, async (req, res) => {
    const order = await db.prepare(`
      SELECT o.*, buyer.name as buyer_name, seller.name as seller_name
      FROM orders o JOIN users buyer ON o.buyer_id = buyer.id JOIN users seller ON o.seller_id = seller.id
      WHERE o.id = ? AND (o.buyer_id = ? OR o.seller_id = ?)
    `).get(req.params.id, req.userId, req.userId);
    if (!order) return res.status(404).json({ error: "Order not found" });
    order.items = await db.prepare(`SELECT oi.*, b.title, b.author, b.image_url FROM order_items oi JOIN books b ON oi.book_id = b.id WHERE oi.order_id = ?`).all(order.id);
    res.json(order);
  });
  app.get("/api/orders/:id/payment-status", authMiddleware, async (req, res) => {
    const order = await db.prepare(`
      SELECT id, order_number, payment_method, payment_status, payment_reference, payment_verified_at, payment_failed_reason, total_amount
      FROM orders
      WHERE id = ? AND (buyer_id = ? OR seller_id = ?)
    `).get(req.params.id, req.userId, req.userId);
    if (!order) return res.status(404).json({ error: "Order not found" });
    res.json(order);
  });
  app.get("/api/orders/:id/payment-events", authMiddleware, async (req, res) => {
    const order = await db.prepare(`
      SELECT id
      FROM orders
      WHERE id = ? AND (buyer_id = ? OR seller_id = ?)
    `).get(req.params.id, req.userId, req.userId);
    if (!order) return res.status(404).json({ error: "Order not found" });
    const events = await db.prepare(`
      SELECT id, provider, event_type, status, payload, created_at, processed_at
      FROM payment_events
      WHERE order_id = ?
      ORDER BY created_at DESC
      LIMIT 100
    `).all(order.id);
    const summary = events.reduce(
      (acc, event) => {
        acc.total += 1;
        if (event.status === "completed") acc.completed += 1;
        if (event.status === "failed") acc.failed += 1;
        if (event.status === "pending") acc.pending += 1;
        return acc;
      },
      { total: 0, completed: 0, failed: 0, pending: 0 }
    );
    const normalizedEvents = events.map((event) => {
      let payload = {};
      try {
        payload = event.payload ? JSON.parse(event.payload) : {};
      } catch {
        payload = {};
      }
      return { ...event, payload };
    });
    return res.json({ orderId: order.id, summary, events: normalizedEvents });
  });
  app.get("/api/payments/audit", authMiddleware, async (req, res) => {
    const limit = Math.max(1, Math.min(500, Number(req.query?.limit) || 100));
    const events = await db.prepare(`
      SELECT pe.id, pe.order_id, pe.provider, pe.event_type, pe.status, pe.payload, pe.created_at, pe.processed_at,
             o.order_number, o.buyer_id, o.seller_id
      FROM payment_events pe
      JOIN orders o ON o.id = pe.order_id
      WHERE o.buyer_id = ? OR o.seller_id = ?
      ORDER BY pe.created_at DESC
      LIMIT ?
    `).all(req.userId, req.userId, limit) as any[];
    const summary = events.reduce(
      (acc, event) => {
        acc.total += 1;
        if (event.status === "completed") acc.completed += 1;
        if (event.status === "failed") acc.failed += 1;
        if (event.status === "pending") acc.pending += 1;
        return acc;
      },
      { total: 0, completed: 0, failed: 0, pending: 0 }
    );
    const normalizedEvents = events.map((event: any) => {
      let payload = {};
      try {
        payload = event.payload ? JSON.parse(event.payload) : {};
      } catch {
        payload = {};
      }
      return { ...event, payload };
    });
    return res.json({ summary, events: normalizedEvents });
  });
  app.post("/api/payments/esewa/initiate", authMiddleware, async (req, res) => {
    const input = parseBody(initiateEsewaSchema, req.body, res);
    if (!input) return;
    try {
      const orderId = input.orderId;
      const successUrl = input.successUrl;
      const failureUrl = input.failureUrl;
      const order = await db.prepare(`
        SELECT *
        FROM orders
        WHERE id = ? AND buyer_id = ? AND payment_method = 'esewa'
      `).get(orderId, req.userId);
      if (!order) return res.status(404).json({ error: "Order not found" });
      if (order.payment_status === "completed") {
        return res.status(400).json({ error: "Payment is already completed for this order" });
      }
      const form = buildEsewaPaymentForm({
        orderId: order.id,
        totalAmount: Number(order.total_amount),
        successUrl,
        failureUrl
      });
      const sessionToken = uuidv4();
      const checkoutUrl = `${req.protocol}://${req.get("host")}/api/payments/esewa/checkout/${order.id}?session=${encodeURIComponent(sessionToken)}`;
      await db.prepare(`
        UPDATE orders
        SET payment_reference = ?, payment_provider_data = ?, updated_at = NOW()
        WHERE id = ?
      `).run(
        order.id,
        JSON.stringify({
          esewaFormCreatedAt: (/* @__PURE__ */ new Date()).toISOString(),
          successUrl,
          failureUrl,
          sessionToken,
          form
        }),
        order.id
      );
      queuePaymentStatusEvent(order.id, "esewa_initiate");
      return res.json({
        orderId: order.id,
        orderNumber: order.order_number,
        paymentMethod: "esewa",
        totalAmount: order.total_amount,
        checkoutUrl,
        ...form
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to initiate eSewa payment";
      return res.status(400).json({ error: message });
    }
  });
  app.get("/api/payments/esewa/checkout/:orderId", async (req: any, res: any) => {
    try {
      const orderId = typeof req.params.orderId === "string" ? req.params.orderId.trim() : "";
      const session = typeof req.query?.session === "string" ? req.query.session.trim() : "";
      if (!orderId || !session) return res.status(400).send("Missing checkout session");
      const order = await db.prepare("SELECT payment_provider_data FROM orders WHERE id = ?").get(orderId);
      if (!order) return res.status(404).send("Order not found");
      const providerData = (order.payment_provider_data ? JSON.parse(order.payment_provider_data) : {}) as any;
      const form = providerData.form || {};
      const savedSession = typeof providerData.sessionToken === "string" ? providerData.sessionToken : "";
      if (!savedSession || savedSession !== session || !form.paymentUrl || !form.fields) {
        return res.status(403).send("Invalid or expired checkout session");
      }
      const hiddenInputs = Object.entries(form.fields).map(([key, value]) => `<input type="hidden" name="${key}" value="${String(value).replace(/"/g, "&quot;")}" />`).join("");
      const html = `
<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Redirecting to eSewa</title>
  </head>
  <body style="font-family: Arial, sans-serif; padding: 24px;">
    <p>Redirecting to eSewa payment...</p>
    <form id="esewaForm" action="${form.paymentUrl}" method="POST">
      ${hiddenInputs}
      <noscript><button type="submit">Continue</button></noscript>
    </form>
    <script>document.getElementById("esewaForm").submit();</script>
  </body>
</html>`;
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      return res.send(html);
    } catch {
      return res.status(500).send("Unable to start checkout");
    }
  });
  app.post("/api/payments/khalti/initiate", authMiddleware, async (req, res) => {
    const input = parseBody(initiateKhaltiSchema, req.body, res);
    if (!input) return;
    try {
      const orderId = input.orderId;
      const returnUrl = input.returnUrl;
      const websiteUrl = input.websiteUrl;
      const order = await db.prepare(`
        SELECT *
        FROM orders
        WHERE id = ? AND buyer_id = ? AND payment_method = 'khalti'
      `).get(orderId, req.userId);
      if (!order) return res.status(404).json({ error: "Order not found" });
      if (order.payment_status === "completed") {
        return res.status(400).json({ error: "Payment is already completed for this order" });
      }
      const initiated = await initiateKhaltiPayment({ order, returnUrl, websiteUrl });
      await db.prepare(`
        UPDATE orders
        SET payment_reference = ?, payment_provider_data = ?, updated_at = NOW()
        WHERE id = ?
      `).run(
        initiated.pidx,
        JSON.stringify({
          khaltiInitiatedAt: (/* @__PURE__ */ new Date()).toISOString(),
          returnUrl,
          websiteUrl,
          paymentUrl: initiated.paymentUrl,
          raw: initiated.raw
        }),
        order.id
      );
      queuePaymentStatusEvent(order.id, "khalti_initiate");
      return res.json({
        orderId: order.id,
        orderNumber: order.order_number,
        paymentMethod: "khalti",
        pidx: initiated.pidx,
        paymentUrl: initiated.paymentUrl,
        expiresAt: initiated.expiresAt
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to initiate Khalti payment";
      return res.status(400).json({ error: message });
    }
  });
  app.post("/api/payments/verify", authMiddleware, async (req, res) => {
    const input = parseBody(verifyPaymentSchema, req.body, res);
    if (!input) return;
    try {
      const orderId = input.orderId;
      const order = await db.prepare(`
        SELECT *
        FROM orders
        WHERE id = ? AND buyer_id = ?
      `).get(orderId, req.userId);
      if (!order) return res.status(404).json({ error: "Order not found" });
      if (order.payment_method === "esewa") {
        const reference = input.transactionUuid || "";
        if (reference && reference !== order.payment_reference) {
          await db.prepare("UPDATE orders SET payment_reference = ?, updated_at = NOW() WHERE id = ?").run(reference, order.id);
          order.payment_reference = reference;
        }
        const verification = await verifyEsewaPayment({
          orderId: order.payment_reference || order.id,
          totalAmount: Number(order.total_amount)
        });
        if (verification.status === "completed") {
          await markOrderPaymentCompleted(db, {
            orderId: order.id,
            provider: "esewa",
            reference: verification.reference,
            payload: verification.payload,
            eventType: "manual_verify"
          });
        } else if (verification.status === "failed") {
          await markOrderPaymentFailed(db, {
            orderId: order.id,
            provider: "esewa",
            reason: verification.message || "eSewa verification failed",
            payload: verification.payload,
            eventType: "manual_verify"
          });
        }
      } else {
        const pidx = input.pidx || "";
        const resolvedPidx = pidx || order.payment_reference;
        if (!resolvedPidx) {
          return res.status(400).json({ error: "Khalti pidx is required. Initiate payment first." });
        }
        if (resolvedPidx !== order.payment_reference) {
          await db.prepare("UPDATE orders SET payment_reference = ?, updated_at = NOW() WHERE id = ?").run(resolvedPidx, order.id);
          order.payment_reference = resolvedPidx;
        }
        const verification = await verifyKhaltiPayment(resolvedPidx);
        if (verification.status === "completed") {
          await markOrderPaymentCompleted(db, {
            orderId: order.id,
            provider: "khalti",
            reference: verification.reference,
            payload: verification.payload,
            eventType: "manual_verify"
          });
        } else if (verification.status === "failed") {
          await markOrderPaymentFailed(db, {
            orderId: order.id,
            provider: "khalti",
            reason: verification.message || "Khalti verification failed",
            payload: verification.payload,
            eventType: "manual_verify"
          });
        }
      }
      const latestOrder = await db.prepare("SELECT * FROM orders WHERE id = ?").get(order.id);
      queuePaymentStatusEvent(order.id, "manual_verify");
      return res.json({ order: latestOrder });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Payment verification failed";
      return res.status(400).json({ error: message });
    }
  });
  async function handleEsewaCallback(req, res) {
    try {
      const encodedPayload = typeof req.body?.data === "string" ? req.body.data : typeof req.query?.data === "string" ? req.query.data : "";
      let decodedPayload: any = {};
      if (encodedPayload) {
        try {
          const decodedText = Buffer.from(encodedPayload, "base64").toString("utf8");
          decodedPayload = JSON.parse(decodedText);
        } catch {
          decodedPayload = {};
        }
      }
      const transactionUuid = typeof decodedPayload.transaction_uuid === "string" ? decodedPayload.transaction_uuid : typeof req.body?.transaction_uuid === "string" ? req.body.transaction_uuid : typeof req.query?.transaction_uuid === "string" ? req.query.transaction_uuid : "";
      if (!transactionUuid) return res.status(400).json({ error: "transaction_uuid is required" });
      const order = await db.prepare(`
        SELECT *
        FROM orders
        WHERE id = ? OR payment_reference = ?
      `).get(transactionUuid, transactionUuid);
      if (!order) return res.status(404).json({ error: "Order not found" });
      const verification = await verifyEsewaPayment({
        orderId: transactionUuid,
        totalAmount: Number(order.total_amount)
      });
      if (verification.status === "completed") {
        await markOrderPaymentCompleted(db, {
          orderId: order.id,
          provider: "esewa",
          reference: verification.reference,
          payload: {
            callback: decodedPayload,
            verification: verification.payload
          },
          eventType: "callback"
        });
      } else if (verification.status === "failed") {
        await markOrderPaymentFailed(db, {
          orderId: order.id,
          provider: "esewa",
          reason: verification.message || "eSewa callback verification failed",
          payload: {
            callback: decodedPayload,
            verification: verification.payload
          },
          eventType: "callback"
        });
      }
      const latestOrder = await db.prepare("SELECT * FROM orders WHERE id = ?").get(order.id);
      queuePaymentStatusEvent(order.id, "esewa_callback");
      return res.json({
        status: latestOrder?.payment_status || "pending",
        orderId: order.id,
        orderNumber: order.order_number
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to process eSewa callback";
      return res.status(400).json({ error: message });
    }
  }
  app.get("/api/payments/esewa/callback", handleEsewaCallback);
  app.post("/api/payments/esewa/callback", handleEsewaCallback);
  app.post("/api/payments/khalti/webhook", async (req, res) => {
    try {
      const webhookSecret = process.env.KHALTI_WEBHOOK_SECRET?.trim();
      if (webhookSecret) {
        const signature = req.header("x-khalti-signature") || req.header("x-signature") || "";
        const rawBody = (req as any).rawBody;
        if (!signature || !rawBody || !verifyKhaltiWebhookSignature(rawBody, signature, webhookSecret)) {
          return res.status(401).json({ error: "Invalid Khalti webhook signature" });
        }
      }
      const pidx = typeof req.body?.pidx === "string" ? req.body.pidx.trim() : "";
      const purchaseOrderId = typeof req.body?.purchase_order_id === "string" ? req.body.purchase_order_id.trim() : "";
      if (!pidx && !purchaseOrderId) {
        return res.status(400).json({ error: "pidx or purchase_order_id is required" });
      }
      let order: any = null;
      if (purchaseOrderId) {
        order = await db.prepare("SELECT * FROM orders WHERE id = ?").get(purchaseOrderId);
      }
      if (!order && pidx) {
        order = await db.prepare("SELECT * FROM orders WHERE payment_reference = ?").get(pidx);
      }
      if (!order) return res.status(404).json({ error: "Order not found" });
      const resolvedPidx = pidx || order.payment_reference;
      if (!resolvedPidx) {
        return res.status(400).json({ error: "Unable to resolve Khalti pidx for order" });
      }
      if (resolvedPidx !== order.payment_reference) {
        await db.prepare("UPDATE orders SET payment_reference = ?, updated_at = NOW() WHERE id = ?").run(resolvedPidx, order.id);
      }
      const verification = await verifyKhaltiPayment(resolvedPidx);
      if (verification.status === "completed") {
        await markOrderPaymentCompleted(db, {
          orderId: order.id,
          provider: "khalti",
          reference: verification.reference,
          payload: {
            webhook: req.body,
            verification: verification.payload
          },
          eventType: "webhook"
        });
      } else if (verification.status === "failed") {
        await markOrderPaymentFailed(db, {
          orderId: order.id,
          provider: "khalti",
          reason: verification.message || "Khalti webhook verification failed",
          payload: {
            webhook: req.body,
            verification: verification.payload
          },
          eventType: "webhook"
        });
      } else {
        await db.prepare(`
          INSERT INTO payment_events (id, order_id, provider, event_type, status, payload, created_at, processed_at)
          VALUES (?, ?, 'khalti', 'webhook', 'pending', ?, NOW(), NOW())
        `).run(uuidv4(), order.id, JSON.stringify({ webhook: req.body, verification: verification.payload || {} }));
      }
      queuePaymentStatusEvent(order.id, "khalti_webhook");
      return res.json({ ok: true });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to process Khalti webhook";
      return res.status(400).json({ error: message });
    }
  });
  app.post("/api/payments/reconcile", authMiddleware, async (req, res) => {
    try {
      const expireMinutes = Math.max(5, Number(process.env.PAYMENT_PENDING_EXPIRE_MINUTES) || 60);
      const now = Date.now();
      const orders = await db.prepare(`
        SELECT *
        FROM orders
        WHERE buyer_id = ? AND payment_status = 'pending'
        ORDER BY created_at ASC
      `).all(req.userId);
      const results: { orderId: string; result: string }[] = [];
      for (const order of orders) {
        const createdAt = Date.parse(order.created_at);
        if (Number.isFinite(createdAt) && now - createdAt > expireMinutes * 60 * 1e3) {
          await markOrderPaymentFailed(db, {
            orderId: order.id,
            provider: order.payment_method,
            reason: `Payment window expired after ${expireMinutes} minutes`,
            payload: { source: "user_reconcile_timeout" },
            eventType: "reconciliation"
          });
          queuePaymentStatusEvent(order.id, "user_reconcile_timeout");
          results.push({ orderId: order.id, result: "expired" });
          continue;
        }
        const output = await reconcileOrderPayment(db, order);
        queuePaymentStatusEvent(output.orderId, "user_reconcile");
        results.push({ orderId: output.orderId, result: output.result });
      }
      return res.json({ reconciled: results.length, results });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Reconciliation failed";
      return res.status(400).json({ error: message });
    }
  });
  app.post("/api/internal/payments/reconcile", async (req, res) => {
    try {
      const reconcileToken = process.env.PAYMENT_RECONCILE_TOKEN?.trim();
      const providedToken = req.header("x-reconcile-token")?.trim();
      if (!reconcileToken || providedToken !== reconcileToken) {
        return res.status(401).json({ error: "Unauthorized reconcile request" });
      }
      const limit = Math.max(1, Math.min(500, Number(req.body?.limit) || 100));
      const expireMinutes = Math.max(5, Number(process.env.PAYMENT_PENDING_EXPIRE_MINUTES) || 60);
      const now = Date.now();
      const orders = await db.prepare(`
        SELECT *
        FROM orders
        WHERE payment_status = 'pending'
        ORDER BY created_at ASC
        LIMIT ?
      `).all(limit);
      const results: { orderId: string; result: string }[] = [];
      for (const order of orders) {
        const createdAt = Date.parse(order.created_at);
        if (Number.isFinite(createdAt) && now - createdAt > expireMinutes * 60 * 1e3) {
          await markOrderPaymentFailed(db, {
            orderId: order.id,
            provider: order.payment_method,
            reason: `Payment window expired after ${expireMinutes} minutes`,
            payload: { source: "internal_reconcile_timeout" },
            eventType: "reconciliation"
          });
          queuePaymentStatusEvent(order.id, "internal_reconcile_timeout");
          results.push({ orderId: order.id, result: "expired" });
          continue;
        }
        const output = await reconcileOrderPayment(db, order);
        queuePaymentStatusEvent(output.orderId, "internal_reconcile");
        results.push({ orderId: output.orderId, result: output.result });
      }
      return res.json({ reconciled: results.length, results });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Internal reconciliation failed";
      return res.status(400).json({ error: message });
    }
  });
  app.get("/api/chats", authMiddleware, async (req, res) => {
    const chats = await db.prepare(`
      SELECT c.*,
        CASE WHEN c.participant1_id = ? THEN u2.name ELSE u1.name END as other_name,
        CASE WHEN c.participant1_id = ? THEN u2.avatar_url ELSE u1.avatar_url END as other_avatar,
        CASE WHEN c.participant1_id = ? THEN u2.id ELSE u1.id END as other_id,
        CASE WHEN c.participant1_id = ? THEN u2.last_seen_at ELSE u1.last_seen_at END as other_last_seen,
        b.title as book_title, b.price as book_price, b.image_url as book_image,
        (SELECT COUNT(*) FROM messages m WHERE m.chat_id = c.id AND m.sender_id != ? AND m.is_read = 0) as unread_count
      FROM chats c
        JOIN users u1 ON c.participant1_id = u1.id
        JOIN users u2 ON c.participant2_id = u2.id
        LEFT JOIN books b ON c.book_id = b.id
      WHERE c.participant1_id = ? OR c.participant2_id = ?
      ORDER BY c.last_message_at DESC
    `).all(req.userId, req.userId, req.userId, req.userId, req.userId, req.userId, req.userId);
    const hydratedChats = chats.map((chat) => {
      const sockets = ioUserSockets.get(chat.other_id);
      const isOnline = Boolean(sockets && sockets.size);
      return {
        ...chat,
        other_online: isOnline ? 1 : 0,
        other_last_seen: chat.other_last_seen || null,
      };
    });
    res.json({ chats: hydratedChats });
  });
  app.get("/api/chats/:id/messages", authMiddleware, async (req, res) => {
    const chat = await db.prepare(
      "SELECT id, participant1_id, participant2_id FROM chats WHERE id = ? AND (participant1_id = ? OR participant2_id = ?)"
    ).get(req.params.id, req.userId, req.userId);
    if (!chat) return res.status(404).json({ error: "Chat not found" });
    const limitNumber = Math.max(20, Math.min(300, Math.floor(toNumber(req.query.limit, 100))));
    const beforeRaw = String(req.query.before || "").trim();
    const beforeMillis = beforeRaw ? Date.parse(beforeRaw) : Number.NaN;
    const hasBeforeCursor = Number.isFinite(beforeMillis);
    const beforeCursor = hasBeforeCursor ? new Date(beforeMillis).toISOString() : "";
    const queryParams = hasBeforeCursor ? [chat.id, beforeCursor, limitNumber + 1] : [chat.id, limitNumber + 1];
    const messagesRaw = await db.prepare(`
      SELECT m.*, u.name as sender_name, u.avatar_url as sender_avatar
      FROM messages m JOIN users u ON m.sender_id = u.id
      WHERE m.chat_id = ? ${hasBeforeCursor ? "AND m.created_at < ?" : ""}
      ORDER BY m.created_at DESC
      LIMIT ?
    `).all(...queryParams);
    const hasMore = messagesRaw.length > limitNumber;
    const visibleRows = hasMore ? messagesRaw.slice(0, limitNumber) : messagesRaw;
    const messages = visibleRows.reverse().map((row) => mapChatMessageForResponse(row));
    const readResult = await db.prepare("UPDATE messages SET is_read = 1 WHERE chat_id = ? AND sender_id != ? AND is_read = 0").run(chat.id, req.userId);
    await db.prepare("UPDATE users SET last_seen_at = NOW(), updated_at = NOW() WHERE id = ?").run(req.userId);
    if (readResult?.changes > 0) {
      const otherId = chat.participant1_id === req.userId ? chat.participant2_id : chat.participant1_id;
      broadcastToUser(otherId, {
        type: "messages_read",
        chatId: chat.id,
        readerId: req.userId,
        readAt: new Date().toISOString(),
      });
    }
    res.json({ messages, hasMore });
  });
  app.post("/api/chats", authMiddleware, async (req, res) => {
    const input = parseBody(createChatSchema, req.body, res);
    if (!input) return;
    const { recipientId, bookId, message } = input;
    const recipient = await db.prepare("SELECT id FROM users WHERE id = ? OR user_id = ?").get(recipientId, recipientId);
    if (!recipient) return res.status(404).json({ error: "Recipient not found" });
    const resolvedRecipientId = recipient.id;
    if (resolvedRecipientId === req.userId) {
      return res.status(400).json({ error: "Cannot start a chat with yourself" });
    }
    const book = await db.prepare("SELECT id, seller_id FROM books WHERE id = ?").get(bookId);
    if (!book) return res.status(404).json({ error: "Book not found" });
    if (req.userId !== book.seller_id && resolvedRecipientId !== book.seller_id) {
      return res.status(400).json({ error: "Chat must include the book seller" });
    }
    const initialMessage = typeof message === "string" ? message.trim() : "";
    let chat = await db.prepare(`
      SELECT * FROM chats WHERE book_id = ? AND
        ((participant1_id = ? AND participant2_id = ?) OR (participant1_id = ? AND participant2_id = ?))
    `).get(bookId, req.userId, resolvedRecipientId, resolvedRecipientId, req.userId);
    if (!chat) {
      const chatId = uuidv4();
      await db.prepare("INSERT INTO chats (id, participant1_id, participant2_id, book_id, last_message) VALUES (?, ?, ?, ?, ?)").run(chatId, req.userId, resolvedRecipientId, bookId, initialMessage);
      chat = await db.prepare("SELECT * FROM chats WHERE id = ?").get(chatId);
    }
    if (initialMessage) {
      await db.prepare("INSERT INTO messages (id, chat_id, sender_id, content) VALUES (?, ?, ?, ?)").run(uuidv4(), chat.id, req.userId, initialMessage);
      await db.prepare("UPDATE chats SET last_message = ?, last_message_at = NOW() WHERE id = ?").run(initialMessage, chat.id);
    }
    res.json({ chatId: chat.id });
  });
  app.post("/api/chats/:id/image", authMiddleware, imageUpload.single("image"), async (req, res) => {
    const chat = await db.prepare(
      "SELECT * FROM chats WHERE id = ? AND (participant1_id = ? OR participant2_id = ?)"
    ).get(req.params.id, req.userId, req.userId);
    if (!chat) return res.status(404).json({ error: "Chat not found" });
    if (!req.file?.buffer) return res.status(400).json({ error: "Image file is required" });

    const formatInfo = detectImageFormat(req.file.buffer);
    if (!formatInfo) return res.status(400).json({ error: "Invalid image file" });

    const filename = `chat-${req.params.id}-${Date.now()}-${uuidv4()}.${formatInfo.ext}`;
    const saved = await compressAndSaveImage(req.file.buffer, "chats", filename);
    const clientOriginalSize = Math.max(0, Math.floor(toNumber(req.body?.originalSize, 0)));
    const originalSize = clientOriginalSize > 0 ? Math.max(clientOriginalSize, saved.originalSize) : saved.originalSize;
    const compressedSize = saved.compressedSize;
    const msgId = uuidv4();
    await db.prepare(
      "INSERT INTO messages (id, chat_id, sender_id, content, message_type, original_size, compressed_size, reply_to_message_id, reply_preview) VALUES (?, ?, ?, ?, 'image', ?, ?, '', '')"
    ).run(msgId, req.params.id, req.userId, saved.path, originalSize, compressedSize);

    await db.prepare("UPDATE chats SET last_message = ?, last_message_at = NOW() WHERE id = ?").run("[IMG] Photo", req.params.id);

    const otherId = chat.participant1_id === req.userId ? chat.participant2_id : chat.participant1_id;
    const sender = await db.prepare("SELECT name FROM users WHERE id = ?").get(req.userId);
    await db.prepare(
      "INSERT INTO notifications (id, user_id, icon, title, message, type, reference_id) VALUES (?, ?, 'MSG', 'New Message', ?, 'chat', ?)"
    ).run(uuidv4(), otherId, `${sender.name}: Photo`, req.params.id);

    const messagePayload = mapChatMessageForResponse({
      id: msgId,
      content: saved.path,
      image_url: saved.path,
      original_size: originalSize,
      compressed_size: compressedSize,
      message_type: "image",
      sender_id: req.userId,
      sender_name: sender.name,
      is_read: 0,
      is_deleted: 0,
      reaction_json: "{}",
      reply_to_message_id: "",
      reply_preview: "",
      edited_at: "",
      deleted_at: "",
      created_at: new Date().toISOString(),
    });

    broadcastToUser(otherId, {
      type: "new_message",
      chatId: req.params.id,
      message: messagePayload,
    });

    const recipientData = await db.prepare("SELECT push_token, notifications_enabled FROM users WHERE id = ?").get(otherId);
    if (recipientData && recipientData.notifications_enabled === 1 && recipientData.push_token) {
      await sendFirebasePush({
        tokens: [recipientData.push_token],
        title: `New message from ${sender.name}`,
        body: "Photo",
        data: { type: "chat", chatId: req.params.id }
      }).catch(() => { });
    }

    res.status(201).json({
      id: msgId,
      imageUrl: saved.path,
      originalSize,
      compressedSize,
      message: messagePayload,
    });
  });
  app.post("/api/chats/:id/messages", authMiddleware, async (req, res) => {
    const input = parseBody(sendChatMessageSchema, req.body, res);
    if (!input) return;
    const normalizedContent = input.content;
    const type = input.type === "image" ? "image" : "text";
    const chat = await db.prepare(
      "SELECT * FROM chats WHERE id = ? AND (participant1_id = ? OR participant2_id = ?)"
    ).get(req.params.id, req.userId, req.userId);
    if (!chat) return res.status(404).json({ error: "Chat not found" });

    let replyToMessageId = "";
    let replyPreview = "";
    if (input.replyToMessageId) {
      const repliedMessage = await db.prepare(
        "SELECT id, content, message_type, is_deleted FROM messages WHERE id = ? AND chat_id = ?"
      ).get(input.replyToMessageId, req.params.id);
      if (repliedMessage) {
        replyToMessageId = repliedMessage.id;
        if (toNumber(repliedMessage.is_deleted) === 1) {
          replyPreview = "Message deleted";
        } else if (String(repliedMessage.message_type || "text") === "image") {
          replyPreview = "Photo";
        } else {
          replyPreview = String(repliedMessage.content || "").slice(0, 80);
        }
      }
    }

    const msgId = uuidv4();
    await db.prepare(
      "INSERT INTO messages (id, chat_id, sender_id, content, message_type, reply_to_message_id, reply_preview) VALUES (?, ?, ?, ?, ?, ?, ?)"
    ).run(msgId, req.params.id, req.userId, normalizedContent, type, replyToMessageId, replyPreview);

    const chatPreview = type === "image" ? "[IMG] Photo" : normalizedContent;
    await db.prepare("UPDATE chats SET last_message = ?, last_message_at = NOW() WHERE id = ?").run(chatPreview, req.params.id);

    const otherId = chat.participant1_id === req.userId ? chat.participant2_id : chat.participant1_id;
    const sender = await db.prepare("SELECT name FROM users WHERE id = ?").get(req.userId);
    const notificationBody = type === "image" ? `${sender.name}: Photo` : `${sender.name}: ${normalizedContent.substring(0, 50)}`;
    await db.prepare(
      "INSERT INTO notifications (id, user_id, icon, title, message, type, reference_id) VALUES (?, ?, 'MSG', 'New Message', ?, 'chat', ?)"
    ).run(uuidv4(), otherId, notificationBody, req.params.id);

    const messagePayload = mapChatMessageForResponse({
      id: msgId,
      content: normalizedContent,
      image_url: type === "image" ? normalizedContent : "",
      message_type: type,
      sender_id: req.userId,
      sender_name: sender.name,
      is_read: 0,
      is_deleted: 0,
      reaction_json: "{}",
      reply_to_message_id: replyToMessageId,
      reply_preview: replyPreview,
      edited_at: "",
      deleted_at: "",
      created_at: new Date().toISOString(),
    });

    broadcastToUser(otherId, {
      type: "new_message",
      chatId: req.params.id,
      message: messagePayload,
    });

    const recipientData = await db.prepare("SELECT push_token, notifications_enabled FROM users WHERE id = ?").get(otherId);
    if (recipientData && recipientData.notifications_enabled === 1 && recipientData.push_token) {
      await sendFirebasePush({
        tokens: [recipientData.push_token],
        title: `New message from ${sender.name}`,
        body: type === "image" ? "Photo" : normalizedContent,
        data: { type: "chat", chatId: req.params.id },
      }).catch(() => { });
    }

    res.json({ id: msgId, message: messagePayload });
  });

  app.put("/api/chats/:id/messages/:messageId", authMiddleware, async (req, res) => {
    const input = parseBody(editChatMessageSchema, req.body, res);
    if (!input) return;
    const chat = await db.prepare("SELECT * FROM chats WHERE id = ? AND (participant1_id = ? OR participant2_id = ?)").get(req.params.id, req.userId, req.userId);
    if (!chat) return res.status(404).json({ error: "Chat not found" });

    const message = await db.prepare("SELECT * FROM messages WHERE id = ? AND chat_id = ?").get(req.params.messageId, req.params.id);
    if (!message) return res.status(404).json({ error: "Message not found" });
    if (message.sender_id !== req.userId) return res.status(403).json({ error: "You can edit only your own messages" });
    if (toNumber(message.is_deleted) === 1) return res.status(400).json({ error: "Deleted messages cannot be edited" });

    await db.prepare("UPDATE messages SET content = ?, edited_at = NOW() WHERE id = ? AND chat_id = ?").run(input.content, req.params.messageId, req.params.id);

    const latest = await db.prepare("SELECT id FROM messages WHERE chat_id = ? ORDER BY created_at DESC LIMIT 1").get(req.params.id);
    if (latest?.id === req.params.messageId) {
      await db.prepare("UPDATE chats SET last_message = ?, last_message_at = NOW() WHERE id = ?").run(input.content, req.params.id);
    }

    const updatedMessage = await db.prepare(`
      SELECT m.*, u.name as sender_name, u.avatar_url as sender_avatar
      FROM messages m JOIN users u ON u.id = m.sender_id
      WHERE m.id = ? AND m.chat_id = ?
    `).get(req.params.messageId, req.params.id);
    const mappedMessage = mapChatMessageForResponse(updatedMessage);

    const otherId = chat.participant1_id === req.userId ? chat.participant2_id : chat.participant1_id;
    broadcastToUser(otherId, {
      type: "message_updated",
      chatId: req.params.id,
      messageId: req.params.messageId,
      message: mappedMessage,
    });

    res.json({ message: mappedMessage });
  });

  app.delete("/api/chats/:id/messages/:messageId", authMiddleware, async (req, res) => {
    const chat = await db.prepare("SELECT * FROM chats WHERE id = ? AND (participant1_id = ? OR participant2_id = ?)").get(req.params.id, req.userId, req.userId);
    if (!chat) return res.status(404).json({ error: "Chat not found" });

    const message = await db.prepare("SELECT * FROM messages WHERE id = ? AND chat_id = ?").get(req.params.messageId, req.params.id);
    if (!message) return res.status(404).json({ error: "Message not found" });
    if (message.sender_id !== req.userId) return res.status(403).json({ error: "You can delete only your own messages" });

    if (toNumber(message.is_deleted) !== 1) {
      await db.prepare(
        "UPDATE messages SET is_deleted = 1, deleted_at = NOW(), content = '', message_type = 'text', reaction_json = '{}' WHERE id = ? AND chat_id = ?"
      ).run(req.params.messageId, req.params.id);
    }

    const latest = await db.prepare("SELECT id FROM messages WHERE chat_id = ? ORDER BY created_at DESC LIMIT 1").get(req.params.id);
    if (latest?.id === req.params.messageId) {
      await db.prepare("UPDATE chats SET last_message = ?, last_message_at = NOW() WHERE id = ?").run("Message deleted", req.params.id);
    }

    const updatedMessage = await db.prepare(`
      SELECT m.*, u.name as sender_name, u.avatar_url as sender_avatar
      FROM messages m JOIN users u ON u.id = m.sender_id
      WHERE m.id = ? AND m.chat_id = ?
    `).get(req.params.messageId, req.params.id);
    const mappedMessage = mapChatMessageForResponse(updatedMessage);

    const otherId = chat.participant1_id === req.userId ? chat.participant2_id : chat.participant1_id;
    broadcastToUser(otherId, {
      type: "message_deleted",
      chatId: req.params.id,
      messageId: req.params.messageId,
      message: mappedMessage,
    });

    res.json({ message: mappedMessage });
  });

  app.post("/api/chats/:id/messages/:messageId/reaction", authMiddleware, async (req, res) => {
    const input = parseBody(reactChatMessageSchema, req.body, res);
    if (!input) return;
    const chat = await db.prepare("SELECT * FROM chats WHERE id = ? AND (participant1_id = ? OR participant2_id = ?)").get(req.params.id, req.userId, req.userId);
    if (!chat) return res.status(404).json({ error: "Chat not found" });

    const message = await db.prepare("SELECT * FROM messages WHERE id = ? AND chat_id = ?").get(req.params.messageId, req.params.id);
    if (!message) return res.status(404).json({ error: "Message not found" });

    const reactionByUser = parseReactionJson(message.reaction_json);
    const emoji = (input.emoji || "").trim();
    const userId = req.userId!;
    if (!emoji || reactionByUser[userId] === emoji) {
      delete reactionByUser[userId];
    } else {
      reactionByUser[userId] = emoji;
    }

    await db.prepare("UPDATE messages SET reaction_json = ? WHERE id = ? AND chat_id = ?").run(
      serializeReactionJson(reactionByUser),
      req.params.messageId,
      req.params.id,
    );

    const updatedMessage = await db.prepare(`
      SELECT m.*, u.name as sender_name, u.avatar_url as sender_avatar
      FROM messages m JOIN users u ON u.id = m.sender_id
      WHERE m.id = ? AND m.chat_id = ?
    `).get(req.params.messageId, req.params.id);
    const mappedMessage = mapChatMessageForResponse(updatedMessage);

    const otherId = chat.participant1_id === req.userId ? chat.participant2_id : chat.participant1_id;
    broadcastToUser(otherId, {
      type: "message_reaction",
      chatId: req.params.id,
      messageId: req.params.messageId,
      message: mappedMessage,
    });

    res.json({ message: mappedMessage });
  });

  app.post("/api/chats/:id/messages/:messageId/forward", authMiddleware, async (req, res) => {
    const input = parseBody(forwardChatMessageSchema, req.body, res);
    if (!input) return;

    const sourceChat = await db.prepare("SELECT * FROM chats WHERE id = ? AND (participant1_id = ? OR participant2_id = ?)").get(req.params.id, req.userId, req.userId);
    if (!sourceChat) return res.status(404).json({ error: "Source chat not found" });

    const targetChat = await db.prepare("SELECT * FROM chats WHERE id = ? AND (participant1_id = ? OR participant2_id = ?)").get(input.targetChatId, req.userId, req.userId);
    if (!targetChat) return res.status(404).json({ error: "Target chat not found" });

    const message = await db.prepare("SELECT * FROM messages WHERE id = ? AND chat_id = ?").get(req.params.messageId, req.params.id);
    if (!message) return res.status(404).json({ error: "Message not found" });
    if (toNumber(message.is_deleted) === 1) return res.status(400).json({ error: "Deleted messages cannot be forwarded" });

    const forwardedType = String(message.message_type || "text") === "image" ? "image" : "text";
    const forwardedContent = String(message.content || "").trim();
    if (!forwardedContent) return res.status(400).json({ error: "Message content unavailable for forwarding" });

    const msgId = uuidv4();
    await db.prepare(
      "INSERT INTO messages (id, chat_id, sender_id, content, message_type, reply_to_message_id, reply_preview) VALUES (?, ?, ?, ?, ?, '', 'Forwarded')"
    ).run(msgId, targetChat.id, req.userId, forwardedContent, forwardedType);

    const previewText = forwardedType === "image" ? "[IMG] Photo" : forwardedContent;
    await db.prepare("UPDATE chats SET last_message = ?, last_message_at = NOW() WHERE id = ?").run(previewText, targetChat.id);

    const sender = await db.prepare("SELECT name FROM users WHERE id = ?").get(req.userId);
    const forwardedMessage = mapChatMessageForResponse({
      id: msgId,
      content: forwardedContent,
      image_url: forwardedType === "image" ? forwardedContent : "",
      message_type: forwardedType,
      sender_id: req.userId,
      sender_name: sender?.name || "User",
      is_read: 0,
      is_deleted: 0,
      reaction_json: "{}",
      reply_to_message_id: "",
      reply_preview: "Forwarded",
      edited_at: "",
      deleted_at: "",
      created_at: new Date().toISOString(),
    });

    const otherId = targetChat.participant1_id === req.userId ? targetChat.participant2_id : targetChat.participant1_id;
    broadcastToUser(otherId, {
      type: "new_message",
      chatId: targetChat.id,
      message: forwardedMessage,
    });

    res.status(201).json({ chatId: targetChat.id, message: forwardedMessage });
  });
  async function refreshSellerReviewStats(userId) {
    const avg = await db.prepare("SELECT AVG(rating) as avg_rating, COUNT(*) as count FROM reviews WHERE reviewed_user_id = ?").get(userId);
    await db.prepare("UPDATE users SET rating = ?, review_count = ? WHERE id = ?").run(avg?.count ? Math.round((avg.avg_rating || 0) * 10) / 10 : 0, avg?.count || 0, userId);
  }
  app.post("/api/reviews", authMiddleware, async (req, res) => {
    const { bookId, userId, rating, comment } = req.body;
    const ratingValue = Number(rating);
    if (!Number.isFinite(ratingValue) || ratingValue !== 5) {
      return res.status(400).json({ error: "Rating must be exactly 5 stars" });
    }
    const targetSellerId = String(req.body.userId || "");
    const currentUserId = (req as any).userId;
    if (targetSellerId === currentUserId) {
      return res.status(400).json({ error: "You cannot review yourself." });
    }
    const existing = await db.prepare("SELECT id FROM reviews WHERE reviewer_id = ? AND reviewed_user_id = ? LIMIT 1").get(currentUserId, targetSellerId) as any;
    if (existing) {
      await db.prepare("UPDATE reviews SET rating = ?, comment = ?, book_id = COALESCE(?, book_id) WHERE id = ? AND reviewer_id = ?").run(ratingValue, comment || "", bookId || null, existing.id, currentUserId);
      await refreshSellerReviewStats(targetSellerId);
      return res.json({ message: "Review updated!" });
    }
    await db.prepare("INSERT INTO reviews (id, reviewer_id, reviewed_user_id, book_id, rating, comment) VALUES (?, ?, ?, ?, ?, ?)").run(uuidv4(), currentUserId, targetSellerId, bookId || null, ratingValue, comment || "");
    await refreshSellerReviewStats(targetSellerId);
    res.status(201).json({ message: "Review posted!" });
  });
  app.put("/api/reviews/:id", authMiddleware, async (req, res) => {
    const { rating, comment } = req.body;
    const ratingValue = Number(rating);
    if (!Number.isFinite(ratingValue) || ratingValue !== 5) {
      return res.status(400).json({ error: "Rating must be exactly 5 stars" });
    }
    const existing = await db.prepare("SELECT reviewed_user_id FROM reviews WHERE id = ? AND reviewer_id = ?").get(req.params.id, req.userId);
    if (!existing) return res.status(404).json({ error: "Review not found" });
    await db.prepare("UPDATE reviews SET rating = ?, comment = ? WHERE id = ? AND reviewer_id = ?").run(ratingValue, comment || "", req.params.id, req.userId);
    await refreshSellerReviewStats(existing.reviewed_user_id);
    res.json({ message: "Review updated" });
  });
  app.delete("/api/reviews/:id", authMiddleware, async (req, res) => {
    const existing = await db.prepare("SELECT reviewed_user_id FROM reviews WHERE id = ? AND reviewer_id = ?").get(req.params.id, req.userId);
    if (!existing) return res.status(404).json({ error: "Review not found" });
    await db.prepare("DELETE FROM reviews WHERE id = ? AND reviewer_id = ?").run(req.params.id, req.userId);
    await refreshSellerReviewStats(existing.reviewed_user_id);
    res.json({ message: "Review removed" });
  });
  app.get("/api/reviews/:userId", async (req, res) => {
    const reviewedUserId = await resolveUserId(req.params.userId);
    if (!reviewedUserId) return res.json({ reviews: [] });
    const reviews = await db.prepare(`
      SELECT r.*, u.name as reviewer_name, u.avatar_url as reviewer_avatar
      FROM reviews r JOIN users u ON r.reviewer_id = u.id
      WHERE r.reviewed_user_id = ? ORDER BY r.created_at DESC
    `).all(reviewedUserId);
    res.json({ reviews });
  });
  app.get("/api/wallet", authMiddleware, async (req, res) => {
    const user = await db.prepare("SELECT wallet_balance, wallet_pending, total_earned, total_spent FROM users WHERE id = ?").get(req.userId);
    const transactions = await db.prepare("SELECT * FROM transactions WHERE user_id = ? ORDER BY created_at DESC LIMIT 20").all(req.userId);
    res.json({ ...user, transactions });
  });
  app.post("/api/wallet/withdraw", authMiddleware, async (req, res) => {
    const { amount, method = "esewa" } = req.body;
    const user = await db.prepare("SELECT wallet_balance FROM users WHERE id = ?").get(req.userId);
    if (Number(amount) > user.wallet_balance) return res.status(400).json({ error: "Insufficient balance" });
    await db.prepare("UPDATE users SET wallet_balance = wallet_balance - ? WHERE id = ?").run(Number(amount), req.userId);
    await db.prepare("INSERT INTO transactions (id, user_id, type, amount, description, status) VALUES (?, ?, 'debit', ?, ?, 'completed')").run(uuidv4(), req.userId, Number(amount), `Withdrawal to ${method}`);
    res.json({ message: `Rs. ${amount} withdrawal to ${method} initiated!` });
  });
  app.get("/api/notifications", authMiddleware, async (req, res) => {
    const notifications = await db.prepare("SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 30").all(req.userId);
    const unreadCount = await db.prepare("SELECT COUNT(*) as count FROM notifications WHERE user_id = ? AND is_read = 0").get(req.userId);
    res.json({ notifications, unreadCount: unreadCount.count });
  });
  app.put("/api/notifications/:id/read", authMiddleware, async (req, res) => {
    const output = await db.prepare("UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?").run(req.params.id, req.userId);
    if (!output.changes) return res.status(404).json({ error: "Notification not found" });
    res.json({ message: "Notification marked as read" });
  });
  app.put("/api/notifications/read-all", authMiddleware, async (req, res) => {
    await db.prepare("UPDATE notifications SET is_read = 1 WHERE user_id = ?").run(req.userId);
    res.json({ message: "All marked as read" });
  });
  app.post("/api/notifications/push-token", authMiddleware, async (req, res) => {
    const input = parseBody(savePushTokenSchema, req.body, res);
    if (!input) return;
    await db.prepare(`
      UPDATE users
      SET push_token = ?, push_token_updated_at = NOW(), updated_at = NOW()
      WHERE id = ?
    `).run(input.token, req.userId);
    res.json({ message: "Push token saved" });
  });
  app.post("/api/reports", authMiddleware, async (req, res) => {
    const { reportedUserId, reportType, description } = req.body;
    await db.prepare("INSERT INTO reports (id, reporter_id, reported_user_id, report_type, description) VALUES (?, ?, ?, ?, ?)").run(uuidv4(), req.userId, reportedUserId || null, reportType, description || "");
    res.json({ message: "Report submitted. Our team will review." });
  });
  app.get("/api/sellers", async (req, res) => {
    const sort = req.query.sort === "sold" || req.query.sort === "recent" || req.query.sort === "rating" ? req.query.sort : "rating";
    const sellers = await db.prepare(`
      SELECT u.id, u.user_id, u.name, u.avatar_url, u.rating, u.review_count, u.total_sold,
        u.seller_level, u.is_verified, u.bio, u.location_name, u.latitude, u.longitude, u.created_at,
        (SELECT COUNT(*) FROM books b WHERE b.seller_id = u.id AND b.status = 'active') as active_books
      FROM users u WHERE u.total_sold > 0 OR (SELECT COUNT(*) FROM books b WHERE b.seller_id = u.id) > 0
      ORDER BY
        CASE WHEN ? = 'sold' THEN u.total_sold END DESC,
        CASE WHEN ? = 'recent' THEN u.created_at END DESC,
        CASE WHEN ? = 'rating' THEN u.rating END DESC,
        u.rating DESC
      LIMIT 20
    `).all(sort, sort, sort);
    res.json({ sellers: sellers.map((s) => ({ ...s, levelInfo: getSellerLevel(s.total_sold) })) });
  });
  app.get("/api/sellers/:id", async (req, res) => {
    const seller = await db.prepare(`
      SELECT u.id, u.user_id, u.name, u.avatar_url, u.rating, u.review_count, u.total_sold, u.total_bought,
        u.seller_level, u.is_verified, u.bio, u.location_name, u.instagram_url, u.created_at
      FROM users u WHERE u.id = ?
    `).get(req.params.id);
    if (!seller) return res.status(404).json({ error: "Seller not found" });
    const books = await db.prepare("SELECT * FROM books WHERE seller_id = ? AND status = 'active' ORDER BY created_at DESC").all(req.params.id);
    const reviews = await db.prepare(`
      SELECT r.*, u.name as reviewer_name, u.avatar_url as reviewer_avatar
      FROM reviews r JOIN users u ON r.reviewer_id = u.id WHERE r.reviewed_user_id = ? ORDER BY r.created_at DESC LIMIT 10
    `).all(req.params.id);
    res.json({ ...seller, levelInfo: getSellerLevel(seller.total_sold), books, reviews });
  });
  app.get("/api/my-books", authMiddleware, async (req, res) => {
    const { status } = req.query;
    let query = "SELECT * FROM books WHERE seller_id = ?";
    const params = [req.userId];
    if (status && status !== "all") {
      query += " AND status = ?";
      params.push(String(status));
    }
    query += " ORDER BY created_at DESC";
    const books = await db.prepare(query).all(...params);
    res.json({ books });
  });
  app.get("/api/badges", authMiddleware, async (req, res) => {
    const earned = await db.prepare("SELECT * FROM badges WHERE user_id = ?").all(req.userId);
    const allBadges = [
      { name: "First Sale", icon: "\xC3\xB0\xC5\xB8\xC2\x8F\xC2\xB7\xC3\xAF\xC2\xB8\xC2\x8F" },
      { name: "5 Sales", icon: "\xC3\xA2\xC2\xAD\xC2\x90" },
      { name: "Top Seller", icon: "\xC3\xB0\xC5\xB8\xC2\x8F\xE2\u20AC\xA0" },
      { name: "Speed Seller", icon: "\xC3\xA2\xC5\xA1\xC2\xA1" },
      { name: "Near Me", icon: "\xC3\xB0\xC5\xB8\xE2\u20AC\u0153\xC2\x8D" },
      { name: "Verified", icon: "\xC3\xA2\xC5\u201C\xE2\u20AC\u0153" },
      { name: "25 Sales", icon: "\xC3\xB0\xC5\xB8\xC5\xBD\xC2\xAF" },
      { name: "Hotel", icon: "\xC3\xB0\xC5\xB8\xC2\x8F\xC2\xA8" },
      { name: "First Purchase", icon: "\xC3\xB0\xC5\xB8\xE2\u20AC\xBA\xC2\x8D\xC3\xAF\xC2\xB8\xC2\x8F" },
      { name: "Book Lover", icon: "\xC3\xB0\xC5\xB8\xE2\u20AC\u0153\xC5\xA1" }
    ];
    const result = allBadges.map((b) => ({
      ...b,
      earned: earned.some((e) => e.badge_name === b.name)
    }));
    res.json({ badges: result });
  });
  app.get("/api/stats", async (req, res) => {
    const totalBooks = await db.prepare("SELECT COUNT(*) as c FROM books WHERE status = 'active'").get();
    const totalUsers = await db.prepare("SELECT COUNT(*) as c FROM users").get();
    const totalSold = await db.prepare("SELECT COUNT(*) as c FROM books WHERE status = 'sold'").get();
    res.json({ activeBooks: totalBooks.c, users: totalUsers.c, soldBooks: totalSold.c });
  });
  app.put("/api/location", authMiddleware, async (req, res) => {
    const input = parseBody(updateLocationSchema, req.body, res);
    if (!input) return;
    const { latitude, longitude, locationName } = input;
    await db.prepare("UPDATE users SET latitude = ?, longitude = ?, location_name = COALESCE(?, location_name) WHERE id = ?").run(latitude, longitude, locationName, req.userId);
    await db.prepare(`
      INSERT INTO location_history (id, user_id, latitude, longitude, location_name, source)
      VALUES (?, ?, ?, ?, ?, 'app')
    `).run(uuidv4(), req.userId, latitude, longitude, locationName || "");
    res.json({ message: "Location updated" });
  });

  app.get("/healthz", (_req, res) => {
    res.json({
      status: "ok",
      uptime: Math.round(process.uptime()),
      timestamp: (/* @__PURE__ */ new Date()).toISOString()
    });
  });
  app.get("/readyz", async (_req, res) => {
    try {
      await db.prepare("SELECT 1 as ok").get();
      res.json({ status: "ready", timestamp: (/* @__PURE__ */ new Date()).toISOString() });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Readiness check failed";
      res.status(503).json({ status: "not_ready", error: message });
    }
  });
  app.get("/metrics", async (_req, res) => {
    try {
      const users = await db.prepare("SELECT COUNT(*) as count FROM users").get();
      const books = await db.prepare("SELECT COUNT(*) as count FROM books").get();
      const orders = await db.prepare("SELECT COUNT(*) as count FROM orders").get();
      const pendingPayments = await db.prepare("SELECT COUNT(*) as count FROM orders WHERE payment_status = 'pending'").get();
      const chats = await db.prepare("SELECT COUNT(*) as count FROM chats").get();
      const unreadMessages = await db.prepare("SELECT COUNT(*) as count FROM messages WHERE is_read = 0").get();
      return res.json({
        timestamp: (/* @__PURE__ */ new Date()).toISOString(),
        metrics: {
          users: users.count,
          books: books.count,
          orders: orders.count,
          pendingPayments: pendingPayments.count,
          chats: chats.count,
          unreadMessages: unreadMessages.count
        }
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Metrics unavailable";
      return res.status(500).json({ error: message });
    }
  });
  app.post("/api/internal/db/backup", (req, res) => {
    const backupToken = process.env.DB_BACKUP_TOKEN?.trim();
    const providedToken = req.header("x-backup-token")?.trim();
    if (!backupToken || providedToken !== backupToken) {
      return res.status(401).json({ error: "Unauthorized backup request" });
    }
    try {
      const backup = createDatabaseBackup();
      const prune = pruneOldBackups();
      return res.json({ ok: true, backup, prune });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Backup failed";
      return res.status(500).json({ error: message });
    }
  });
  const backupIntervalMs = Number(
    process.env.DB_BACKUP_INTERVAL_MS || (IS_PRODUCTION ? 24 * 60 * 60 * 1e3 : 0)
  );
  if (backupIntervalMs > 0) {
    setInterval(() => {
      void withDistributedJobLock("90031", async () => {
        try {
          createDatabaseBackup();
          pruneOldBackups();
        } catch (error) {
          console.error("Scheduled backup error:", error);
        }
      }).catch((error) => {
        console.error("Scheduled backup lock error:", error);
      });
    }, backupIntervalMs).unref();
  }
  const reconcileIntervalMs = Number(
    process.env.PAYMENT_RECONCILE_INTERVAL_MS || (IS_PRODUCTION ? 3e5 : 0)
  );
  if (reconcileIntervalMs > 0) {
    const expireMinutes = Math.max(5, Number(process.env.PAYMENT_PENDING_EXPIRE_MINUTES) || 60);
    const reconcileLimit = Math.max(1, Math.min(500, Number(process.env.PAYMENT_RECONCILE_BATCH_SIZE) || 100));
    setInterval(async () => {
      void withDistributedJobLock("90032", async () => {
        try {
          const now = Date.now();
          const orders = await db.prepare(`
            SELECT *
            FROM orders
            WHERE payment_status = 'pending'
            ORDER BY created_at ASC
            LIMIT ?
          `).all(reconcileLimit);
          for (const order of orders) {
            const createdAt = Date.parse(order.created_at);
            if (Number.isFinite(createdAt) && now - createdAt > expireMinutes * 60 * 1e3) {
              await markOrderPaymentFailed(db, {
                orderId: order.id,
                provider: order.payment_method,
                reason: `Payment window expired after ${expireMinutes} minutes`,
                payload: { source: "scheduled_reconcile_timeout" },
                eventType: "reconciliation"
              });
              queuePaymentStatusEvent(order.id, "scheduled_reconcile_timeout");
              continue;
            }
            const output = await reconcileOrderPayment(db, order);
            queuePaymentStatusEvent(output.orderId, "scheduled_reconcile");
          }
        } catch (error) {
          console.error("Scheduled reconciliation error:", error);
        }
      }).catch((error) => {
        console.error("Scheduled reconciliation lock error:", error);
      });
    }, reconcileIntervalMs).unref();
  }
  const httpServer = createServer(app);
  const io = new SocketIOServer(httpServer, {
    path: "/socket.io",
    cors: { origin: true, credentials: true },
    transports: ["websocket", "polling"]
  });
  const ioUserSockets = /* @__PURE__ */ new Map();
  const ioSocketToUser = /* @__PURE__ */ new Map();
  const wsMessageRate = /* @__PURE__ */ new Map();
  io.use((socket, next) => {
    const token = String(
      socket.handshake.auth?.token || socket.handshake.query?.token || ""
    ).trim();
    if (!token) {
      next(new Error("Authentication required"));
      return;
    }
    try {
      const decoded = jwt.verify(token, JWT_SECRET) as any;
      socket.data.userId = decoded.userId;
      next();
    } catch {
      next(new Error("Invalid token"));
    }
  });
  io.on("connection", (socket) => {
    const userId = String(socket.data.userId || "");
    if (!userId) {
      socket.disconnect(true);
      return;
    }
    const sockets = ioUserSockets.get(userId) || /* @__PURE__ */ new Set();
    sockets.add(socket.id);
    ioUserSockets.set(userId, sockets);
    ioSocketToUser.set(socket.id, userId);

    // Join a user-specific room for scalable broadcasting
    socket.join(userId);

    if (sockets.size === 1) {
      void emitUserPresence(userId, true);
    }
    socket.on("disconnect", () => {
      const mappedUserId = ioSocketToUser.get(socket.id);
      if (mappedUserId) {
        const userSockets = ioUserSockets.get(mappedUserId);
        if (userSockets) {
          userSockets.delete(socket.id);
          if (!userSockets.size) {
            ioUserSockets.delete(mappedUserId);
            wsMessageRate.delete(mappedUserId);
            void db.prepare("UPDATE users SET last_seen_at = NOW(), updated_at = NOW() WHERE id = ?").run(mappedUserId);
            void emitUserPresence(mappedUserId, false);
          }
        }
        ioSocketToUser.delete(socket.id);
      }
    });
    socket.on("chat_message", (msg) => {
      handleWsMessage(userId, msg);
    });
  });
  function broadcastToUser(userId, data) {
    // Rely on Socket.IO's room system which supports horizontal scaling adapters
    io.to(userId).emit("realtime_event", data);
  }
  function broadcastToAll(data: any) {
    io.emit("realtime_event", data);
  }
  async function emitUserPresence(userId, isOnline) {
    const chats = await db.prepare("SELECT participant1_id, participant2_id FROM chats WHERE participant1_id = ? OR participant2_id = ?").all(userId, userId);
    const notified = new Set();
    for (const chat of chats) {
      const otherId = chat.participant1_id === userId ? chat.participant2_id : chat.participant1_id;
      if (!otherId || notified.has(otherId)) continue;
      notified.add(otherId);
      broadcastToUser(otherId, {
        type: "presence",
        userId,
        isOnline: Boolean(isOnline),
        lastSeenAt: new Date().toISOString(),
      });
    }
  }
  sendRealtimeToUser = (userId: any, payload: any) => {
    broadcastToUser(userId, payload);
  };
  async function handleWsMessage(userId, msg) {
    const messageType = typeof msg?.type === "string" ? msg.type : "chat_message";
    if (messageType === "typing") {
      const chatId = typeof msg?.chatId === "string" ? msg.chatId : "";
      if (!chatId) return;
      const chat = await db.prepare(
        "SELECT * FROM chats WHERE id = ? AND (participant1_id = ? OR participant2_id = ?)"
      ).get(chatId, userId, userId);
      if (!chat) return;
      const otherId = chat.participant1_id === userId ? chat.participant2_id : chat.participant1_id;
      const sender = await db.prepare("SELECT name FROM users WHERE id = ?").get(userId);
      broadcastToUser(otherId, {
        type: "typing",
        chatId,
        userId,
        sender_name: sender?.name || "User",
        isTyping: Boolean(msg?.isTyping),
        created_at: (/* @__PURE__ */ new Date()).toISOString(),
      });
      return;
    }
    if (messageType === "chat_message") {
      const now = Date.now();
      const rate = wsMessageRate.get(userId);
      if (!rate || now - rate.startedAt > 1e4) {
        wsMessageRate.set(userId, { count: 1, startedAt: now });
      } else {
        rate.count += 1;
        if (rate.count > WS_CHAT_RATE_LIMIT_PER_10S) {
          broadcastToUser(userId, {
            type: "error",
            code: "WS_RATE_LIMITED",
            message: "Too many chat messages. Please slow down."
          });
          return;
        }
      }
      const { chatId, content } = msg;
      const normalizedType = msg?.messageType === "image" ? "image" : "text";
      const normalizedContent = typeof content === "string" ? content.trim() : "";
      if (!chatId || !normalizedContent || normalizedContent.length > 2e3) return;
      const chat = await db.prepare(
        "SELECT * FROM chats WHERE id = ? AND (participant1_id = ? OR participant2_id = ?)"
      ).get(chatId, userId, userId);
      if (!chat) return;
      const msgId = uuidv4();
      await db.prepare("INSERT INTO messages (id, chat_id, sender_id, content, message_type, reply_to_message_id, reply_preview) VALUES (?, ?, ?, ?, ?, '', '')").run(msgId, chatId, userId, normalizedContent, normalizedType);
      const preview = normalizedType === "image" ? "[IMG] Photo" : normalizedContent;
      await db.prepare("UPDATE chats SET last_message = ?, last_message_at = NOW() WHERE id = ?").run(preview, chatId);
      const otherId = chat.participant1_id === userId ? chat.participant2_id : chat.participant1_id;
      const sender = await db.prepare("SELECT name FROM users WHERE id = ?").get(userId);
      broadcastToUser(otherId, {
        type: "new_message",
        chatId,
        message: mapChatMessageForResponse({
          id: msgId,
          content: normalizedContent,
          image_url: normalizedType === "image" ? normalizedContent : "",
          message_type: normalizedType,
          sender_id: userId,
          sender_name: sender.name,
          is_read: 0,
          is_deleted: 0,
          reaction_json: "{}",
          reply_to_message_id: "",
          reply_preview: "",
          edited_at: "",
          deleted_at: "",
          created_at: (/* @__PURE__ */ new Date()).toISOString()
        })
      });
    }
  }
  return httpServer;
}
