import type { Express } from "express";
import { db } from "../database";
import { adminMiddleware, authMiddleware } from "./middleware";
import logger from "../utils/logger";

export interface UserBehaviorAnalytics {
  user_id: string;
  engagement_score: number;
  activity_level: 'low' | 'medium' | 'high' | 'very_high';
  preferred_times: string[];
  device_preference: string;
  category_interests: Array<{ category: string; score: number }>;
  price_sensitivity: 'low' | 'medium' | 'high';
  purchase_frequency: number;
  average_session_duration: number;
  bounce_rate: number;
  conversion_funnel: {
    awareness: number;
    interest: number;
    consideration: number;
    purchase: number;
  };
  retention_metrics: {
    day_1: number;
    day_7: number;
    day_30: number;
  };
}

export interface SystemAnalytics {
  total_users: number;
  active_users_today: number;
  active_users_week: number;
  active_users_month: number;
  total_books: number;
  total_transactions: number;
  average_order_value: number;
  top_categories: Array<{ category: string; count: number }>;
  revenue_trends: Array<{ date: string; revenue: number }>;
  user_acquisition: Array<{ date: string; new_users: number }>;
  engagement_metrics: {
    average_session_duration: number;
    pages_per_session: number;
    bounce_rate: number;
  };
  performance_metrics: {
    api_response_time: number;
    error_rate: number;
    uptime_percentage: number;
  };
}

export class AdvancedAnalyticsEngine {
  private static instance: AdvancedAnalyticsEngine;

  static getInstance(): AdvancedAnalyticsEngine {
    if (!AdvancedAnalyticsEngine.instance) {
      AdvancedAnalyticsEngine.instance = new AdvancedAnalyticsEngine();
    }
    return AdvancedAnalyticsEngine.instance;
  }

  /**
   * Calculate comprehensive user behavior analytics
   */
  async calculateUserBehaviorAnalytics(userId: string): Promise<UserBehaviorAnalytics> {
    try {
      // Get user's activity data from the last 30 days
      const thirtyDaysAgo = new Date();
      thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

      const userEvents = await db.prepare(`
        SELECT
          event_name,
          screen_name,
          properties_json,
          platform,
          device_os,
          created_at,
          strftime('%H', created_at) as hour,
          strftime('%w', created_at) as day_of_week
        FROM analytics_events
        WHERE user_id = ?
          AND created_at >= ?
          AND event_name NOT IN ('app_open', 'app_close')
        ORDER BY created_at DESC
      `).all(userId, thirtyDaysAgo.toISOString()) as any[];

      // Calculate engagement score (0-100)
      const engagementScore = this.calculateEngagementScore(userEvents);

      // Determine activity level
      const activityLevel = this.determineActivityLevel(engagementScore);

      // Analyze preferred usage times
      const preferredTimes = this.analyzePreferredTimes(userEvents);

      // Determine device preference
      const devicePreference = this.analyzeDevicePreference(userEvents);

      // Analyze category interests
      const categoryInterests = await this.analyzeCategoryInterests(userId);

      // Calculate price sensitivity
      const priceSensitivity = await this.calculatePriceSensitivity(userId);

      // Calculate purchase frequency
      const purchaseFrequency = await this.calculatePurchaseFrequency(userId);

      // Calculate session analytics
      const sessionAnalytics = await this.calculateSessionAnalytics(userId);

      // Calculate conversion funnel
      const conversionFunnel = await this.calculateConversionFunnel(userId);

      // Calculate retention metrics
      const retentionMetrics = await this.calculateRetentionMetrics(userId);

      return {
        user_id: userId,
        engagement_score: engagementScore,
        activity_level: activityLevel,
        preferred_times: preferredTimes,
        device_preference: devicePreference,
        category_interests: categoryInterests,
        price_sensitivity: priceSensitivity,
        purchase_frequency: purchaseFrequency,
        average_session_duration: sessionAnalytics.average_duration,
        bounce_rate: sessionAnalytics.bounce_rate,
        conversion_funnel: conversionFunnel,
        retention_metrics: retentionMetrics
      };

    } catch (error) {
      logger.error('Failed to calculate user behavior analytics', { userId, error });
      return this.getDefaultUserAnalytics(userId);
    }
  }

