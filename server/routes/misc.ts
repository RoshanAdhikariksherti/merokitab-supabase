/**
 * @module routes/misc
 * Miscellaneous routes: reports, badges, stats, location, health, metrics, backup.
 *
 * @route POST /api/reports
 * @route GET  /api/badges
 * @route GET  /api/stats
 * @route PUT  /api/location
 * @route GET  /healthz
 * @route GET  /readyz
 * @route GET  /metrics
 * @route POST /api/internal/db/backup
 */
import type { Express } from "express";
import { v4 as uuidv4 } from "uuid";
import { db } from "../database";
import { createDatabaseBackup, pruneOldBackups } from "../database";
import { authMiddleware } from "./middleware";
import { parseBody } from "./helpers";
import { updateLocationSchema } from "./schemas";
import t from "../i18n";
import logger from "../utils/logger";

export function registerMiscRoutes(app: Express) {
  /** @route POST /api/reports — Submit a user report */
  app.post("/api/reports", authMiddleware, async (req, res) => {
    const { reportedUserId, reportType, description } = req.body;
    await db.prepare("INSERT INTO reports (id, reporter_id, reported_user_id, report_type, description) VALUES (?, ?, ?, ?, ?)").run(uuidv4(), req.userId, reportedUserId || null, reportType, description || "");
    res.json({ message: t("reports.submitted") });
  });

  /** @route GET /api/badges — Get all badges with earned status for current user */
  app.get("/api/badges", authMiddleware, async (req, res) => {
    const earned = await db.prepare("SELECT * FROM badges WHERE user_id = ?").all(req.userId);
    const allBadges = [
      { name: "First Sale", icon: "\u{1F3F7}\uFE0F" },
      { name: "5 Sales", icon: "\u2B50" },
      { name: "Top Seller", icon: "\u{1F3C6}" },
      { name: "Speed Seller", icon: "\u26A1" },
      { name: "Near Me", icon: "\u{1F50D}" },
      { name: "Verified", icon: "\u2714\uFE0F" },
      { name: "25 Sales", icon: "\u{1F3AF}" },
      { name: "Hotel", icon: "\u{1F3E8}" },
      { name: "First Purchase", icon: "\u{1F6CD}\uFE0F" },
      { name: "Book Lover", icon: "\u{1F4DA}" },
    ];
    const result = allBadges.map((b) => ({ ...b, earned: earned.some((e) => e.badge_name === b.name) }));
    res.json({ badges: result });
  });

  /** @route GET /api/stats — Get platform-wide statistics */
  app.get("/api/stats", async (_req, res) => {
    const totalBooks = await db.prepare("SELECT COUNT(*) as c FROM books WHERE status = 'active'").get();
    const totalUsers = await db.prepare("SELECT COUNT(*) as c FROM users").get();
    const totalSold = await db.prepare("SELECT COUNT(*) as c FROM books WHERE status = 'sold'").get();
    res.json({ activeBooks: totalBooks.c, users: totalUsers.c, soldBooks: totalSold.c });
  });

  /** @route PUT /api/location — Update current user's location */
  app.put("/api/location", authMiddleware, async (req, res) => {
    const input = parseBody(updateLocationSchema, req.body, res);
    if (!input) return;
    const { latitude, longitude, locationName } = input;
    await db.prepare("UPDATE users SET latitude = ?, longitude = ?, location_name = COALESCE(?, location_name) WHERE id = ?").run(latitude, longitude, locationName, req.userId);
    await db.prepare("INSERT INTO location_history (id, user_id, latitude, longitude, location_name, source) VALUES (?, ?, ?, ?, ?, 'app')").run(uuidv4(), req.userId, latitude, longitude, locationName || "");
    res.json({ message: t("location.updated") });
  });

  /** @route GET /healthz — Health check endpoint */
  app.get("/healthz", (_req, res) => {
    res.json({ status: "ok", uptime: Math.round(process.uptime()), timestamp: new Date().toISOString() });
  });

  /** @route GET /readyz — Readiness check (verifies database connectivity) */
  app.get("/readyz", async (_req, res) => {
    try {
      await db.prepare("SELECT 1 as ok").get();
      res.json({ status: "ready", timestamp: new Date().toISOString() });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Readiness check failed";
      res.status(503).json({ status: "not_ready", error: message });
    }
  });

  /** @route GET /metrics — Basic platform metrics */
  app.get("/metrics", async (_req, res) => {
    try {
      const users = await db.prepare("SELECT COUNT(*) as count FROM users").get();
      const books = await db.prepare("SELECT COUNT(*) as count FROM books").get();
      const orders = await db.prepare("SELECT COUNT(*) as count FROM orders").get();
      const pendingPayments = await db.prepare("SELECT COUNT(*) as count FROM orders WHERE payment_status = 'pending'").get();
      const chats = await db.prepare("SELECT COUNT(*) as count FROM chats").get();
      const unreadMessages = await db.prepare("SELECT COUNT(*) as count FROM messages WHERE is_read = 0").get();
      return res.json({
        timestamp: new Date().toISOString(),
        metrics: {
          users: users.count, books: books.count, orders: orders.count,
          pendingPayments: pendingPayments.count, chats: chats.count,
          unreadMessages: unreadMessages.count,
        },
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Metrics unavailable";
      return res.status(500).json({ error: message });
    }
  });

  /** @route POST /api/internal/db/backup — Trigger a database backup (requires token) */
  app.post("/api/internal/db/backup", async (req, res) => {
    const backupToken = process.env.DB_BACKUP_TOKEN?.trim();
    const providedToken = req.header("x-backup-token")?.trim();
    if (!backupToken || providedToken !== backupToken) {
      return res.status(401).json({ error: "Unauthorized backup request" });
    }
    try {
      const backup = await createDatabaseBackup();
      const prune = await pruneOldBackups();
      return res.json({ ok: true, backup, prune });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Backup failed";
      return res.status(500).json({ error: message });
    }
  });
}
