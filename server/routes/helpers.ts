/**
 * @module helpers
 * Shared utility functions used across all route modules.
 * Extracted from the monolithic routes.ts for reusability.
 */
import crypto from "node:crypto";
import type { Request, Response, NextFunction } from "express";
import { z } from "zod";
import sharp, { type Metadata as SharpMetadata, type Stats as SharpStats } from "sharp";
import path from "path";
import { decryptField } from "../utils/encryption";
import fs from "fs";
import { v4 as uuidv4 } from "uuid";
import { PDFDocument } from "pdf-lib";
import { isBlobStorageConfigured, uploadBuffer } from "../services/blob-storage";
import logger from "../utils/logger";
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getMessaging } from "firebase-admin/messaging";
import { sanitizeInput } from "../utils/sanitize";

const IS_PRODUCTION = process.env.NODE_ENV === "production";

// Re-export payment service functions so route modules can import from helpers
export {
  markOrderPaymentCompleted,
  markOrderPaymentFailed,
  reconcileOrderPayment,
  buildEsewaPaymentForm,
  verifyEsewaPayment,
  initiateKhaltiPayment,
  verifyKhaltiPayment,
  verifyKhaltiWebhookSignature,
} from "../services/payments";

// ─── Configurable Payment Status Event ───────────────────────────────────────
// This function is wired by the orchestrator (routes/index.ts) after WebSocket setup.
let _queuePaymentStatusEventFn: (orderId: string, source: string) => void = () => {};

/** Set the real-time payment status event dispatcher. Called by the orchestrator. */
export function setPaymentStatusEventDispatcher(fn: (orderId: string, source: string) => void) {
  _queuePaymentStatusEventFn = fn;
}

/** Queue a payment status update event to be sent via WebSocket. */
export function queuePaymentStatusEvent(orderId: string, source: string) {
  _queuePaymentStatusEventFn(orderId, source);
}

// ─── Constants ───────────────────────────────────────────────────────────────

export const UPLOAD_DIR = path.resolve(process.cwd(), "uploads");
export const MAX_IMAGE_UPLOAD_BYTES = 8 * 1024 * 1024;
export const MAX_PDF_UPLOAD_BYTES = 12 * 1024 * 1024;
export const EXTERNAL_API_TIMEOUT_MS = 15_000;

// ─── Firebase Admin SDK Initialization ─────────────────────────────────────────
let firebaseAdminInitialized = false;
let firebaseConfigSource: "none" | "env_json" | "env_base64" | "file" | "invalid" = "none";

function resolveFirebaseServiceAccount() {
  const rawJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
  if (rawJson) {
    try {
      firebaseConfigSource = "env_json";
      return JSON.parse(rawJson);
    } catch (error) {
      firebaseConfigSource = "invalid";
      logger.error("Invalid FIREBASE_SERVICE_ACCOUNT_JSON", {
        error: error instanceof Error ? error.message : String(error),
      });
      return null;
    }
  }

  const rawBase64 = process.env.FIREBASE_SERVICE_ACCOUNT_BASE64?.trim();
  if (rawBase64) {
    try {
      firebaseConfigSource = "env_base64";
      const decoded = Buffer.from(rawBase64, "base64").toString("utf8");
      return JSON.parse(decoded);
    } catch (error) {
      firebaseConfigSource = "invalid";
      logger.error("Invalid FIREBASE_SERVICE_ACCOUNT_BASE64", {
        error: error instanceof Error ? error.message : String(error),
      });
      return null;
    }
  }

  const credentialsPath = path.resolve(process.cwd(), "credentials.json");
  if (!IS_PRODUCTION && fs.existsSync(credentialsPath)) {
    try {
      firebaseConfigSource = "file";
      return JSON.parse(fs.readFileSync(credentialsPath, "utf-8"));
    } catch (error) {
      firebaseConfigSource = "invalid";
      logger.error("Invalid credentials.json for Firebase Admin SDK", {
        error: error instanceof Error ? error.message : String(error),
      });
      return null;
    }
  }

  firebaseConfigSource = "none";
  return null;
}

export function getFirebasePushHealthStatus() {
  if (!firebaseAdminInitialized && firebaseConfigSource === "none") {
    resolveFirebaseServiceAccount();
  }
  const configured = firebaseConfigSource !== "none" && firebaseConfigSource !== "invalid";
  return {
    configured,
    initialized: firebaseAdminInitialized && getApps().length > 0,
    source: firebaseConfigSource,
  };
}

function getFirebaseAdmin() {
  if (firebaseAdminInitialized) return true;

  const serviceAccount = resolveFirebaseServiceAccount();
  if (!serviceAccount) {
    logger.warn("Firebase credentials not configured; push notifications are disabled", {
      source: firebaseConfigSource,
    });
    return false;
  }

  try {
    if (!getApps().length) {
      initializeApp({
        credential: cert(serviceAccount),
      });
    }
    firebaseAdminInitialized = true;
    logger.info("Firebase Admin SDK initialized", { source: firebaseConfigSource });
  } catch (error) {
    logger.error("Failed to initialize Firebase Admin SDK", {
      source: firebaseConfigSource,
      error: error instanceof Error ? error.message : String(error),
    });
  }

  return firebaseAdminInitialized;
}

