import express from "express";
import type { Express } from "express";
import type { Server } from "node:http";
import { db, initDatabase, createDatabaseBackup, pruneOldBackups } from "../database";
import {
  markOrderPaymentFailed,
  reconcileOrderPayment,
} from "../services/payments";
import { withDistributedJobLock, UPLOAD_DIR, setPaymentStatusEventDispatcher, queuePaymentStatusEvent } from "./helpers";
import logger from "../utils/logger";

const IS_PRODUCTION = process.env.NODE_ENV === "production";

// ─── Import route modules ───────────────────────────────────────────────────
import { registerAuthRoutes } from "./auth";
import { registerBookRoutes } from "./books";
import { registerAdminRoutes } from "./admin";
import { registerOrderRoutes } from "./orders";
import { registerPaymentRoutes } from "./payments";
import { registerChatRoutes } from "./chats";
import { registerReviewRoutes } from "./reviews";
import { registerNotificationRoutes } from "./notifications";
import { registerWalletRoutes } from "./wallet";
import { registerSellerRoutes } from "./sellers";
import { registerMiscRoutes } from "./misc";
import { registerAnalyticsRoutes } from "./analytics";
import { registerRecommendationRoutes } from "./recommendations";
import { registerAdvancedAnalyticsRoutes } from "./advanced-analytics";
import { setupWebSocket } from "./websocket";

// ─── Shared real-time broadcaster (set after WebSocket init) ────────────────
let sendRealtimeToUser: (userId: string, payload: any) => void = () => {};

/**
 * Emit a payment status event to buyer (and seller if different).
 * Uses the WebSocket `broadcastToUser` set up during `setupWebSocket()`.
 */
async function emitPaymentStatusEvent(orderId: string, source: string) {
  const order = await db.prepare(`
    SELECT id, order_number, buyer_id, seller_id, payment_method, payment_status,
           payment_reference, payment_failed_reason, payment_verified_at, total_amount, updated_at
    FROM orders WHERE id = ?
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
      updated_at: order.updated_at,
    },
    timestamp: new Date().toISOString(),
  };
  sendRealtimeToUser(order.buyer_id, payload);
  if (order.seller_id !== order.buyer_id) {
    sendRealtimeToUser(order.seller_id, payload);
  }
}

/**
 * Main entry point called by `server/index.ts`.
 * Initializes the database, registers all route modules, sets up WebSocket,
 * and starts background jobs. Returns the HTTP server for `.listen()`.
 */
export async function registerRoutes(app: Express): Promise<Server> {
  // ─── Database init ──────────────────────────────────────────────────
  await initDatabase();

  // Legacy migration (idempotent — these are already in ensureLegacyColumns but ensure them here too)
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
    logger.warn("Chat enhancement migration warning", { error: error instanceof Error ? error.message : error });
  }

  // Fix books with empty status
  await db.prepare(
    "UPDATE books SET status = 'active', created_at = COALESCE(created_at, NOW()), updated_at = COALESCE(updated_at, NOW()) WHERE status IS NULL OR TRIM(status) = ''",
  ).run();

  // ─── Static uploads ─────────────────────────────────────────────────
  app.use("/uploads", (_req, res, next) => {
    res.setHeader("Cache-Control", "public, max-age=86400");
    next();
  }, express.static(UPLOAD_DIR));

  // ─── WebSocket setup (must happen before route registration) ────────
  const { httpServer, broadcastToUser, broadcastToAll, isUserOnline } = setupWebSocket(app);

  // Wire the real-time broadcaster for payment events
  sendRealtimeToUser = broadcastToUser;

  // Connect the configurable payment status event dispatcher in helpers.ts
  setPaymentStatusEventDispatcher((orderId, source) => {
    void emitPaymentStatusEvent(orderId, source).catch((error) => {
      logger.error("Payment status event dispatch failed", { error: error instanceof Error ? error.message : error });
    });
  });

  // ─── Register all route modules ────────────────────────────────────
  registerAuthRoutes(app);
  registerBookRoutes(app, broadcastToAll);
  registerAdminRoutes(app);
  registerOrderRoutes(app);
  registerPaymentRoutes(app);
  registerChatRoutes(app, broadcastToUser, isUserOnline);
  registerReviewRoutes(app);
  registerNotificationRoutes(app);
  registerWalletRoutes(app);
  registerSellerRoutes(app);
  registerMiscRoutes(app);
  registerAnalyticsRoutes(app);
  registerRecommendationRoutes(app);
  registerAdvancedAnalyticsRoutes(app);

  // ─── Background jobs ───────────────────────────────────────────────
  const backupIntervalMs = Number(
    process.env.DB_BACKUP_INTERVAL_MS || (IS_PRODUCTION ? 24 * 60 * 60 * 1e3 : 0),
  );
  if (backupIntervalMs > 0) {
    setInterval(() => {
      void withDistributedJobLock("90031", async () => {
        try {
          await createDatabaseBackup();
          await pruneOldBackups();
        } catch (error) {
          logger.error("Scheduled backup error", { error: error instanceof Error ? error.message : error });
        }
      }).catch((error) => {
        logger.error("Scheduled backup lock error", { error: error instanceof Error ? error.message : error });
      });
    }, backupIntervalMs).unref();
  }

  const reconcileIntervalMs = Number(
    process.env.PAYMENT_RECONCILE_INTERVAL_MS || (IS_PRODUCTION ? 3e5 : 0),
  );
  if (reconcileIntervalMs > 0) {
    const expireMinutes = Math.max(5, Number(process.env.PAYMENT_PENDING_EXPIRE_MINUTES) || 60);
    const reconcileLimit = Math.max(1, Math.min(500, Number(process.env.PAYMENT_RECONCILE_BATCH_SIZE) || 100));
    setInterval(async () => {
      void withDistributedJobLock("90032", async () => {
        try {
          const now = Date.now();
          const orders = await db.prepare(
            "SELECT * FROM orders WHERE payment_status = 'pending' ORDER BY created_at ASC LIMIT ?",
          ).all(reconcileLimit);
          for (const order of orders) {
            const createdAt = Date.parse(order.created_at);
            if (Number.isFinite(createdAt) && now - createdAt > expireMinutes * 60 * 1e3) {
              await markOrderPaymentFailed(db, {
                orderId: order.id,
                provider: order.payment_method,
                reason: `Payment window expired after ${expireMinutes} minutes`,
                payload: { source: "scheduled_reconcile_timeout" },
                eventType: "reconciliation",
              });
              queuePaymentStatusEvent(order.id, "scheduled_reconcile_timeout");
              continue;
            }
            const output = await reconcileOrderPayment(db, order);
            queuePaymentStatusEvent(output.orderId, "scheduled_reconcile");
          }
        } catch (error) {
          logger.error("Scheduled reconciliation error", { error: error instanceof Error ? error.message : error });
        }
      }).catch((error) => {
        logger.error("Scheduled reconciliation lock error", { error: error instanceof Error ? error.message : error });
      });
    }, reconcileIntervalMs).unref();
  }

  return httpServer;
}
