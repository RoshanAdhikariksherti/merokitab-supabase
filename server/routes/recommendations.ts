import type { Express } from "express";
import { db } from "../database";
import { authMiddleware } from "./middleware";
import { parseBody } from "./helpers";
import { recommendationPreferencesSchema } from "./schemas";
import logger from "../utils/logger";

export interface BookRecommendation {
  id: string;
  title: string;
  author: string;
  price: number;
  image_url?: string;
  category: string;
  condition: string;
  location: string;
  seller_id: string;
  seller_name: string;
  similarity_score: number;
  recommendation_type: 'behavioral' | 'collaborative' | 'location' | 'trending';
}

export interface UserBehaviorProfile {
  user_id: string;
  preferred_categories: string[];
  preferred_price_range: { min: number; max: number };
  preferred_conditions: string[];
  location: string;
  search_patterns: string[];
  interaction_history: {
    viewed_books: string[];
    favorited_books: string[];
    purchased_books: string[];
    search_queries: string[];
  };
  behavioral_score: number;
}

export class RecommendationEngine {
  private static instance: RecommendationEngine;

  static getInstance(): RecommendationEngine {
    if (!RecommendationEngine.instance) {
      RecommendationEngine.instance = new RecommendationEngine();
    }
    return RecommendationEngine.instance;
  }

  /**
   * Build user behavior profile from analytics data
   */
  async buildUserProfile(userId: string): Promise<UserBehaviorProfile> {
    try {
      // Get user's interaction history from analytics
      const interactions = await db.prepare(`
        SELECT event_name, properties_json, created_at
        FROM analytics_events
        WHERE user_id = ? AND event_name IN ('book_view', 'book_favorite', 'book_purchase', 'search_query')
        ORDER BY created_at DESC
        LIMIT 1000
      `).all(userId) as any[];

      // Get user's location and preferences
      const userPrefs = await db.prepare(`
        SELECT location, preferred_categories, preferred_price_min, preferred_price_max, preferred_conditions
        FROM user_preferences
        WHERE user_id = ?
      `).get(userId) as any;

      // Analyze interaction patterns
      const viewedBooks: string[] = [];
      const favoritedBooks: string[] = [];
      const purchasedBooks: string[] = [];
      const searchQueries: string[] = [];
      const categories: { [key: string]: number } = {};
      const conditions: { [key: string]: number } = {};
      const priceRanges: number[] = [];

      for (const interaction of interactions) {
        const props = JSON.parse(interaction.properties_json || '{}');

        switch (interaction.event_name) {
          case 'book_view':
            if (props.book_id) viewedBooks.push(props.book_id);
            if (props.category) categories[props.category] = (categories[props.category] || 0) + 1;
            if (props.condition) conditions[props.condition] = (conditions[props.condition] || 0) + 1;
            if (props.price) priceRanges.push(props.price);
            break;
          case 'book_favorite':
            if (props.book_id) favoritedBooks.push(props.book_id);
            break;
          case 'book_purchase':
            if (props.book_id) purchasedBooks.push(props.book_id);
            break;
          case 'search_query':
            if (props.query) searchQueries.push(props.query);
            break;
        }
      }

      // Calculate behavioral score based on engagement
      const behavioralScore = Math.min(100,
        (viewedBooks.length * 1) +
        (favoritedBooks.length * 3) +
        (purchasedBooks.length * 5) +
        (searchQueries.length * 0.5)
      );

      return {
        user_id: userId,
        preferred_categories: Object.keys(categories).sort((a, b) => categories[b] - categories[a]).slice(0, 5),
        preferred_price_range: {
          min: priceRanges.length > 0 ? Math.min(...priceRanges) : 0,
          max: priceRanges.length > 0 ? Math.max(...priceRanges) : 10000
        },
        preferred_conditions: Object.keys(conditions).sort((a, b) => conditions[b] - conditions[a]).slice(0, 3),
        location: userPrefs?.location || '',
        search_patterns: searchQueries.slice(0, 20),
        interaction_history: {
          viewed_books: viewedBooks.slice(0, 50),
          favorited_books: favoritedBooks.slice(0, 20),
          purchased_books: purchasedBooks.slice(0, 20),
          search_queries: searchQueries.slice(0, 20)
        },
        behavioral_score: behavioralScore
      };
    } catch (error) {
      logger.error('Failed to build user profile', { userId, error });
      return this.getDefaultProfile(userId);
    }
  }

  private getDefaultProfile(userId: string): UserBehaviorProfile {
    return {
      user_id: userId,
      preferred_categories: [],
      preferred_price_range: { min: 0, max: 10000 },
      preferred_conditions: ['good'],
      location: '',
      search_patterns: [],
      interaction_history: {
        viewed_books: [],
        favorited_books: [],
        purchased_books: [],
        search_queries: []
      },
      behavioral_score: 0
    };
  }