export const ALLOWED_IMAGE_MIME_TYPES = new Set(["image/jpeg", "image/jpg", "image/png", "image/webp"]);
export const ALLOWED_BOOK_MIME_TYPES = new Set(["image/jpeg", "image/jpg", "image/png", "image/webp", "application/pdf"]);
export const ALLOWED_AD_MIME_TYPES = new Set([
  "image/jpeg", "image/jpg", "image/png", "image/webp", "image/gif",
  "video/mp4", "video/webm", "video/quicktime"
]);

export const BOOK_CATEGORIES = [
  "Fiction", "Science", "Education", "Technology", "Literature",
  "Children", "History", "Self-Help", "Softcopy",
];

export const WS_CHAT_RATE_LIMIT_PER_10S = (() => {
  const configured = Number(process.env.WS_CHAT_RATE_LIMIT_PER_10S);
  if (Number.isFinite(configured)) return Math.max(50, configured);
  return 400;
})();

// Ensure upload directories exist
if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });
if (!fs.existsSync(path.join(UPLOAD_DIR, "books"))) fs.mkdirSync(path.join(UPLOAD_DIR, "books"), { recursive: true });
if (!fs.existsSync(path.join(UPLOAD_DIR, "avatars"))) fs.mkdirSync(path.join(UPLOAD_DIR, "avatars"), { recursive: true });
if (!fs.existsSync(path.join(UPLOAD_DIR, "chats"))) fs.mkdirSync(path.join(UPLOAD_DIR, "chats"), { recursive: true });

// ─── Validation Helpers ──────────────────────────────────────────────────────

/** Send a structured 400 response from a Zod validation error. */
export function respondValidationError(res: Response, error: z.ZodError) {
  return res.status(400).json({
    error: "Validation failed",
    details: error.issues.map((issue) => ({
      path: issue.path.join("."),
      message: issue.message,
      code: issue.code,
    })),
  });
}

/** Parse & validate request body against a Zod schema. Returns null on failure (response already sent). */
export function parseBody<T>(schema: z.ZodSchema<T>, body: unknown, res: Response): T | null {
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    respondValidationError(res, parsed.error);
    return null;
  }
  return sanitizeInput(parsed.data) as T;
}

// ─── Crypto Helpers ──────────────────────────────────────────────────────────

/** Hash a raw token string with SHA-256 (hex digest). */
export function buildHashedToken(rawToken: string) {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

/** Generate a cryptographically secure random hex token. */
export function createSecureToken(bytes: number = 32) {
  return crypto.randomBytes(bytes).toString("hex");
}

/** Return an ISO timestamp `minutes` in the future. */
export function addMinutes(minutes: number) {
  return new Date(Date.now() + minutes * 60 * 1e3).toISOString();
}

/** Generate a cryptographically secure random numeric code of the given length (e.g. "482901"). */
export function createNumericCode(length = 6) {
  let output = "";
  for (let i = 0; i < length; i += 1) {
    output += crypto.randomInt(0, 10).toString();
  }
  return output;
}

// ─── Type Conversion Helpers ─────────────────────────────────────────────────

/** Convert an unknown value to a boolean (handles string/number/boolean). */
export function boolFromUnknown(value: unknown) {
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value === 1;
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    return normalized === "true" || normalized === "1";
  }
  return false;
}