  /**
   * Calculate system-wide analytics
   */
  async calculateSystemAnalytics(): Promise<SystemAnalytics> {
    try {
      const now = new Date();
      const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      const weekAgo = new Date(today.getTime() - 7 * 24 * 60 * 60 * 1000);
      const monthAgo = new Date(today.getTime() - 30 * 24 * 60 * 60 * 1000);

      // Basic counts
      const [userStats] = await db.prepare(`
        SELECT
          COUNT(*) as total_users,
          COUNT(CASE WHEN last_login_at >= ? THEN 1 END) as active_today,
          COUNT(CASE WHEN last_login_at >= ? THEN 1 END) as active_week,
          COUNT(CASE WHEN last_login_at >= ? THEN 1 END) as active_month
        FROM users
      `).all(today.toISOString(), weekAgo.toISOString(), monthAgo.toISOString()) as any[];

      const [bookStats] = await db.prepare(`
        SELECT COUNT(*) as total_books FROM books WHERE status = 'active'
      `).all() as any[];

      const [transactionStats] = await db.prepare(`
        SELECT
          COUNT(*) as total_transactions,
          AVG(total_amount) as average_order_value
        FROM orders
        WHERE payment_status = 'completed'
      `).all() as any[];

      // Top categories
      const topCategories = await db.prepare(`
        SELECT category, COUNT(*) as count
        FROM books
        WHERE status = 'active' AND category IS NOT NULL AND category != ''
        GROUP BY category
        ORDER BY count DESC
        LIMIT 10
      `).all() as any[];

      // Revenue trends (last 30 days)
      const revenueTrends = await db.prepare(`
        SELECT
          DATE(created_at) as date,
          SUM(total_amount) as revenue
        FROM orders
        WHERE payment_status = 'completed'
          AND created_at >= ?
        GROUP BY DATE(created_at)
        ORDER BY date DESC
        LIMIT 30
      `).all(monthAgo.toISOString()) as any[];

      // User acquisition (last 30 days)
      const userAcquisition = await db.prepare(`
        SELECT
          DATE(created_at) as date,
          COUNT(*) as new_users
        FROM users
        WHERE created_at >= ?
        GROUP BY DATE(created_at)
        ORDER BY date DESC
        LIMIT 30
      `).all(monthAgo.toISOString()) as any[];

      // Engagement metrics
      const engagementMetrics = await this.calculateEngagementMetrics();

      // Performance metrics
      const performanceMetrics = await this.calculatePerformanceMetrics();

      return {
        total_users: userStats.total_users || 0,
        active_users_today: userStats.active_today || 0,
        active_users_week: userStats.active_week || 0,
        active_users_month: userStats.active_month || 0,
        total_books: bookStats.total_books || 0,
        total_transactions: transactionStats.total_transactions || 0,
        average_order_value: transactionStats.average_order_value || 0,
        top_categories: topCategories,
        revenue_trends: revenueTrends,
        user_acquisition: userAcquisition,
        engagement_metrics: engagementMetrics,
        performance_metrics: performanceMetrics
      };

    } catch (error) {
      logger.error('Failed to calculate system analytics', { error });
      return this.getDefaultSystemAnalytics();
    }
  }

  /**
   * Calculate engagement score based on user activity
   */
  private calculateEngagementScore(events: any[]): number {
    if (events.length === 0) return 0;

    let score = 0;

    // Base score from event count
    score += Math.min(events.length * 2, 40);

    // Bonus for diverse activities
    const uniqueEvents = new Set(events.map(e => e.event_name));
    score += uniqueEvents.size * 5;

    // Bonus for recent activity
    const recentEvents = events.filter(e => {
      const eventDate = new Date(e.created_at);
      const weekAgo = new Date();
      weekAgo.setDate(weekAgo.getDate() - 7);
      return eventDate >= weekAgo;
    });
    score += (recentEvents.length / events.length) * 30;

    // Bonus for interaction depth
    const interactionEvents = events.filter(e =>
      ['book_view', 'book_favorite', 'book_purchase', 'chat_message', 'review_submit'].includes(e.event_name)
    );
    score += (interactionEvents.length / events.length) * 25;

    return Math.min(100, Math.max(0, score));
  }

  /**
   * Determine activity level from engagement score
   */
  private determineActivityLevel(score: number): 'low' | 'medium' | 'high' | 'very_high' {
    if (score >= 80) return 'very_high';
    if (score >= 60) return 'high';
    if (score >= 40) return 'medium';
    return 'low';
  }

  /**
   * Analyze preferred usage times
   */
  private analyzePreferredTimes(events: any[]): string[] {
    const hourCounts: { [key: string]: number } = {};

    events.forEach(event => {
      const hour = event.hour;
      hourCounts[hour] = (hourCounts[hour] || 0) + 1;
    });

    return Object.entries(hourCounts)
      .sort(([, a], [, b]) => b - a)
      .slice(0, 3)
      .map(([hour]) => `${hour}:00`);
  }