  /**
   * Generate behavioral recommendations based on user interaction patterns
   */
  async getBehavioralRecommendations(userId: string, limit: number = 20): Promise<BookRecommendation[]> {
    const profile = await this.buildUserProfile(userId);

    if (profile.behavioral_score < 10) {
      return this.getLocationBasedRecommendations(userId, limit);
    }

    try {
      let query = `
        SELECT
          b.id, b.title, b.author, b.price, b.image_url, b.category, b.condition,
          b.location_name AS location,
          u.id as seller_id, u.name as seller_name
        FROM books b
        JOIN users u ON b.seller_id = u.id
        WHERE b.status = 'active' AND b.seller_id != ?
      `;

      const params: any[] = [userId];
      const conditions: string[] = [];

      // Category preferences
      if (profile.preferred_categories.length > 0) {
        conditions.push(`b.category IN (${profile.preferred_categories.map(() => '?').join(',')})`);
        params.push(...profile.preferred_categories);
      }

      // Price range preferences
      conditions.push(`b.price BETWEEN ? AND ?`);
      params.push(profile.preferred_price_range.min, profile.preferred_price_range.max);

      // Condition preferences
      if (profile.preferred_conditions.length > 0) {
        conditions.push(`b.condition IN (${profile.preferred_conditions.map(() => '?').join(',')})`);
        params.push(...profile.preferred_conditions);
      }

      // Exclude already interacted books
      const allInteractedBooks = [
        ...profile.interaction_history.viewed_books,
        ...profile.interaction_history.favorited_books,
        ...profile.interaction_history.purchased_books
      ];

      if (allInteractedBooks.length > 0) {
        conditions.push(`b.id NOT IN (${allInteractedBooks.map(() => '?').join(',')})`);
        params.push(...allInteractedBooks);
      }

      if (conditions.length > 0) {
        query += ` AND ${conditions.join(' AND ')}`;
      }

      query += ` ORDER BY b.created_at DESC LIMIT ?`;
      params.push(limit);

      const books = await db.prepare(query).all(...params) as any[];

      return books.map(book => ({
        ...book,
        similarity_score: this.calculateSimilarityScore(book, profile),
        recommendation_type: 'behavioral' as const
      }));

    } catch (error) {
      logger.error('Failed to get behavioral recommendations', { userId, error });
      return [];
    }
  }

  /**
   * Generate collaborative filtering recommendations based on co-purchases.
   *
   * Purchases are recorded in orders/order_items (transactions is a wallet ledger).
   * Since each physical copy is marked 'sold' once purchased, we recommend still-active
   * books that share a category or seller with items bought by users who bought
   * the same books as the current user.
   */
  async getCollaborativeRecommendations(userId: string, limit: number = 20): Promise<BookRecommendation[]> {
    try {
      const recommendations = await db.prepare(`
        WITH my_purchases AS (
          SELECT DISTINCT oi.book_id
          FROM orders o
          JOIN order_items oi ON oi.order_id = o.id
          WHERE o.buyer_id = ? AND o.payment_status = 'completed'
        ),
        similar_users AS (
          SELECT o2.buyer_id AS id, u2.name,
                 COUNT(DISTINCT oi2.book_id) AS common_purchases
          FROM my_purchases mp
          JOIN order_items oi2 ON oi2.book_id = mp.book_id
          JOIN orders o2 ON o2.id = oi2.order_id
            AND o2.payment_status = 'completed'
            AND o2.buyer_id != ?
          JOIN users u2 ON u2.id = o2.buyer_id
          GROUP BY o2.buyer_id, u2.name
          ORDER BY common_purchases DESC
          LIMIT 10
        ),
        seed_books AS (
          SELECT DISTINCT b2.id, b2.category, b2.seller_id
          FROM order_items oi3
          JOIN orders o3 ON o3.id = oi3.order_id AND o3.payment_status = 'completed'
          JOIN books b2 ON b2.id = oi3.book_id
          WHERE o3.buyer_id IN (SELECT id FROM similar_users)
            AND b2.id NOT IN (SELECT book_id FROM my_purchases)
        )
        SELECT
          b.id, b.title, b.author, b.price, b.image_url, b.category, b.condition,
          b.location_name AS location,
          u.id AS seller_id, u.name AS seller_name,
          (
            (SELECT COUNT(*) FROM seed_books sb WHERE sb.category = b.category)
            + (SELECT COUNT(*) FROM seed_books sb2 WHERE sb2.seller_id = b.seller_id)
          ) AS purchase_count
        FROM books b
        JOIN users u ON u.id = b.seller_id
        WHERE b.status = 'active'
          AND b.seller_id != ?
          AND b.id NOT IN (SELECT book_id FROM my_purchases)
          AND (
            b.category IN (SELECT category FROM seed_books)
            OR b.seller_id IN (SELECT seller_id FROM seed_books)
          )
        ORDER BY purchase_count DESC, b.created_at DESC
        LIMIT ?
      `).all(userId, userId, userId, limit) as any[];

      return recommendations.map(book => ({
        ...book,
        similarity_score: Math.min(1, Number(book.purchase_count || 0) / 10),
        recommendation_type: 'collaborative' as const
      }));

    } catch (error) {
      logger.error('Failed to get collaborative recommendations', { userId, error });
      return [];
    }
  }