/** Safely convert unknown value to a finite number with a fallback. */
export function toNumber(value: unknown, fallback: number = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

/** Platform commission rate, configurable via ORDER_COMMISSION_RATE (default 5%). */
export function getCommissionRate(): number {
  const rate = Number(process.env.ORDER_COMMISSION_RATE);
  if (!Number.isFinite(rate) || rate < 0 || rate > 0.5) return 0.05;
  return rate;
}

/** Convert DB flag value (1, "1", "true", "t", true) to boolean. */
export function asBooleanDbFlag(value: any): boolean {
  if (value === true || value === 1) return true;
  const normalized = String(value || "").trim().toLowerCase();
  return normalized === "1" || normalized === "true" || normalized === "t";
}

// ─── Message/Reaction Helpers ────────────────────────────────────────────────

/** Parse a JSON reactions column into a Record<userId, emoji>. */
export function parseReactionJson(value: unknown): Record<string, string> {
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

/** Serialize a reaction map to JSON string safely. */
export function serializeReactionJson(value: any): string {
  const safe = value && typeof value === "object" ? value : {};
  return JSON.stringify(safe);
}

/** Build reaction summary array from per-user reactions. */
export function buildReactionSummary(reactionByUser: Record<string, string>): { emoji: string; count: number }[] {
  const counts: Record<string, number> = {};
  for (const emoji of Object.values(reactionByUser || {})) {
    if (!emoji) continue;
    counts[emoji] = (counts[emoji] || 0) + 1;
  }
  return Object.entries(counts).map(([emoji, count]) => ({ emoji, count }));
}

/** Normalize a raw message DB row into API response format. */
export function mapChatMessageForResponse(messageRow: any): any {
  const reactionByUser = parseReactionJson(messageRow?.reaction_json);
  const isDeleted = toNumber(messageRow?.is_deleted) === 1;
  const originalSize = Math.max(0, Math.floor(toNumber(messageRow?.original_size, 0)));
  const compressedSize = Math.max(0, Math.floor(toNumber(messageRow?.compressed_size, 0)));
  
  // Decrypt content if it's encrypted
  const content = messageRow?.content ? decryptField(messageRow.content) : "";
  
  return {
    ...messageRow,
    content,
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
    deleted_at: messageRow?.deleted_at || "",
  };
}

// ─── Image & File Helpers ────────────────────────────────────────────────────

/** Detect image format from buffer magic bytes. Returns {mime,ext} or null. */
export function detectImageFormat(buffer: Buffer) {
  if (buffer.length < 12) return null;
  const isJpeg = buffer[0] === 255 && buffer[1] === 216 && buffer[2] === 255;
  if (isJpeg) return { mime: "image/jpeg", ext: "jpg" };
  const isPng = buffer[0] === 137 && buffer[1] === 80 && buffer[2] === 78 && buffer[3] === 71 && buffer[4] === 13 && buffer[5] === 10 && buffer[6] === 26 && buffer[7] === 10;
  if (isPng) return { mime: "image/png", ext: "png" };
  const isWebp = buffer[0] === 82 && buffer[1] === 73 && buffer[2] === 70 && buffer[3] === 70 && buffer[8] === 87 && buffer[9] === 69 && buffer[10] === 66 && buffer[11] === 80;
  if (isWebp) return { mime: "image/webp", ext: "webp" };
  const isAvif = buffer[4] === 0x66 && buffer[5] === 0x74 && buffer[6] === 0x79 && buffer[7] === 0x70 && buffer[8] === 0x61 && buffer[9] === 0x76 && buffer[10] === 0x69 && buffer[11] === 0x66;
  if (isAvif) return { mime: "image/avif", ext: "avif" };
  return null;
}

/** Detect file format from buffer magic bytes for general file uploads. Returns {mime,ext} or null. */
export function detectFileFormat(buffer: Buffer): { mime: string; ext: string } | null {
  if (!buffer || buffer.length < 12) return null;

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return { mime: "image/jpeg", ext: "jpg" };
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47 && 
      buffer[4] === 0x0d && buffer[5] === 0x0a && buffer[6] === 0x1a && buffer[7] === 0x0a) return { mime: "image/png", ext: "png" };
  // WEBP: RIFF ... WEBP
  if (buffer[0] === 0x52 && buffer[1] === 0x49 && buffer[2] === 0x46 && buffer[3] === 0x46 && 
      buffer[8] === 0x57 && buffer[9] === 0x45 && buffer[10] === 0x42 && buffer[11] === 0x50) return { mime: "image/webp", ext: "webp" };
  // AVIF: ftypavif
  if (buffer[4] === 0x66 && buffer[5] === 0x74 && buffer[6] === 0x79 && buffer[7] === 0x70 && 
      buffer[8] === 0x61 && buffer[9] === 0x76 && buffer[10] === 0x69 && buffer[11] === 0x66) return { mime: "image/avif", ext: "avif" };
  // GIF: GIF87a or GIF89a
  if (buffer[0] === 0x47 && buffer[1] === 0x49 && buffer[2] === 0x46 && buffer[3] === 0x38 && 
      (buffer[4] === 0x37 || buffer[4] === 0x39) && buffer[5] === 0x61) return { mime: "image/gif", ext: "gif" };
  // PDF: %PDF-
  if (buffer[0] === 0x25 && buffer[1] === 0x50 && buffer[2] === 0x44 && buffer[3] === 0x46 && buffer[4] === 0x2d) return { mime: "application/pdf", ext: "pdf" };

  // MP4
  if (buffer[4] === 0x66 && buffer[5] === 0x74 && buffer[6] === 0x79 && buffer[7] === 0x70) return { mime: "video/mp4", ext: "mp4" };
  // WEBM: 1A 45 DF A3
  if (buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3) return { mime: "video/webm", ext: "webm" };
  // MOV/QuickTime
  if (buffer[4] === 0x66 && buffer[5] === 0x74 && buffer[6] === 0x79 && buffer[7] === 0x70 && buffer[8] === 0x71 && buffer[9] === 0x74 && buffer[10] === 0x20 && buffer[11] === 0x20) {
     return { mime: "video/quicktime", ext: "mov" };
  }

  return null;
}

/** Ensure files match expected magic bytes */
export function validateFilesBuffer(allowedTypes: Set<string>) {
  return (req: Request, res: Response, next: NextFunction) => {
    const files: Express.Multer.File[] = [];
    if (req.file) files.push(req.file);
    if (req.files) {
      if (Array.isArray(req.files)) {
        files.push(...req.files);
      } else {
        Object.values(req.files).forEach((arr) => {
          if (Array.isArray(arr)) files.push(...arr);
        });
      }
    }
    
    for (const file of files) {
      if (!file.buffer) continue;
      const format = detectFileFormat(file.buffer);
      
      if (!format) {
        res.status(400).json({ error: "Unsupported or corrupted file format detected. Please check your upload." });
        return;
      }
      
      const acceptable = allowedTypes.has(format.mime) || (format.mime === "image/jpeg" && allowedTypes.has("image/jpg"));
      if (!acceptable) {
        res.status(400).json({ error: `Spoofed or disallowed MIME type detected. Found: ${format.mime}` });
        return;
      }
      
      file.mimetype = format.mime; // Normalize
    }
    next();
  };
}

/** Validate a PDF by checking the %PDF- header and version format. */
export function detectPdfFormat(buffer: Buffer): boolean {
  if (buffer.length < 8) return false;
  const header = buffer.subarray(0, 8).toString("utf8");
  if (!header.startsWith("%PDF-")) return false;
  const version = header.substring(5);
  return /^\d\.\d/.test(version);
}

/** Escape HTML special characters. */
export function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/**
 * Upload an image buffer to blob storage (or local disk) with compression.
 * Picks the smallest output among original, JPEG, and WebP.
 */
export async function uploadToBlob(buffer: Buffer, subdir: string, filename: string) {
  // Prevent path traversal in filename
  filename = path.basename(filename).replace(/[^a-zA-Z0-9._-]/g, "_");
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
  const avifBuffer = await prepared.clone().avif({ quality: Math.max(50, jpegQuality - 8), effort: 4 }).toBuffer();
  
  const candidates = [
    { buffer, ext: format2.ext, contentType: format2.mime },
    { buffer: jpegBuffer, ext: "jpg", contentType: "image/jpeg" },
    { buffer: webpBuffer, ext: "webp", contentType: "image/webp" },
    { buffer: avifBuffer, ext: "avif", contentType: "image/avif" },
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
    contentType: chosen.contentType,
  });
  if (!cloudUrl && process.env.NODE_ENV === "production" && !isBlobStorageConfigured()) {
    throw new Error("Azure Blob Storage is required in production. Configure AZURE_STORAGE_CONNECTION_STRING or account credentials.");
  }
  if (!cloudUrl) {
    const outputPath = path.join(UPLOAD_DIR, subdir, finalFilename);
    await fs.promises.writeFile(outputPath, chosen.buffer);
  }
  return {
    path: cloudUrl || `/uploads/${subdir}/${finalFilename}`,
    originalSize,
    compressedSize: chosen.buffer.length,
    format: chosen.ext,
  };
}