  /**
   * Analyze device preference
   */
  private analyzeDevicePreference(events: any[]): string {
    const deviceCounts: { [key: string]: number } = {};

    events.forEach(event => {
      const device = event.platform || 'unknown';
      deviceCounts[device] = (deviceCounts[device] || 0) + 1;
    });

    const [topDevice] = Object.entries(deviceCounts)
      .sort(([, a], [, b]) => b - a);

    return topDevice ? topDevice[0] : 'unknown';
  }

  /**
   * Analyze category interests
   */
  private async analyzeCategoryInterests(userId: string): Promise<Array<{ category: string; score: number }>> {
    try {
      const categoryData = await db.prepare(`
        SELECT
          COALESCE(b.category, 'uncategorized') as category,
          COUNT(ae.id) as interaction_count,
          AVG(CASE WHEN ae.event_name = 'book_favorite' THEN 3
                   WHEN ae.event_name = 'book_purchase' THEN 5
                   ELSE 1 END) as weight
        FROM analytics_events ae
        LEFT JOIN books b ON json_extract(ae.properties_json, '$.book_id') = b.id
        WHERE ae.user_id = ?
          AND ae.event_name IN ('book_view', 'book_favorite', 'book_purchase')
          AND ae.created_at >= datetime('now', '-30 days')
        GROUP BY b.category
        ORDER BY (interaction_count * weight) DESC
        LIMIT 5
      `).all(userId) as any[];

      return categoryData.map(item => ({
        category: item.category,
        score: Math.min(100, (item.interaction_count * item.weight) / 10)
      }));

    } catch (error) {
      logger.error('Failed to analyze category interests', { userId, error });
      return [];
    }
  }

  /**
   * Calculate price sensitivity
   */
  private async calculatePriceSensitivity(userId: string): Promise<'low' | 'medium' | 'high'> {
    try {
      const priceData = await db.prepare(`
        SELECT
          AVG(b.price) as avg_viewed_price,
          AVG(CASE WHEN t.id IS NOT NULL THEN b.price END) as avg_purchased_price
        FROM analytics_events ae
        LEFT JOIN books b ON json_extract(ae.properties_json, '$.book_id') = b.id
        LEFT JOIN transactions t ON t.book_id = b.id AND t.buyer_id = ae.user_id
        WHERE ae.user_id = ?
          AND ae.event_name IN ('book_view', 'book_purchase')
          AND ae.created_at >= datetime('now', '-90 days')
      `).get(userId) as any;

      if (!priceData?.avg_viewed_price) return 'medium';

      const ratio = priceData.avg_purchased_price / priceData.avg_viewed_price;

      if (ratio < 0.7) return 'high'; // Buys cheaper books than viewed
      if (ratio > 1.3) return 'low';  // Buys more expensive books than viewed
      return 'medium';

    } catch (error) {
      logger.error('Failed to calculate price sensitivity', { userId, error });
      return 'medium';
    }
  }

  /**
   * Calculate purchase frequency
   */
  private async calculatePurchaseFrequency(userId: string): Promise<number> {
    try {
      const [purchaseData] = await db.prepare(`
        SELECT COUNT(*) as purchase_count
        FROM transactions
        WHERE buyer_id = ?
          AND created_at >= datetime('now', '-90 days')
      `).all(userId) as any[];

      return purchaseData?.purchase_count || 0;

    } catch (error) {
      logger.error('Failed to calculate purchase frequency', { userId, error });
      return 0;
    }
  }

  /**
   * Calculate session analytics
   */
  private async calculateSessionAnalytics(userId: string): Promise<{ average_duration: number; bounce_rate: number }> {
    try {
      // This is a simplified calculation - in a real system you'd track sessions properly
      const [sessionData] = await db.prepare(`
        SELECT
          AVG(CASE WHEN duration > 0 THEN duration ELSE 30 END) as avg_duration,
          COUNT(CASE WHEN event_count = 1 THEN 1 END) * 1.0 / COUNT(*) as bounce_rate
        FROM (
          SELECT
            session_id,
            COUNT(*) as event_count,
            MAX(strftime('%s', created_at)) - MIN(strftime('%s', created_at)) as duration
          FROM analytics_events
          WHERE user_id = ?
            AND created_at >= datetime('now', '-30 days')
          GROUP BY session_id
        )
      `).all(userId) as any[];

      return {
        average_duration: sessionData?.avg_duration || 0,
        bounce_rate: sessionData?.bounce_rate || 0
      };

    } catch (error) {
      logger.error('Failed to calculate session analytics', { userId, error });
      return { average_duration: 0, bounce_rate: 0 };
    }
  }

