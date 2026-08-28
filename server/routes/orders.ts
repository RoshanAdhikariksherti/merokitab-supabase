/**
 * @module routes/orders
 * Order management routes: create, list, detail, payment status.
 *
 * @route POST /api/orders
 * @route GET  /api/orders
 * @route GET  /api/orders/:id
 * @route GET  /api/orders/:id/payment-status
 * @route GET  /api/orders/:id/payment-events
 */
import type { Express } from "express";
import { v4 as uuidv4 } from "uuid";
import { db } from "../database";
import { authMiddleware, IS_PRODUCTION } from "./middleware";
import logger from "../utils/logger";
import { parseBody, toNumber, markOrderPaymentCompleted, queuePaymentStatusEvent, sendFirebasePush, getCommissionRate } from "./helpers";
import { createOrderSchema } from "./schemas";
import t from "../i18n";

export function registerOrderRoutes(app: Express) {
  /** @route POST /api/orders — Create an order from the cart */
  app.post("/api/orders", authMiddleware, async (req, res) => {
    const input = parseBody(createOrderSchema, req.body, res);
    if (!input) return;
    const paymentMethod = input.paymentMethod;
    const deliveryAddress = input.deliveryAddress?.trim() || "";
    const user = (await db.prepare("SELECT * FROM users WHERE id = ?").get(req.userId)) as any;
    if (!user) return res.status(404).json({ error: t("auth.user_not_found") });
    try {
      const resultPromise = db.transaction(async () => {
        const cartItems = (await db.prepare(`
          SELECT c.*, b.price, b.seller_id, b.title, b.status
          FROM cart c JOIN books b ON c.book_id = b.id WHERE c.user_id = ?
        `).all(req.userId)) as any[];
        if (!cartItems.length) throw new Error(t("orders.cart_empty"));
        const unavailable = cartItems.filter((item) => item.status !== "active");
        if (unavailable.length > 0) throw new Error(t("orders.unavailable"));
        const sellerGroups = new Map<string, any[]>();
        for (const item of cartItems) {
          if (!sellerGroups.has(item.seller_id)) sellerGroups.set(item.seller_id, []);
          sellerGroups.get(item.seller_id)!.push(item);
        }
        if (sellerGroups.size > 1) throw new Error(t("orders.multi_seller"));
        const orders: { id: string; orderNumber: string; paymentReference: string }[] = [];
        let total = 0;
        for (const [sellerId, items] of sellerGroups) {
          const orderId = uuidv4();
          const orderNumber = `${Date.now()}-${Math.floor(Math.random() * 1e4)}-${orders.length + 1}`;
          const orderTotal = items.reduce((sum, item) => sum + item.price * item.quantity, 0);
          const orderComm = Math.round(orderTotal * getCommissionRate());
          const orderGrandTotal = orderTotal + orderComm;
          const paymentReference = paymentMethod === "esewa" ? orderId : "";
          await db.prepare(`
            INSERT INTO orders (
              id, order_number, buyer_id, seller_id, total_amount, commission, payment_method, payment_status,
              payment_reference, payment_provider_data, delivery_address, buyer_latitude, buyer_longitude
            ) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?)
          `).run(orderId, orderNumber, req.userId, sellerId, orderGrandTotal, orderComm, paymentMethod, paymentReference, JSON.stringify({ initiatedAt: new Date().toISOString() }), deliveryAddress || user.address, user.latitude, user.longitude);
          for (const item of items) {
            await db.prepare("INSERT INTO order_items (id, order_id, book_id, price, quantity) VALUES (?, ?, ?, ?, ?)").run(uuidv4(), orderId, item.book_id, item.price, item.quantity);
            const reserveResult = await db.prepare("UPDATE books SET status = 'reserved', updated_at = NOW() WHERE id = ? AND status = 'active'").run(item.book_id);
            if (reserveResult.changes === 0) throw new Error(`Book "${item.title}" is no longer available`);
          }
          await db.prepare(`
            INSERT INTO notifications (id, user_id, icon, title, message, type, reference_id)
            VALUES (?, ?, '\u{23F3}', 'Payment Pending', ?, 'payment', ?)
          `).run(uuidv4(), req.userId, `Complete payment for order #${orderNumber} to confirm.`, orderId);
          orders.push({ id: orderId, orderNumber, paymentReference });
          total += orderGrandTotal;
        }
        await db.prepare("DELETE FROM cart WHERE user_id = ?").run(req.userId);
        return { orders, total, sellerGroups };
      })();
      const result = (await resultPromise) as any;
      const autoConfirmInDev = !IS_PRODUCTION && process.env.AUTO_CONFIRM_PAYMENTS_IN_DEV === "true";
      if (autoConfirmInDev) {
        for (const order of result.orders) {
          await markOrderPaymentCompleted(db, { orderId: order.id, provider: paymentMethod, reference: order.paymentReference || order.id, payload: { source: "dev_auto_confirm" }, eventType: "auto_confirm" });
          queuePaymentStatusEvent(order.id, "auto_confirm");
        }
      } else {
        for (const order of result.orders) {
          queuePaymentStatusEvent(order.id, "order_created");
        }
      }
      // Send push notification to seller(s) about the new order
      for (const [sellerId] of result.sellerGroups) {
        const sellerData = await db.prepare("SELECT push_token, notifications_enabled FROM users WHERE id = ?").get(sellerId) as any;
        if (sellerData?.notifications_enabled === 1 && sellerData?.push_token) {
          const orderNumbers = result.orders.map((o: any) => o.orderNumber).join(", ");
          await sendFirebasePush({
            tokens: [sellerData.push_token],
            title: "New Order Received! 🎉",
            body: `Order #${orderNumbers} — Rs ${result.total}. Check your seller dashboard.`,
            data: { type: "new_order", orderId: result.orders[0]?.id || "" },
          }).catch(() => {});
        }
      }

      return res.json({
        orders: result.orders,
        total: result.total,
        paymentRequired: !autoConfirmInDev,
        message: autoConfirmInDev ? t("orders.placed_auto") : t("orders.placed"),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to place order";
      const isDomainError = error instanceof Error && (
        message === t("orders.cart_empty") ||
        message === t("orders.unavailable") ||
        message === t("orders.multi_seller") ||
        /no longer available/i.test(message)
      );
      const correlationId = (req as any).correlationId || uuidv4();
      if (!isDomainError) {
        logger.error("Place order failed", { error: message, correlationId, stack: (error as Error).stack });
        return res.status(500).json({ error: "Internal Server Error", correlationId });
      }
      return res.status(400).json({ error: message });
    }
  });

  /** @route POST /api/orders/:id/cancel — Cancel a pending order */
  app.post("/api/orders/:id/cancel", authMiddleware, async (req, res) => {
    try {
      const order = await db.prepare("SELECT * FROM orders WHERE id = ? AND buyer_id = ? AND delivery_status = 'pending'").get(req.params.id, req.userId) as any;
      if (!order) return res.status(404).json({ error: "Order not found or cannot be cancelled" });
      
      await db.prepare("UPDATE orders SET delivery_status = 'cancelled' WHERE id = ?").run(order.id);
      
      const items = await db.prepare("SELECT book_id FROM order_items WHERE order_id = ?").all(order.id) as any[];
      for (const item of items) {
        await db.prepare("UPDATE books SET status = 'active' WHERE id = ?").run(item.book_id);
      }
      
      res.json({ message: "Order cancelled successfully" });
    } catch (e: any) {
      const correlationId = (req as any).correlationId || uuidv4();
      logger.error("Cancel order failed", { error: e.message, correlationId, stack: e.stack });
      res.status(500).json({ error: "Internal Server Error", correlationId });
    }
  });

  /** @route POST /api/coupons/validate — Validate a promo code */
  app.post("/api/coupons/validate", authMiddleware, async (req, res) => {
    try {
      const { code } = req.body;
      if (!code) return res.status(400).json({ error: "Code is required" });
      
      const coupon = await db.prepare("SELECT * FROM coupons WHERE code = ? AND status = 'active'").get(code.toUpperCase()) as any;
      if (!coupon) return res.status(404).json({ error: "Invalid promo code" });
      
      if (coupon.max_uses > 0 && coupon.uses_count >= coupon.max_uses) {
        return res.status(400).json({ error: "Promo code limit reached" });
      }
      if (coupon.expires_at && new Date(coupon.expires_at) < new Date()) {
        return res.status(400).json({ error: "Promo code has expired" });
      }
      
      res.json(coupon);
    } catch (e: any) {
      const correlationId = (req as any).correlationId || uuidv4();
      logger.error("Validate coupon failed", { error: e.message, correlationId, stack: e.stack });
      res.status(500).json({ error: "Internal Server Error", correlationId });
    }
  });

  /** @route GET /api/orders — List current user's orders (bought or sold) */
  app.get("/api/orders", authMiddleware, async (req, res) => {
    const { type = "bought", status } = req.query;
    let query: string;
    let params: any[];
    if (type === "sold") {
      query = "SELECT o.*, u.name as buyer_name FROM orders o JOIN users u ON o.buyer_id = u.id WHERE o.seller_id = ?";
      params = [req.userId];
    } else {
      query = "SELECT o.*, u.name as seller_name FROM orders o JOIN users u ON o.seller_id = u.id WHERE o.buyer_id = ?";
      params = [req.userId];
    }
    if (status && status !== "all") {
      query += " AND o.delivery_status = ?";
      params.push(status);
    }
    query += " ORDER BY o.created_at DESC";
    const orders = await db.prepare(query).all(...params);
    if (orders.length === 0) return res.json({ orders });
    const orderIds = orders.map((order) => String(order.id || "").trim()).filter(Boolean);
    if (orderIds.length === 0) return res.json({ orders });
    const placeholders = orderIds.map(() => "?").join(", ");
    const itemRows = await db.prepare(`
      SELECT oi.*, b.title, b.author, b.image_url, b.condition
      FROM order_items oi JOIN books b ON oi.book_id = b.id WHERE oi.order_id IN (${placeholders})
    `).all(...orderIds);
    const itemsByOrderId = new Map<string, any[]>();
    for (const row of itemRows) {
      const key = String(row.order_id || "");
      if (!itemsByOrderId.has(key)) itemsByOrderId.set(key, []);
      itemsByOrderId.get(key)!.push(row);
    }
    const ordersWithItems = orders.map((order) => ({ ...order, items: itemsByOrderId.get(String(order.id || "")) || [] }));
    res.json({ orders: ordersWithItems });
  });

  /** @route GET /api/orders/:id — Get order detail with items */
  app.get("/api/orders/:id", authMiddleware, async (req, res) => {
    const order = await db.prepare(`
      SELECT o.*, buyer.name as buyer_name, seller.name as seller_name
      FROM orders o JOIN users buyer ON o.buyer_id = buyer.id JOIN users seller ON o.seller_id = seller.id
      WHERE o.id = ? AND (o.buyer_id = ? OR o.seller_id = ?)
    `).get(req.params.id, req.userId, req.userId);
    if (!order) return res.status(404).json({ error: t("orders.not_found") });
    order.items = await db.prepare("SELECT oi.*, b.title, b.author, b.image_url FROM order_items oi JOIN books b ON oi.book_id = b.id WHERE oi.order_id = ?").all(order.id);
    res.json(order);
  });

  /** @route GET /api/orders/:id/payment-status — Get payment status for an order */
  app.get("/api/orders/:id/payment-status", authMiddleware, async (req, res) => {
    const order = await db.prepare(`
      SELECT id, order_number, payment_method, payment_status, payment_reference, payment_verified_at, payment_failed_reason, total_amount
      FROM orders WHERE id = ? AND (buyer_id = ? OR seller_id = ?)
    `).get(req.params.id, req.userId, req.userId);
    if (!order) return res.status(404).json({ error: t("orders.not_found") });
    res.json(order);
  });

  /** @route GET /api/orders/:id/payment-events — Get payment event history for an order */
  app.get("/api/orders/:id/payment-events", authMiddleware, async (req, res) => {
    const order = await db.prepare("SELECT id FROM orders WHERE id = ? AND (buyer_id = ? OR seller_id = ?)").get(req.params.id, req.userId, req.userId);
    if (!order) return res.status(404).json({ error: t("orders.not_found") });
    const events = await db.prepare(`
      SELECT id, provider, event_type, status, payload, created_at, processed_at
      FROM payment_events WHERE order_id = ? ORDER BY created_at DESC LIMIT 100
    `).all(order.id);
    const summary = events.reduce((acc, event) => {
      acc.total += 1;
      if (event.status === "completed") acc.completed += 1;
      if (event.status === "failed") acc.failed += 1;
      if (event.status === "pending") acc.pending += 1;
      return acc;
    }, { total: 0, completed: 0, failed: 0, pending: 0 });
    const normalizedEvents = events.map((event) => {
      let payload = {};
      try { payload = event.payload ? JSON.parse(event.payload) : {}; } catch { payload = {}; }
      return { ...event, payload };
    });
    return res.json({ orderId: order.id, summary, events: normalizedEvents });
  });
}