/** Alias for uploadToBlob. */
export const compressAndSaveImage = uploadToBlob;

/** Upload a raw file buffer (non-image, e.g. PDF) to blob storage or local disk. */
export async function uploadFile(options: { buffer: Buffer; subdir: string; filename: string; contentType: string }) {
  const storagePath = `${options.subdir}/${options.filename}`;
  const cloudUrl = await uploadBuffer({
    blobPath: storagePath,
    buffer: options.buffer,
    contentType: options.contentType,
  });
  if (!cloudUrl && process.env.NODE_ENV === "production" && !isBlobStorageConfigured()) {
    throw new Error("Azure Blob Storage is required in production. Configure AZURE_STORAGE_CONNECTION_STRING or account credentials.");
  }
  if (cloudUrl) return cloudUrl;
  const outputPath = path.join(UPLOAD_DIR, options.subdir, options.filename);
  await fs.promises.writeFile(outputPath, options.buffer);
  return `/uploads/${storagePath}`;
}

/** Save an upload buffer to blob or local. */
export async function saveUploadBuffer(options: { buffer: Buffer; subdir: string; filename: string; contentType: string }) {
  const storagePath = `${options.subdir}/${options.filename}`;
  const cloudUrl = await uploadBuffer({
    blobPath: storagePath,
    buffer: options.buffer,
    contentType: options.contentType,
  });
  if (!cloudUrl && process.env.NODE_ENV === "production" && !isBlobStorageConfigured()) {
    throw new Error("Azure Blob Storage is required in production. Configure AZURE_STORAGE_CONNECTION_STRING or account credentials.");
  }
  if (cloudUrl) return cloudUrl;
  const outputPath = path.join(UPLOAD_DIR, options.subdir, options.filename);
  await fs.promises.writeFile(outputPath, options.buffer);
  return `/uploads/${storagePath}`;
}

