/**
 * @module routes/sellers
 * Seller routes: list and detail.
 *
 * @route GET /api/sellers
 * @route GET /api/sellers/:id
 */
import type { Express } from "express";
import { db } from "../database";
import { getSellerLevel } from "./helpers";
import t from "../i18n";

export function registerSellerRoutes(app: Express) {
  /** @route GET /api/sellers — List top sellers sorted by rating, sales, or recency */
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

  /** @route GET /api/sellers/:id — Get seller profile with books and reviews */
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
}