  /**
   * Calculate conversion funnel
   */
  private async calculateConversionFunnel(userId: string): Promise<{ awareness: number; interest: number; consideration: number; purchase: number }> {
    try {
      const [funnelData] = await db.prepare(`
        SELECT
          COUNT(DISTINCT CASE WHEN event_name = 'book_view' THEN session_id END) as awareness,
          COUNT(DISTINCT CASE WHEN event_name = 'book_favorite' THEN session_id END) as interest,
          COUNT(DISTINCT CASE WHEN event_name IN ('chat_message', 'book_offer') THEN session_id END) as consideration,
          COUNT(DISTINCT CASE WHEN event_name = 'book_purchase' THEN session_id END) as purchase
        FROM analytics_events
        WHERE user_id = ?
          AND created_at >= datetime('now', '-30 days')
      `).all(userId) as any[];

      const awareness = funnelData?.awareness || 0;
      const interest = funnelData?.interest || 0;
      const consideration = funnelData?.consideration || 0;
      const purchase = funnelData?.purchase || 0;

      return {
        awareness: awareness,
        interest: interest,
        consideration: consideration,
        purchase: purchase
      };

    } catch (error) {
      logger.error('Failed to calculate conversion funnel', { userId, error });
      return { awareness: 0, interest: 0, consideration: 0, purchase: 0 };
    }
  }

  /**
   * Calculate retention metrics
   */
  private async calculateRetentionMetrics(userId: string): Promise<{ day_1: number; day_7: number; day_30: number }> {
    try {
      const [userData] = await db.prepare(`
        SELECT created_at
        FROM users
        WHERE id = ?
      `).all(userId) as any[];

      if (!userData?.created_at) {
        return { day_1: 0, day_7: 0, day_30: 0 };
      }

      const registrationDate = new Date(userData.created_at);
      const now = new Date();

      // Check if user was active on specific days after registration
      const checkRetention = async (days: number): Promise<number> => {
        const targetDate = new Date(registrationDate);
        targetDate.setDate(targetDate.getDate() + days);

        if (targetDate > now) return 0; // Future date

        const [activity] = await db.prepare(`
          SELECT COUNT(*) as activity_count
          FROM analytics_events
          WHERE user_id = ?
            AND DATE(created_at) = DATE(?)
        `).all(userId, targetDate.toISOString().split('T')[0]) as any[];

        return (activity?.activity_count || 0) > 0 ? 1 : 0;
      };

      const [day1, day7, day30] = await Promise.all([
        checkRetention(1),
        checkRetention(7),
        checkRetention(30)
      ]);

      return {
        day_1: day1,
        day_7: day7,
        day_30: day30
      };

    } catch (error) {
      logger.error('Failed to calculate retention metrics', { userId, error });
      return { day_1: 0, day_7: 0, day_30: 0 };
    }
  }

  /**
   * Calculate system engagement metrics
   */
  private async calculateEngagementMetrics(): Promise<{ average_session_duration: number; pages_per_session: number; bounce_rate: number }> {
    try {
      const [metrics] = await db.prepare(`
        SELECT
          AVG(session_duration) as avg_session_duration,
          AVG(page_views) as avg_pages_per_session,
          AVG(CASE WHEN page_views = 1 THEN 1 ELSE 0 END) as bounce_rate
        FROM (
          SELECT
            session_id,
            COUNT(*) as page_views,
            MAX(strftime('%s', created_at)) - MIN(strftime('%s', created_at)) as session_duration
          FROM analytics_events
          WHERE created_at >= datetime('now', '-7 days')
          GROUP BY session_id
        )
      `).all() as any[];

      return {
        average_session_duration: metrics?.avg_session_duration || 0,
        pages_per_session: metrics?.avg_pages_per_session || 0,
        bounce_rate: metrics?.bounce_rate || 0
      };

    } catch (error) {
      logger.error('Failed to calculate engagement metrics', { error });
      return { average_session_duration: 0, pages_per_session: 0, bounce_rate: 0 };
    }
  }

  /**
   * Calculate system performance metrics
   */
  private async calculatePerformanceMetrics(): Promise<{ api_response_time: number; error_rate: number; uptime_percentage: number }> {
    try {
      // Get performance metrics from analytics
      const [performanceData] = await db.prepare(`
        SELECT
          AVG(CASE WHEN event_name = 'api_call' THEN
            json_extract(properties_json, '$.duration_ms') END) as avg_response_time,
          COUNT(CASE WHEN event_name = 'error' THEN 1 END) * 1.0 / COUNT(*) as error_rate
        FROM analytics_events
        WHERE created_at >= datetime('now', '-24 hours')
      `).all() as any[];

      // Calculate uptime (simplified - in real system you'd track actual uptime)
      const uptimePercentage = 99.9; // Placeholder

      return {
        api_response_time: performanceData?.avg_response_time || 0,
        error_rate: performanceData?.error_rate || 0,
        uptime_percentage: uptimePercentage
      };

    } catch (error) {
      logger.error('Failed to calculate performance metrics', { error });
      return { api_response_time: 0, error_rate: 0, uptime_percentage: 0 };
    }
  }