/** Compress a PDF buffer using pdf-lib, validating the PDF signature. */
export async function compressPdfBuffer(buffer: Buffer) {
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

/** Calculate edge density of an image for book detection heuristics. */
export async function calculateEdgeDensity(buffer: Buffer): Promise<number> {
  try {
    const { data, info } = await sharp(buffer).rotate().resize(360, 540, { fit: "inside", withoutEnlargement: true }).grayscale().convolve({
      width: 3,
      height: 3,
      kernel: [-1, -1, -1, -1, 8, -1, -1, -1, -1],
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

/** Heuristic book cover detection using image analysis. */
export async function detectIfBookImage(buffer: Buffer) {
  const format2 = detectImageFormat(buffer);
  if (!format2) return { isBook: false, confidence: 0, reasons: ["invalid_format"] };
  if (buffer.length < 8e3) return { isBook: false, confidence: 0.12, reasons: ["too_small"] };

  let metadata: SharpMetadata;
  let stats: SharpStats;
  try {
    const image = sharp(buffer, { failOn: "error" }).rotate();
    metadata = await image.metadata();
    stats = await image.stats();
  } catch {
    return { isBook: false, confidence: 0, reasons: ["unreadable_image"] };
  }

  const width = metadata.width || 0;
  const height = metadata.height || 0;
  if (!width || !height) return { isBook: false, confidence: 0, reasons: ["missing_dimensions"] };

  const aspect = height / width;
  // sharp exposes image-wide greyscale entropy on Stats; per-channel entropy no longer exists.
  const channelStdev = stats.channels.length ? stats.channels.reduce((sum, channel) => sum + channel.stdev, 0) / stats.channels.length : 0;
  const channelEntropy = stats.entropy;
  const edgeDensity = await calculateEdgeDensity(buffer);

  let score = 0;
  const reasons: string[] = [];
  if (height >= 260 && width >= 180) { score += 0.2; reasons.push("min_dimensions_ok"); } else { reasons.push("low_dimensions"); }
  if (aspect >= 1.15 && aspect <= 1.9) { score += 0.24; reasons.push("book_like_aspect"); } else if (aspect >= 0.9 && aspect <= 2.3) { score += 0.1; reasons.push("possible_aspect"); } else { reasons.push("bad_aspect"); }
  if (channelEntropy >= 3.2 && channelEntropy <= 7.8) { score += 0.22; reasons.push("entropy_ok"); } else { reasons.push("entropy_out_of_range"); }
  if (channelStdev >= 20 && channelStdev <= 90) { score += 0.18; reasons.push("contrast_ok"); } else { reasons.push("contrast_out_of_range"); }
  if (edgeDensity >= 0.03 && edgeDensity <= 0.35) { score += 0.16; reasons.push("edge_density_ok"); } else { reasons.push("edge_density_out_of_range"); }

  const confidence = Number(Math.max(0, Math.min(0.99, score)).toFixed(2));
  const isBook = confidence >= 0.62 && aspect >= 1.05;
  return { isBook, confidence, reasons };
}

// ─── Geo Helpers ─────────────────────────────────────────────────────────────

/** Calculate the Haversine distance between two lat/lng points in km. */
export function getDistance(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 10) / 10;
}

/** Check if lat/lng coordinates are valid and not at 0,0. */
export function hasValidCoordinates(lat: number, lon: number): boolean {
  const parsedLat = Number(lat);
  const parsedLon = Number(lon);
  if (!Number.isFinite(parsedLat) || !Number.isFinite(parsedLon)) return false;
  if (parsedLat < -90 || parsedLat > 90) return false;
  if (parsedLon < -180 || parsedLon > 180) return false;
  if (Math.abs(parsedLat) < 1e-6 && Math.abs(parsedLon) < 1e-6) return false;
  return true;
}

// ─── Book Helpers ────────────────────────────────────────────────────────────

/** Attempt to guess a book title from an uploaded filename. */
export function guessBookTitleFromFilename(originalName: string) {
  if (!originalName) return "";
  const rawBase = path.parse(originalName).name;
  const cleaned = rawBase.replace(/[_-]+/g, " ").replace(/\b(img|image|photo|scan|screenshot|whatsapp|camera|pic|book|cover)\b/gi, " ").replace(/\b\d{3,}\b/g, " ").replace(/\s+/g, " ").trim();
  if (cleaned.length < 4) return "";
  if (/^[0-9\s]+$/.test(cleaned)) return "";
  const words = cleaned.split(" ").slice(0, 8);
  return words.map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()).join(" ");
}

/** Normalize a free-text category string to one of the known categories. */
export function normalizeCategory(value: string) {
  const raw = value.trim();
  if (BOOK_CATEGORIES.includes(raw)) return raw;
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

/** Parse categories from form data (string, JSON array string, or array). */
export function parseBookCategories(rawCategories: string | string[], fallbackCategory?: string): string[] {
  const output = new Set<string>();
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
    rawCategories.forEach((item) => {
      if (typeof item === "string") addCategory(item);
    });
  }
  if (typeof fallbackCategory === "string" && fallbackCategory.trim()) {
    addCategory(fallbackCategory);
  }
  if (output.size === 0) output.add("Fiction");
  return Array.from(output);
}

/** Generate a softcopy cover image SVG and save it as JPEG. */
export async function createSoftcopyCoverImage(options: { title: string; author: string; sellerName: string; categories: string[] }) {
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
    { name: "orange", from: "#F97316", to: "#9A3412" },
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
    contentType: "image/jpeg",
  });
}

// ─── Notification / Push Helpers ─────────────────────────────────────────────

/**
 * Send a push notification via Firebase Cloud Messaging using Admin SDK.
 */
export async function sendFirebasePush(options: { tokens: string[]; title: string; body: string; data?: Record<string, any> }) {
  const uniqueTokens = Array.from(new Set(options.tokens.filter(t => t && typeof t === "string" && t.trim()).map(t => t.trim()))).slice(0, 1000);
  if (!uniqueTokens.length) {
    return { sent: 0, skipped: true };
  }

  try {
    if (!getFirebaseAdmin() || !getApps().length) {
      logger.warn("Firebase Admin not initialized, skipping push notification");
      return { sent: 0, skipped: true };
    }

    const messages = uniqueTokens.map(token => ({
      token,
      notification: {
        title: options.title,
        body: options.body,
      },
      data: options.data || {},
      android: {
        priority: "high" as const,
      },
    }));

    const batch = getMessaging();
    const results = await Promise.all(
      messages.map((msg: any) => batch.send(msg).catch((err: Error) => ({ error: err.message })))
    );

    const successful = results.filter((r: unknown) => !(r as { error?: unknown }).error).length;
    return { sent: successful, skipped: false };
  } catch (error) {
    logger.error("FCM push error", { error: error instanceof Error ? error.message: error });
    return { sent: 0, skipped: false };
  }
}

// ─── Seller Helpers ──────────────────────────────────────────────────────────

/** Determine seller level based on total books sold. */
export function getSellerLevel(totalSold: number) {
  const levels = [
    { min: 0, name: "Seed", icon: "\u{1F331}", next: "Sapling", nextTarget: 8 },
    { min: 8, name: "Sapling", icon: "\u{1F33F}", next: "Tree", nextTarget: 25 },
    { min: 25, name: "Tree", icon: "\u{1F332}", next: "Forest", nextTarget: 60 },
    { min: 60, name: "Forest", icon: "\u{1F333}", next: "Camp", nextTarget: 120 },
    { min: 120, name: "Camp", icon: "\u{1F3D5}\uFE0F", next: "Hotel", nextTarget: 250 },
    { min: 250, name: "Hotel", icon: "\u{1F3E8}", next: "Max", nextTarget: 999 },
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
    nextTarget: current.nextTarget,
  };
}

/** Convert a search query into lowercase tokens for LIKE matching. */
export function toSearchTokens(query: string): string[] {
  return query.toLowerCase().split(/[^a-z0-9]+/).map((token) => token.trim()).filter(Boolean).slice(0, 12);
}

/** Simple support bot reply based on keyword matching. */
export function buildSupportBotReply(message: string): string {
  const q = message.toLowerCase();
  if (/sell|listing|post/.test(q)) return "To sell on MeroKitab, add a clear cover photo, price, and description. Verified sellers with accurate details close deals faster.";
  if (/buy|checkout|order|payment|khalti|esewa/.test(q)) return "For buying, browse nearby books, confirm condition in chat, then place order with eSewa or Khalti. Keep all negotiation in app chat for support records.";
  if (/softcopy|pdf|digital/.test(q)) return "Digital listings should include a readable PDF and clear title metadata. Buyers can preview a limited section before purchasing full access.";
  if (/report|fraud|fake|scam/.test(q)) return "Use the report feature from book/seller pages with a clear reason and evidence. MeroKitab can review repeated abuse and restrict accounts.";
  if (/chat|negotiat|bargain|price/.test(q)) return "Best negotiation flow: ask condition, edition, delivery area, and final price. Confirm meeting place and payment method before checkout.";
  return "MeroKitab helps with second-hand and digital books: listing guidance, buyer safety, payments, and seller trust. Ask about selling, buying, PDF, or reports.";
}

// ─── Email Helpers ───────────────────────────────────────────────────────────

let smtpTransportPromise: Promise<any> | null = null;

/** Get (or lazily create) the SMTP transport. Returns null if not configured. */
export async function getSmtpTransport(): Promise<any> {
  if (smtpTransportPromise) return smtpTransportPromise;
  const IS_PRODUCTION = process.env.NODE_ENV === "production";
  smtpTransportPromise = (async () => {
    const host = process.env.SMTP_HOST?.trim();
    const user = process.env.SMTP_USER?.trim();
    const pass = process.env.SMTP_PASS?.trim();
    const port = Number(process.env.SMTP_PORT || "587");
    const secure = process.env.SMTP_SECURE === "true" || port === 465;
    if (!host || !user || !pass) {
      if (!IS_PRODUCTION) {
        logger.debug("SMTP not configured. Skipping email delivery.");
      }
      return null;
    }
    try {
      const nodemailer = await import("nodemailer");
      const transport = nodemailer.createTransport({
        host,
        port,
        secure,
        auth: { user, pass },
        connectionTimeout: EXTERNAL_API_TIMEOUT_MS,
        greetingTimeout: EXTERNAL_API_TIMEOUT_MS,
        socketTimeout: EXTERNAL_API_TIMEOUT_MS,
      });
      await transport.verify();
      return transport;
    } catch (error) {
      logger.error("SMTP setup failed", { error: error instanceof Error ? error.message : error });
      smtpTransportPromise = null;
      return null;
    }
  })();
  return smtpTransportPromise;
}

/** Send a password reset email with a numeric code + optional link. */
export async function sendPasswordResetEmail(options: { resetCode: string; resetToken: string; email: string }) {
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
    "If you did not request this, please ignore this email.",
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
    await transport.sendMail({
      from,
      to: options.email,
      subject: "Mero Kitab Password Reset Code",
      text: textLines.join("\n"),
      html,
    });
    return true;
  } catch (error) {
    logger.error("Failed to send password reset email", { error: error instanceof Error ? error.message : error });
    return false;
  }
}

