/**
 * @module routes/admin
 * Admin-only routes: manage users, moderate books, view reports.
 *
 * @route GET    /api/admin/users
 * @route GET    /api/admin/users/:id
 * @route PUT    /api/admin/users/:id
 * @route DELETE /api/admin/users/:id
 * @route PUT    /api/admin/books/:id/status
 * @route GET    /api/admin/reports
 */
import type { Express } from "express";
import { db } from "../database";
import { v4 as uuidv4 } from "uuid";
import { adminMiddleware } from "./middleware";
import { anonymizeUserData, parseBody, adUpload, saveUploadBuffer, compressAndSaveImage, validateFilesBuffer, ALLOWED_AD_MIME_TYPES } from "./helpers";
import logger from "../utils/logger";
import { decryptField } from "../utils/encryption";
import { createCategorySchema } from "./schemas";
import t from "../i18n";

export function registerAdminRoutes(app: Express) {
    /** @route POST /api/admin/ads/upload — Upload ad media to Azure (admin only) */
    app.post("/api/admin/ads/upload", adminMiddleware, adUpload.single("media"), validateFilesBuffer(ALLOWED_AD_MIME_TYPES), async (req, res) => {
        try {
            if (!req.file) return res.status(400).json({ error: "No file uploaded" });
            
            const isStaticImage = req.file.mimetype && req.file.mimetype.startsWith("image/") && req.file.mimetype !== "image/gif";
            let url = "";
            let size = req.file.size;
            let finalMimetype = req.file.mimetype;
            let finalFilename = `ad-${uuidv4()}-${Date.now()}.${req.file.originalname.split('.').pop()}`;
            
            if (isStaticImage) {
                const result = await compressAndSaveImage(req.file.buffer, "ads", finalFilename);
                url = result.path;
                size = result.compressedSize;
                finalFilename = url.split('/').pop() || finalFilename;
                finalMimetype = `image/${result.format}`;
            } else {
                url = await saveUploadBuffer({
                    buffer: req.file.buffer,
                    subdir: "ads",
                    filename: finalFilename,
                    contentType: req.file.mimetype
                });
            }
            
            res.json({ 
                url, 
                filename: finalFilename,
                size,
                mimetype: finalMimetype
            });
        } catch (e: any) {
            const correlationId = (req as any).correlationId || uuidv4();
            logger.error("Admin ad upload failed", { error: e.message, correlationId, stack: e.stack });
            res.status(500).json({ error: "Internal Server Error", correlationId });
        }
    });

  /** @route GET /api/admin/users — List all users (admin only) */
  app.get("/api/admin/users", adminMiddleware, async (req, res) => {
    try {
      const users = await db.prepare(`
        SELECT id, user_id, email, name, phone, address, is_verified, is_admin, role, seller_level, created_at
        FROM users ORDER BY created_at DESC
      `).all();
      // phone/address/location_name are stored encrypted; decrypt for admin display
      const safeUsers = (users as any[]).map((u) => ({
        ...u,
        phone: u.phone ? decryptField(u.phone) : null,
        address: u.address ? decryptField(u.address) : null,
      }));
      res.json({ users: safeUsers });
    } catch (e: any) {
      const correlationId = (req as any).correlationId || uuidv4();
      logger.error("Admin list users failed", { error: e.message, correlationId, stack: e.stack });
      res.status(500).json({ error: "Internal Server Error", correlationId });
    }
  });

  /** @route GET /api/admin/users/:id — Get a single user (admin only) */
  app.get("/api/admin/users/:id", adminMiddleware, async (req, res) => {
    try {
      const user = await db.prepare(`
        SELECT id, user_id, email, name, phone, address, bio, avatar_url,
               is_verified, is_admin, role, seller_level, rating, review_count,
               total_sold, total_bought, created_at
        FROM users WHERE id = ?
      `).get(req.params.id);
      if (!user) return res.status(404).json({ error: t("auth.user_not_found") });
      const safeUser = {
        ...(user as any),
        phone: (user as any).phone ? decryptField((user as any).phone) : null,
        address: (user as any).address ? decryptField((user as any).address) : null,
      };
      res.json({ user: safeUser });
    } catch (e: any) {
      const correlationId = (req as any).correlationId || uuidv4();
      logger.error("Admin get user failed", { error: e.message, correlationId, stack: e.stack });
      res.status(500).json({ error: "Internal Server Error", correlationId });
    }
  });

  /** @route PUT /api/admin/users/:id — Update user flags (admin only) */
  app.put("/api/admin/users/:id", adminMiddleware, async (req, res) => {
    try {
      const { is_verified, is_admin, seller_level, role } = req.body;
      const validRoles = ["owner", "admin", "staff", "seller", "buyer", "user"];
      const safeRole = role && validRoles.includes(role) ? role : null;
      let computedIsAdmin = is_admin !== undefined ? (is_admin ? 1 : 0) : null;
      if (safeRole) {
        computedIsAdmin = safeRole === "owner" || safeRole === "admin" ? 1 : 0;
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
        req.params.id,
      );
      res.json({ message: t("admin.user_updated") });
    } catch (e: any) {
      const correlationId = (req as any).correlationId || uuidv4();
      logger.error("Admin update user failed", { error: e.message, correlationId, stack: e.stack });
      res.status(500).json({ error: "Internal Server Error", correlationId });
    }
  });

  /** @route DELETE /api/admin/users/:id — Anonymize a user account (admin only) */
  app.delete("/api/admin/users/:id", adminMiddleware, async (req, res) => {
    try {
      await anonymizeUserData(String(req.params.id));
      res.json({ message: t("admin.user_deleted") });
    } catch (e: any) {
      const correlationId = (req as any).correlationId || uuidv4();
      logger.error("Admin delete user failed", { error: e.message, correlationId, stack: e.stack });
      res.status(500).json({ error: "Internal Server Error", correlationId });
    }
  });

  /** @route PUT /api/admin/books/:id/status — Update a book's status (admin only) */
  app.put("/api/admin/books/:id/status", adminMiddleware, async (req, res) => {
    try {
      const { status } = req.body;
      if (!["active", "rejected", "sold", "reserved", "deleted"].includes(status)) {
        return res.status(400).json({ error: t("admin.invalid_status") });
      }
      await db.prepare("UPDATE books SET status = ?, updated_at = NOW() WHERE id = ?").run(status, req.params.id);
      res.json({ message: `Book status updated to ${status}` });
    } catch (e: any) {
      const correlationId = (req as any).correlationId || uuidv4();
      logger.error("Admin update book status failed", { error: e.message, correlationId, stack: e.stack });
      res.status(500).json({ error: "Internal Server Error", correlationId });
    }
  });

  /** @route GET /api/admin/reports — List all reports (admin only) */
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
      const correlationId = (req as any).correlationId || uuidv4();
      logger.error("Admin list reports failed", { error: e.message, correlationId, stack: e.stack });
      res.status(500).json({ error: "Internal Server Error", correlationId });
    }
  });

  /** @route GET /api/admin/categories — List all categories */
  app.get("/api/admin/categories", adminMiddleware, async (req, res) => {
    try {
      const categories = await db.prepare("SELECT * FROM categories ORDER BY name ASC").all();
      res.json({ categories });
    } catch (e: any) {
      const correlationId = (req as any).correlationId || uuidv4();
      logger.error("Admin list categories failed", { error: e.message, correlationId, stack: e.stack });
      res.status(500).json({ error: "Internal Server Error", correlationId });
    }
  });

  /** @route POST /api/admin/categories — Create a new category */
  app.post("/api/admin/categories", adminMiddleware, async (req, res) => {
    const input = parseBody(createCategorySchema, req.body, res);
    if (!input) return;
    try {
      const id = uuidv4();
      await db.prepare("INSERT INTO categories (id, name, description, icon, status) VALUES (?, ?, ?, ?, ?)").run(
        id, input.name, input.description || "", input.icon || "", input.status || "active"
      );
      res.status(201).json({ id, message: "Category created successfully" });
    } catch (e: any) {
      const correlationId = (req as any).correlationId || uuidv4();
      logger.error("Admin create category failed", { error: e.message, correlationId, stack: e.stack });
      res.status(500).json({ error: "Internal Server Error", correlationId });
    }
  });

  /** @route DELETE /api/admin/categories/:id — Delete a category */
  app.delete("/api/admin/categories/:id", adminMiddleware, async (req, res) => {
    try {
      await db.prepare("DELETE FROM categories WHERE id = ?").run(req.params.id);
      res.json({ message: "Category deleted successfully" });
    } catch (e: any) {
      const correlationId = (req as any).correlationId || uuidv4();
      logger.error("Admin delete category failed", { error: e.message, correlationId, stack: e.stack });
      res.status(500).json({ error: "Internal Server Error", correlationId });
    }
  });

  /** @route GET /api/admin/pdf-reviews — List all PDF reviews (admin only) */
  app.get("/api/admin/pdf-reviews", adminMiddleware, async (req, res) => {
    try {
      const statusFilter = req.query.status as string | undefined;
      let query = `
        SELECT pr.*, b.title as book_title, b.image_url as book_image, b.pdf_url as book_pdf_url,
               b.status as book_status, u.name as uploader_name, u.email as uploader_email
        FROM pdf_reviews pr
        JOIN books b ON pr.book_id = b.id
        JOIN users u ON pr.uploader_id = u.id
      `;
      const params: string[] = [];
      if (statusFilter && ["pending", "approved", "rejected"].includes(statusFilter)) {
        query += " WHERE pr.status = ?";
        params.push(statusFilter);
      }
      query += " ORDER BY pr.created_at DESC";
      const reviews = await db.prepare(query).all(...params);
      res.json({ reviews });
    } catch (e: any) {
      const correlationId = (req as any).correlationId || uuidv4();
      logger.error("Admin list pdf reviews failed", { error: e.message, correlationId, stack: e.stack });
      res.status(500).json({ error: "Internal Server Error", correlationId });
    }
  });

  /** @route PUT /api/admin/pdf-reviews/:id — Approve or reject a PDF review (admin only) */
  app.put("/api/admin/pdf-reviews/:id", adminMiddleware, async (req, res) => {
    try {
      const { status, rejection_reason, notes } = req.body;
      if (!["approved", "rejected"].includes(status)) {
        return res.status(400).json({ error: t("admin.invalid_status") });
      }
      const review = await db.prepare("SELECT * FROM pdf_reviews WHERE id = ?").get(req.params.id) as any;
      if (!review) return res.status(404).json({ error: t("pdf_review.not_found" as any) });
      if (review.status !== "pending") return res.status(400).json({ error: t("pdf_review.already_reviewed" as any) });

      const bookStatus = status === "approved" ? "active" : "rejected";
      await db.prepare(`
        UPDATE pdf_reviews SET status = ?, reviewer_id = ?, rejection_reason = COALESCE(?, rejection_reason),
          notes = COALESCE(?, notes), updated_at = NOW() WHERE id = ?
      `).run(status, req.userId, rejection_reason || null, notes || null, req.params.id);
      await db.prepare("UPDATE books SET status = ?, updated_at = NOW() WHERE id = ?").run(bookStatus, review.book_id);

      res.json({ message: t("pdf_review.status_updated" as any), book_status: bookStatus });
    } catch (e: any) {
      const correlationId = (req as any).correlationId || uuidv4();
      logger.error("Admin update pdf review failed", { error: e.message, correlationId, stack: e.stack });
      res.status(500).json({ error: "Internal Server Error", correlationId });
    }
  });
}