  /**
   * Generate location-based recommendations.
   * location_name is stored encrypted, so proximity is matched via plain
   * latitude/longitude columns using a bounding box (~15km).
   */
  async getLocationBasedRecommendations(userId: string, limit: number = 20): Promise<BookRecommendation[]> {
    try {
      const userLocation = await db.prepare(`
        SELECT latitude, longitude FROM users WHERE id = ?
      `).get(userId) as any;

      if (!userLocation || userLocation.latitude == null || userLocation.longitude == null) {
        return this.getTrendingRecommendations(limit);
      }

      const latDelta = 0.135; // ~15 km
      const lngDelta = 0.135 / Math.max(0.1, Math.cos(userLocation.latitude * Math.PI / 180));

      const recommendations = await db.prepare(`
        SELECT
          b.id, b.title, b.author, b.price, b.image_url, b.category, b.condition,
          b.location_name AS location,
          u.id as seller_id, u.name as seller_name,
          SQRT(POWER(b.latitude - ?, 2) + POWER(b.longitude - ?, 2)) AS distance
        FROM books b
        JOIN users u ON b.seller_id = u.id
        WHERE b.status = 'active'
          AND b.seller_id != ?
          AND b.latitude BETWEEN ? AND ?
          AND b.longitude BETWEEN ? AND ?
        ORDER BY distance ASC, b.created_at DESC
        LIMIT ?
      `).all(
        userLocation.latitude,
        userLocation.longitude,
        userId,
        userLocation.latitude - latDelta,
        userLocation.latitude + latDelta,
        userLocation.longitude - lngDelta,
        userLocation.longitude + lngDelta,
        limit
      ) as any[];

      return recommendations.map(book => ({
        ...book,
        similarity_score: 0.8, // High score for location match
        recommendation_type: 'location' as const
      }));

    } catch (error) {
      logger.error('Failed to get location-based recommendations', { userId, error });
      return [];
    }
  }

  /**
   * Generate trending recommendations based on recent activity
   */
  async getTrendingRecommendations(limit: number = 20): Promise<BookRecommendation[]> {
    try {
      const recommendations = await db.prepare(`
        SELECT
          b.id, b.title, b.author, b.price, b.image_url, b.category, b.condition,
          b.location_name AS location,
          u.id as seller_id, u.name as seller_name,
          COUNT(ae.id) as view_count
        FROM books b
        JOIN users u ON b.seller_id = u.id
        LEFT JOIN analytics_events ae ON ae.properties_json LIKE '%' || b.id || '%'
          AND ae.event_name = 'book_view'
          AND ae.created_at > NOW() - INTERVAL '7 days'
        WHERE b.status = 'active'
          AND b.created_at > NOW() - INTERVAL '30 days'
        GROUP BY b.id, b.title, b.author, b.price, b.image_url, b.category, b.condition, b.location_name, u.id, u.name
        ORDER BY view_count DESC, b.created_at DESC
        LIMIT ?
      `).all(limit) as any[];

      return recommendations.map(book => ({
        ...book,
        similarity_score: Math.min(1, book.view_count / 100), // Normalize based on view count
        recommendation_type: 'trending' as const
      }));

    } catch (error) {
      logger.error('Failed to get trending recommendations', { error });
      return [];
    }
  }

  /**
   * Get personalized recommendations combining all algorithms
   */
  async getPersonalizedRecommendations(userId: string, limit: number = 20): Promise<BookRecommendation[]> {
    const [behavioral, collaborative, location, trending] = await Promise.all([
      this.getBehavioralRecommendations(userId, Math.floor(limit * 0.4)),
      this.getCollaborativeRecommendations(userId, Math.floor(limit * 0.3)),
      this.getLocationBasedRecommendations(userId, Math.floor(limit * 0.2)),
      this.getTrendingRecommendations(Math.floor(limit * 0.1))
    ]);

    // Combine and deduplicate recommendations
    const allRecommendations = [...behavioral, ...collaborative, ...location, ...trending];
    const seen = new Set<string>();
    const uniqueRecommendations: BookRecommendation[] = [];

    for (const rec of allRecommendations) {
      if (!seen.has(rec.id)) {
        seen.add(rec.id);
        uniqueRecommendations.push(rec);
      }
    }

    // Sort by similarity score and recommendation type priority
    return uniqueRecommendations
      .sort((a, b) => {
        // Prioritize recommendation types
        const typePriority = { behavioral: 4, collaborative: 3, location: 2, trending: 1 };
        const typeDiff = typePriority[b.recommendation_type] - typePriority[a.recommendation_type];
        if (typeDiff !== 0) return typeDiff;

        // Then by similarity score
        return b.similarity_score - a.similarity_score;
      })
      .slice(0, limit);
  }

