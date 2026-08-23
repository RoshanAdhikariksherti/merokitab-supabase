/**
 * @module routes/reviews
 * Review routes: CRUD for book/seller reviews.
 *
 * @route POST   /api/reviews
 * @route PUT    /api/reviews/:id
 * @route DELETE /api/reviews/:id
 * @route GET    /api/reviews/:userId
 */
import type { Express } from "express";
import { v4 as uuidv4 } from "uuid";
import { db } from "../database";
import { authMiddleware } from "./middleware";
import { resolveUserId } from "./helpers";
import t from "../i18n";

/** Recalculate a seller's aggregate rating and review count */
export async function refreshSellerReviewStats(userId: string) {
  const avg = await db.prepare("SELECT AVG(rating) as avg_rating, COUNT(*) as count FROM reviews WHERE reviewed_user_id = ?").get(userId);
  await db.prepare("UPDATE users SET rating = ?, review_count = ? WHERE id = ?").run(
    avg?.count ? Math.round((avg.avg_rating || 0) * 10) / 10 : 0,
    avg?.count || 0,
    userId,
  );
}

export function registerReviewRoutes(app: Express) {
  /** @route POST /api/reviews — Create or update a review for a seller */
  app.post("/api/reviews", authMiddleware, async (req, res) => {
    const { bookId, rating, comment } = req.body;
    const ratingValue = Number(rating);
    if (!Number.isFinite(ratingValue) || ratingValue < 1 || ratingValue > 5) {
      return res.status(400).json({ error: t("reviews.rating_invalid") });
    }
    const targetSellerId = String(req.body.userId || "");
    const currentUserId = (req as any).userId;
    if (targetSellerId === currentUserId) {
      return res.status(400).json({ error: t("reviews.self_review") });
    }
    const existing = (await db.prepare("SELECT id FROM reviews WHERE reviewer_id = ? AND reviewed_user_id = ? LIMIT 1").get(currentUserId, targetSellerId)) as any;
    if (existing) {
      await db.prepare("UPDATE reviews SET rating = ?, comment = ?, book_id = COALESCE(?, book_id) WHERE id = ? AND reviewer_id = ?").run(ratingValue, comment || "", bookId || null, existing.id, currentUserId);
      await refreshSellerReviewStats(targetSellerId);
      return res.json({ message: t("reviews.updated") });
    }
    await db.prepare("INSERT INTO reviews (id, reviewer_id, reviewed_user_id, book_id, rating, comment) VALUES (?, ?, ?, ?, ?, ?)").run(uuidv4(), currentUserId, targetSellerId, bookId || null, ratingValue, comment || "");
    await refreshSellerReviewStats(targetSellerId);
    res.status(201).json({ message: t("reviews.posted") });
  });

  /** @route PUT /api/reviews/:id — Update an existing review */
  app.put("/api/reviews/:id", authMiddleware, async (req, res) => {
    const { rating, comment } = req.body;
    const ratingValue = Number(rating);
    if (!Number.isFinite(ratingValue) || ratingValue < 1 || ratingValue > 5) {
      return res.status(400).json({ error: t("reviews.rating_invalid") });
    }
    const existing = await db.prepare("SELECT reviewed_user_id FROM reviews WHERE id = ? AND reviewer_id = ?").get(req.params.id, req.userId);
    if (!existing) return res.status(404).json({ error: t("reviews.not_found") });
    await db.prepare("UPDATE reviews SET rating = ?, comment = ? WHERE id = ? AND reviewer_id = ?").run(ratingValue, comment || "", req.params.id, req.userId);
    await refreshSellerReviewStats(existing.reviewed_user_id);
    res.json({ message: t("reviews.updated") });
  });

  /** @route DELETE /api/reviews/:id — Delete a review */
  app.delete("/api/reviews/:id", authMiddleware, async (req, res) => {
    const existing = await db.prepare("SELECT reviewed_user_id FROM reviews WHERE id = ? AND reviewer_id = ?").get(req.params.id, req.userId);
    if (!existing) return res.status(404).json({ error: t("reviews.not_found") });
    await db.prepare("DELETE FROM reviews WHERE id = ? AND reviewer_id = ?").run(req.params.id, req.userId);
    await refreshSellerReviewStats(existing.reviewed_user_id);
    res.json({ message: t("reviews.removed") });
  });

  /** @route GET /api/reviews/:userId — Get reviews for a specific user (seller) */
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
}