  private getDefaultUserAnalytics(userId: string): UserBehaviorAnalytics {
    return {
      user_id: userId,
      engagement_score: 0,
      activity_level: 'low',
      preferred_times: [],
      device_preference: 'unknown',
      category_interests: [],
      price_sensitivity: 'medium',
      purchase_frequency: 0,
      average_session_duration: 0,
      bounce_rate: 0,
      conversion_funnel: { awareness: 0, interest: 0, consideration: 0, purchase: 0 },
      retention_metrics: { day_1: 0, day_7: 0, day_30: 0 }
    };
  }

  private getDefaultSystemAnalytics(): SystemAnalytics {
    return {
      total_users: 0,
      active_users_today: 0,
      active_users_week: 0,
      active_users_month: 0,
      total_books: 0,
      total_transactions: 0,
      average_order_value: 0,
      top_categories: [],
      revenue_trends: [],
      user_acquisition: [],
      engagement_metrics: { average_session_duration: 0, pages_per_session: 0, bounce_rate: 0 },
      performance_metrics: { api_response_time: 0, error_rate: 0, uptime_percentage: 0 }
    };
  }
}

export function registerAdvancedAnalyticsRoutes(app: Express) {
  const analyticsEngine = AdvancedAnalyticsEngine.getInstance();

  // Get user behavior analytics (user's own data)
  app.get("/api/analytics/behavior", authMiddleware, async (req, res) => {
    try {
      const userId = req.userId!;
      const analytics = await analyticsEngine.calculateUserBehaviorAnalytics(userId);

      res.json({
        success: true,
        data: analytics
      });
    } catch (error) {
      logger.error("Failed to get user behavior analytics", { error });
      res.status(500).json({ error: "Failed to get analytics" });
    }
  });

  // Get system analytics (admin only)
  app.get("/api/analytics/system", adminMiddleware, async (req, res) => {
    try {
      const analytics = await analyticsEngine.calculateSystemAnalytics();

      res.json({
        success: true,
        data: analytics
      });
    } catch (error) {
      logger.error("Failed to get system analytics", { error });
      res.status(500).json({ error: "Failed to get analytics" });
    }
  });

  // Get user behavior metrics for recommendations
  app.get("/api/analytics/user/:userId/behavior", adminMiddleware, async (req, res) => {
    try {
      const userId = String(req.params.userId);
      const analytics = await analyticsEngine.calculateUserBehaviorAnalytics(userId);

      res.json({
        success: true,
        data: analytics
      });
    } catch (error) {
      logger.error("Failed to get user behavior analytics", { userId: req.params.userId, error });
      res.status(500).json({ error: "Failed to get analytics" });
    }
  });

  // Track recommendation interaction
  app.post("/api/analytics/recommendation/interaction", authMiddleware, async (req, res) => {
    try {
      const userId = req.userId!;
      const { book_id, recommendation_type, interaction_type, similarity_score, position } = req.body;

      await db.prepare(`
        INSERT INTO recommendation_interactions (
          id, user_id, book_id, recommendation_type, interaction_type,
          similarity_score, position
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(
        `rec_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
        userId,
        book_id,
        recommendation_type,
        interaction_type,
        similarity_score || 0,
        position || 0
      );

      res.json({ success: true });
    } catch (error) {
      logger.error("Failed to track recommendation interaction", { error });
      res.status(500).json({ error: "Failed to track interaction" });
    }
  });

  // Get recommendation performance metrics
  app.get("/api/analytics/recommendations/performance", adminMiddleware, async (req, res) => {
    try {
      const performance = await db.prepare(`
        SELECT
          recommendation_type,
          interaction_type,
          COUNT(*) as count,
          AVG(similarity_score) as avg_similarity,
          AVG(position) as avg_position
        FROM recommendation_interactions
        WHERE created_at >= datetime('now', '-30 days')
        GROUP BY recommendation_type, interaction_type
        ORDER BY recommendation_type, interaction_type
      `).all() as any[];

      res.json({
        success: true,
        data: performance
      });
    } catch (error) {
      logger.error("Failed to get recommendation performance", { error });
      res.status(500).json({ error: "Failed to get performance metrics" });
    }
  });
}