  public calculateSimilarityScore(book: any, profile: UserBehaviorProfile): number {
    let score = 0;

    // Category match
    if (profile.preferred_categories.includes(book.category)) {
      score += 0.3;
    }

    // Price range match
    if (book.price >= profile.preferred_price_range.min && book.price <= profile.preferred_price_range.max) {
      score += 0.2;
    }

    // Condition match
    if (profile.preferred_conditions.includes(book.condition)) {
      score += 0.2;
    }

    // Location match
    if (book.location === profile.location) {
      score += 0.2;
    }

    // Behavioral score influence
    score *= (profile.behavioral_score / 100);

    return Math.min(1, score);
  }
}

export function registerRecommendationRoutes(app: Express) {
  const engine = RecommendationEngine.getInstance();

  // Get personalized recommendations
  app.get("/api/recommendations/personalized", authMiddleware, async (req, res) => {
    try {
      const userId = req.userId!;
      const limit = Math.min(parseInt(req.query.limit as string) || 20, 50);

      const recommendations = await engine.getPersonalizedRecommendations(userId, limit);

      res.json({
        success: true,
        data: recommendations,
        meta: {
          total: recommendations.length,
          types: recommendations.reduce((acc, rec) => {
            acc[rec.recommendation_type] = (acc[rec.recommendation_type] || 0) + 1;
            return acc;
          }, {} as Record<string, number>)
        }
      });
    } catch (error) {
      logger.error("Failed to get personalized recommendations", { error });
      res.status(500).json({ error: "Failed to get recommendations" });
    }
  });

  // Get behavioral recommendations
  app.get("/api/recommendations/behavioral", authMiddleware, async (req, res) => {
    try {
      const userId = req.userId!;
      const limit = Math.min(parseInt(req.query.limit as string) || 20, 50);

      const recommendations = await engine.getBehavioralRecommendations(userId, limit);

      res.json({
        success: true,
        data: recommendations
      });
    } catch (error) {
      logger.error("Failed to get behavioral recommendations", { error });
      res.status(500).json({ error: "Failed to get recommendations" });
    }
  });

  // Get collaborative recommendations
  app.get("/api/recommendations/collaborative", authMiddleware, async (req, res) => {
    try {
      const userId = req.userId!;
      const limit = Math.min(parseInt(req.query.limit as string) || 20, 50);

      const recommendations = await engine.getCollaborativeRecommendations(userId, limit);

      res.json({
        success: true,
        data: recommendations
      });
    } catch (error) {
      logger.error("Failed to get collaborative recommendations", { error });
      res.status(500).json({ error: "Failed to get recommendations" });
    }
  });

  // Update user preferences
  app.post("/api/recommendations/preferences", authMiddleware, async (req, res) => {
    const input = parseBody(recommendationPreferencesSchema, req.body, res);
    if (!input) return;

    try {
      const userId = req.userId!;

      await db.prepare(`
        INSERT INTO user_preferences (
          user_id, location, preferred_categories, preferred_price_min,
          preferred_price_max, preferred_conditions, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, NOW())
        ON CONFLICT (user_id) DO UPDATE SET
          location = EXCLUDED.location,
          preferred_categories = EXCLUDED.preferred_categories,
          preferred_price_min = EXCLUDED.preferred_price_min,
          preferred_price_max = EXCLUDED.preferred_price_max,
          preferred_conditions = EXCLUDED.preferred_conditions,
          updated_at = NOW()
      `).run(
        userId,
        input.location,
        JSON.stringify(input.preferred_categories || []),
        input.preferred_price_min || 0,
        input.preferred_price_max || 10000,
        JSON.stringify(input.preferred_conditions || [])
      );

      res.json({ success: true });
    } catch (error) {
      logger.error("Failed to update user preferences", { error });
      res.status(500).json({ error: "Failed to update preferences" });
    }
  });

  // Get user behavior profile
  app.get("/api/recommendations/profile", authMiddleware, async (req, res) => {
    try {
      const userId = req.userId!;
      const profile = await engine.buildUserProfile(userId);

      res.json({
        success: true,
        data: profile
      });
    } catch (error) {
      logger.error("Failed to get user profile", { error });
      res.status(500).json({ error: "Failed to get profile" });
    }
  });
}