/**
 * @module routes/notifications
 * Notification routes: list, mark read, save push token.
 *
 * @route GET  /api/notifications
 * @route PUT  /api/notifications/:id/read
 * @route PUT  /api/notifications/read-all
 * @route POST /api/notifications/push-token
 */
import type { Express } from "express";
import { db } from "../database";
import { authMiddleware } from "./middleware";
import { parseBody } from "./helpers";
import { savePushTokenSchema } from "./schemas";
import t from "../i18n";

export function registerNotificationRoutes(app: Express) {
  /** @route GET /api/notifications — List notifications for current user */
  app.get("/api/notifications", authMiddleware, async (req, res) => {
    const notifications = await db.prepare("SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 30").all(req.userId);
    const unreadCount = await db.prepare("SELECT COUNT(*) as count FROM notifications WHERE user_id = ? AND is_read = 0").get(req.userId);
    res.json({ notifications, unreadCount: unreadCount.count });
  });

  /** @route PUT /api/notifications/:id/read — Mark a single notification as read */
  app.put("/api/notifications/:id/read", authMiddleware, async (req, res) => {
    const output = await db.prepare("UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?").run(req.params.id, req.userId);
    if (!output.changes) return res.status(404).json({ error: t("notifications.not_found") });
    res.json({ message: t("notifications.read") });
  });

  /** @route PUT /api/notifications/read-all — Mark all notifications as read */
  app.put("/api/notifications/read-all", authMiddleware, async (req, res) => {
    await db.prepare("UPDATE notifications SET is_read = 1 WHERE user_id = ?").run(req.userId);
    res.json({ message: t("notifications.read_all") });
  });

  /** @route POST /api/notifications/push-token — Save the Expo push token */
  app.post("/api/notifications/push-token", authMiddleware, async (req, res) => {
    const input = parseBody(savePushTokenSchema, req.body, res);
    if (!input) return;
    await db.prepare("UPDATE users SET push_token = ?, push_token_updated_at = NOW(), updated_at = NOW() WHERE id = ?").run(input.token, req.userId);
    res.json({ message: t("notifications.push_saved") });
  });
}