/** Send an email verification email with a numeric code + optional link. */
export async function sendEmailVerificationEmail(options: { verificationToken: string; verificationCode?: string; email: string }) {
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
    "If you did not create this account, please ignore this email.",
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
      html,
    });
    return true;
  } catch (error) {
    logger.error("Failed to send verification email", { error: error instanceof Error ? error.message : error });
    return false;
  }
}

// ─── Multer Config ───────────────────────────────────────────────────────────

import multer from "multer";

const storage = multer.memoryStorage();

export const imageUpload = multer({
  storage,
  limits: { fileSize: MAX_IMAGE_UPLOAD_BYTES, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_IMAGE_MIME_TYPES.has(file.mimetype.toLowerCase())) cb(null, true);
    else cb(new Error("Only image files allowed"));
  },
});

export const bookUpload = multer({
  storage,
  limits: { fileSize: MAX_PDF_UPLOAD_BYTES, files: 2 },
  fileFilter: (_req, file, cb) => {
    const mime = file.mimetype.toLowerCase();
    if (ALLOWED_BOOK_MIME_TYPES.has(mime)) cb(null, true);
    else cb(new Error("Only image and PDF files allowed"));
  },
});

export const adUpload = multer({
  storage,
  limits: { fileSize: 25 * 1024 * 1024, files: 1 }, // 25MB for videos/gifs
  fileFilter: (_req, file, cb) => {
    const mime = file.mimetype.toLowerCase();
    if (ALLOWED_AD_MIME_TYPES.has(mime)) cb(null, true);
    else cb(new Error("Invalid ad media format. Supported: JPG, PNG, WEBP, GIF, MP4, WEBM, MOV"));
  },
});

