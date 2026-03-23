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
import { anonymizeUserData, parseBody, adUpload, saveUploadBuffer } from "./helpers";
import { createCategorySchema } from "./schemas";
import t from "../i18n";

export function registerAdminRoutes(app: Express) {
    /** @route POST /api/admin/ads/upload — Upload ad media to Azure (admin only) */
    app.post("/api/admin/ads/upload", adminMiddleware, adUpload.single("media"), async (req, res) => {
        try {
            if (!req.file) return res.status(400).json({ error: "No file uploaded" });
            
            const filename = `ad-${uuidv4()}-${Date.now()}.${req.file.originalname.split('.').pop()}`;
            const subdir = "ads";
            
            const url = await saveUploadBuffer({
                buffer: req.file.buffer,
                subdir,
                filename,
                contentType: req.file.mimetype
            });
            
            res.json({ 
                url, 
                filename,
                size: req.file.size,
                mimetype: req.file.mimetype 
            });
        } catch (e: any) {
            res.status(500).json({ error: e.message });
        }
    });

  /** @route GET /api/admin/users — List all users (admin only) */
  app.get("/api/admin/users", adminMiddleware, async (_req, res) => {
    try {
      const users = await db.prepare(`
        SELECT id, user_id, email, name, phone, address, is_verified, is_admin, role, seller_level, created_at
        FROM users ORDER BY created_at DESC
      `).all();
      res.json({ users });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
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
      res.json({ user });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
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
      res.status(500).json({ error: e.message });
    }
  });

  /** @route DELETE /api/admin/users/:id — Anonymize a user account (admin only) */
  app.delete("/api/admin/users/:id", adminMiddleware, async (req, res) => {
    try {
      await anonymizeUserData(String(req.params.id));
      res.json({ message: t("admin.user_deleted") });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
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
      res.status(500).json({ error: e.message });
    }
  });

  /** @route GET /api/admin/reports — List all reports (admin only) */
  app.get("/api/admin/reports", adminMiddleware, async (_req, res) => {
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

  /** @route GET /api/admin/categories — List all categories */
  app.get("/api/admin/categories", adminMiddleware, async (_req, res) => {
    try {
      const categories = await db.prepare("SELECT * FROM categories ORDER BY name ASC").all();
      res.json({ categories });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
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
      res.status(500).json({ error: e.message });
    }
  });

  /** @route DELETE /api/admin/categories/:id — Delete a category */
  app.delete("/api/admin/categories/:id", adminMiddleware, async (req, res) => {
    try {
      await db.prepare("DELETE FROM categories WHERE id = ?").run(req.params.id);
      res.json({ message: "Category deleted successfully" });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });
}