// ─── Database Helpers ────────────────────────────────────────────────────────

import { db } from "../database";
import bcrypt from "bcryptjs";

/** Resolve a user by id, user_id, or phone. Returns the database id or null. */
export async function resolveUserId(identifier: string) {
  const value = (identifier || "").trim();
  if (!value) return null;
  const user = await db.prepare(
    "SELECT id FROM users WHERE id = ? OR user_id = ? OR phone = ? LIMIT 1"
  ).get(value, value, value);
  return user?.id || null;
}

/** Anonymize and soft-delete all personal data for a user. */
export async function anonymizeUserData(userId: string) {
  const deletedEmail = `deleted+${Date.now()}@example.invalid`;
  const deletedUserId = `DELETED-${Date.now()}`;
  const replacementPassword = bcrypt.hashSync(createSecureToken(24), 12);
  // Fetch original email for pending_signups cleanup before anonymizing row
  const existingUser = await db.prepare("SELECT email FROM users WHERE id = ?").get(userId) as any;
  const originalEmail = existingUser?.email || "";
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
    // Revoke all refresh tokens and invalidate JWTs via token_version bump
    await db.prepare("UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = ? AND revoked_at IS NULL").run(userId);
    // Clear location history and pending 2FA codes
    try { await db.prepare("DELETE FROM two_factor_codes WHERE user_id = ?").run(userId); } catch {}
    try { await db.prepare("DELETE FROM location_history WHERE user_id = ?").run(userId); } catch {}
    // Purge analytics / telemetry tied to user
    try { await db.prepare("DELETE FROM analytics_events WHERE user_id = ?").run(userId); } catch {}
    try { await db.prepare("DELETE FROM analytics_logs WHERE user_id = ?").run(userId); } catch {}
    try { await db.prepare("DELETE FROM app_errors WHERE user_id = ?").run(userId); } catch {}
    try { await db.prepare("DELETE FROM app_performance_metrics WHERE user_id = ?").run(userId); } catch {}
    try { await db.prepare("DELETE FROM user_preferences WHERE user_id = ?").run(userId); } catch {}
    try { await db.prepare("DELETE FROM recommendation_interactions WHERE user_id = ?").run(userId); } catch {}
    try { await db.prepare("DELETE FROM user_behavior_metrics WHERE user_id = ?").run(userId); } catch {}
    try { await db.prepare("DELETE FROM pending_signups WHERE email = ?").run(originalEmail); } catch {}
    // Anonymize orders that belong to this user (keep financial audit stub but strip PII)
    try {
      await db.prepare("UPDATE orders SET delivery_address = '[REDACTED]', buyer_latitude = NULL, buyer_longitude = NULL, payment_reference = '[REDACTED]', payment_provider_data = '{}' WHERE buyer_id = ? OR seller_id = ?").run(userId, userId);
    } catch {}
    // Anonymize books listings (remove pickup location / geo)
    try {
      await db.prepare("UPDATE books SET pickup_location = '', location_name = '[REDACTED]', latitude = NULL, longitude = NULL WHERE seller_id = ?").run(userId);
    } catch {}
    // Delete wallet transactions (or anonymize) — delete to remove spending history PII
    try { await db.prepare("DELETE FROM transactions WHERE user_id = ?").run(userId); } catch {}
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
          avatar_updated_at = NULL,
          instagram_url = '',
          location_name = '[REDACTED]',
          latitude = NULL,
          longitude = NULL,
          push_token = '',
          push_token_updated_at = NULL,
          auth_provider = 'deleted',
          email_verified = 0,
          email_verified_at = NULL,
          notifications_enabled = 0,
          token_version = token_version + 1,
          wallet_balance = 0,
          wallet_pending = 0,
          updated_at = NOW()
      WHERE id = ?
    `).run(deletedUserId, deletedEmail, replacementPassword, userId);
  })();
}

// ─── Distributed Lock ────────────────────────────────────────────────────────

/** Attempt to acquire a PostgreSQL advisory lock, run the task, then release. */
export async function withDistributedJobLock(lockKey: string, task: () => Promise<any>): Promise<boolean> {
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
      // Unlock failures are non-fatal
    }
  }
}

/** Notify nearby users of a new book listing via DB notification + push.
 *  Distance filtering is done in SQL using the Haversine formula to avoid
 *  loading all users into JavaScript memory.
 */
export async function notifyNearbyUsersAboutNewBook(params: {
  bookId: string;
  sellerId: any;
  sellerName: string;
  bookTitle: string;
  latitude: number;
  longitude: number;
  locationName: string;
  radiusKm?: number;
}) {
  const radius = Math.max(1, Math.min(30, params.radiusKm || 8));

  // Filter by distance directly in PostgreSQL using the Haversine formula
  const nearby = await db.prepare(`
    SELECT id, push_token,
      (6371 * acos(least(1, greatest(-1,
        cos(radians($1)) * cos(radians(latitude)) * cos(radians(longitude) - radians($2))
        + sin(radians($1)) * sin(radians(latitude))
      )))) AS distance_km
    FROM users
    WHERE id != $3
      AND notifications_enabled = 1
      AND latitude IS NOT NULL
      AND longitude IS NOT NULL
      AND (6371 * acos(least(1, greatest(-1,
        cos(radians($1)) * cos(radians(latitude)) * cos(radians(longitude) - radians($2))
        + sin(radians($1)) * sin(radians(latitude))
      )))) <= $4
    LIMIT 500
  `).all(params.latitude, params.longitude, params.sellerId, radius) as any[];

  if (!nearby.length) return { recipients: 0, pushed: 0 };

  const title = "New Book Near You";
  const message = `${params.sellerName} listed "${params.bookTitle}" near ${params.locationName}.`;
  const insertNotification = db.prepare(`
    INSERT INTO notifications (id, user_id, icon, title, message, type, reference_id)
    VALUES (?, ?, '\u{1F4D1}', ?, ?, 'promo', ?)
  `);
  const tx = db.transaction(async (rows: any[]) => {
    for (const row of rows) {
      await insertNotification.run(uuidv4(), row.id, title, message, params.bookId);
    }
  });
  await tx(nearby);

  const pushResult = await sendFirebasePush({
    tokens: nearby.map((row: any) => row.push_token).filter(Boolean),
    title,
    body: message,
    data: { type: "nearby_book", bookId: params.bookId },
  });
  return { recipients: nearby.length, pushed: pushResult.sent };
}
