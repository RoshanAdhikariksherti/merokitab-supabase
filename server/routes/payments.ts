/**
 * @module routes/payments
 * Payment processing routes: eSewa, Khalti initiation/verification/webhooks, reconciliation.
 *
 * @route GET  /api/payments/audit
 * @route POST /api/payments/esewa/initiate
 * @route GET  /api/payments/esewa/checkout/:orderId
 * @route GET  /api/payments/esewa/callback
 * @route POST /api/payments/esewa/callback
 * @route POST /api/payments/khalti/initiate
 * @route POST /api/payments/khalti/webhook
 * @route POST /api/payments/verify
 * @route POST /api/payments/reconcile
 * @route POST /api/internal/payments/reconcile
 */
import type { Express } from "express";
import { v4 as uuidv4 } from "uuid";
import { db } from "../database";
import { authMiddleware, IS_PRODUCTION } from "./middleware";
import {
  parseBody,
  markOrderPaymentCompleted,
  markOrderPaymentFailed,
  queuePaymentStatusEvent,
  reconcileOrderPayment,
  buildEsewaPaymentForm,
  verifyEsewaPayment,
  initiateKhaltiPayment,
  verifyKhaltiPayment,
  verifyKhaltiWebhookSignature,
} from "./helpers";
import { initiateEsewaSchema, initiateKhaltiSchema, verifyPaymentSchema } from "./schemas";
import t from "../i18n";
import logger from "../utils/logger";

export function registerPaymentRoutes(app: Express) {
  /** @route GET /api/payments/audit — Get payment audit log for current user */
  app.get("/api/payments/audit", authMiddleware, async (req, res) => {
    const limit = Math.max(1, Math.min(500, Number(req.query?.limit) || 100));
    const events = (await db.prepare(`
      SELECT pe.id, pe.order_id, pe.provider, pe.event_type, pe.status, pe.payload, pe.created_at, pe.processed_at,
             o.order_number, o.buyer_id, o.seller_id
      FROM payment_events pe JOIN orders o ON o.id = pe.order_id
      WHERE o.buyer_id = ? OR o.seller_id = ?
      ORDER BY pe.created_at DESC LIMIT ?
    `).all(req.userId, req.userId, limit)) as any[];
    const summary = events.reduce((acc, event) => {
      acc.total += 1;
      if (event.status === "completed") acc.completed += 1;
      if (event.status === "failed") acc.failed += 1;
      if (event.status === "pending") acc.pending += 1;
      return acc;
    }, { total: 0, completed: 0, failed: 0, pending: 0 });
    const normalizedEvents = events.map((event: any) => {
      let payload = {};
      try { payload = event.payload ? JSON.parse(event.payload) : {}; } catch { payload = {}; }
      return { ...event, payload };
    });
    return res.json({ summary, events: normalizedEvents });
  });

  /** @route POST /api/payments/esewa/initiate — Initiate an eSewa payment */
  app.post("/api/payments/esewa/initiate", authMiddleware, async (req, res) => {
    const input = parseBody(initiateEsewaSchema, req.body, res);
    if (!input) return;
    try {
      const order = await db.prepare("SELECT * FROM orders WHERE id = ? AND buyer_id = ? AND payment_method = 'esewa'").get(input.orderId, req.userId);
      if (!order) return res.status(404).json({ error: t("orders.not_found") });
      if (order.payment_status === "completed") return res.status(400).json({ error: t("payments.already_completed") });
      const form = buildEsewaPaymentForm({ orderId: order.id, totalAmount: Number(order.total_amount), successUrl: input.successUrl, failureUrl: input.failureUrl });
      const sessionToken = uuidv4();
      const checkoutUrl = `${req.protocol}://${req.get("host")}/api/payments/esewa/checkout/${order.id}?session=${encodeURIComponent(sessionToken)}`;
      await db.prepare("UPDATE orders SET payment_reference = ?, payment_provider_data = ?, updated_at = NOW() WHERE id = ?").run(order.id, JSON.stringify({ esewaFormCreatedAt: new Date().toISOString(), successUrl: input.successUrl, failureUrl: input.failureUrl, sessionToken, form }), order.id);
      queuePaymentStatusEvent(order.id, "esewa_initiate");
      return res.json({ orderId: order.id, orderNumber: order.order_number, paymentMethod: "esewa", totalAmount: order.total_amount, checkoutUrl, ...form });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to initiate eSewa payment";
      return res.status(400).json({ error: message });
    }
  });

  /** @route GET /api/payments/esewa/checkout/:orderId — Render eSewa checkout redirect page */
  app.get("/api/payments/esewa/checkout/:orderId", async (req: any, res: any) => {
    try {
      const orderId = typeof req.params.orderId === "string" ? req.params.orderId.trim() : "";
      const session = typeof req.query?.session === "string" ? req.query.session.trim() : "";
      if (!orderId || !session) return res.status(400).send("Missing checkout session");
      const order = await db.prepare("SELECT payment_provider_data FROM orders WHERE id = ?").get(orderId);
      if (!order) return res.status(404).send("Order not found");
      const providerData = (order.payment_provider_data ? JSON.parse(order.payment_provider_data) : {}) as any;
      const form = providerData.form || {};
      const savedSession = typeof providerData.sessionToken === "string" ? providerData.sessionToken : "";
      if (!savedSession || savedSession !== session || !form.paymentUrl || !form.fields) {
        return res.status(403).send("Invalid or expired checkout session");
      }
      const hiddenInputs = Object.entries(form.fields).map(([key, value]) => `<input type="hidden" name="${key}" value="${String(value).replace(/"/g, "&quot;")}" />`).join("");
      const html = `<!doctype html><html><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /><title>Redirecting to eSewa</title></head><body style="font-family: Arial, sans-serif; padding: 24px;"><p>Redirecting to eSewa payment...</p><form id="esewaForm" action="${form.paymentUrl}" method="POST">${hiddenInputs}<noscript><button type="submit">Continue</button></noscript></form><script>document.getElementById("esewaForm").submit();</script></body></html>`;
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      return res.send(html);
    } catch {
      return res.status(500).send("Unable to start checkout");
    }
  });

  /** eSewa callback handler (shared between GET and POST) */
  async function handleEsewaCallback(req: any, res: any) {
    try {
      const encodedPayload = typeof req.body?.data === "string" ? req.body.data : typeof req.query?.data === "string" ? req.query.data : "";
      let decodedPayload: any = {};
      if (encodedPayload) {
        try {
          const decodedText = Buffer.from(encodedPayload, "base64").toString("utf8");
          decodedPayload = JSON.parse(decodedText);
        } catch { decodedPayload = {}; }
      }

      // eSewa signature verification — verify the HMAC of the decoded payload fields
      const esewaSecret = process.env.ESEWA_SECRET_KEY?.trim();
      if (esewaSecret && decodedPayload.signed_field_names && decodedPayload.signature) {
        const import_crypto = await import("node:crypto");
        const fields = String(decodedPayload.signed_field_names).split(",");
        const message = fields.map((f: string) => `${f.trim()}=${decodedPayload[f.trim()] ?? ""}`).join(",");
        const expectedSig = import_crypto.createHmac("sha256", esewaSecret).update(message).digest("base64");
        if (expectedSig !== decodedPayload.signature) {
          logger.warn("eSewa callback signature mismatch", { expected: expectedSig, received: decodedPayload.signature });
          return res.status(401).json({ error: "Invalid eSewa signature" });
        }
      } else if (esewaSecret && encodedPayload) {
        // If secret is configured but payload has no signature fields, reject
        logger.warn("eSewa callback missing signature fields");
        return res.status(401).json({ error: "eSewa callback missing signature" });
      }

      const transactionUuid = typeof decodedPayload.transaction_uuid === "string" ? decodedPayload.transaction_uuid : typeof req.body?.transaction_uuid === "string" ? req.body.transaction_uuid : typeof req.query?.transaction_uuid === "string" ? req.query.transaction_uuid : "";
      if (!transactionUuid) return res.status(400).json({ error: "transaction_uuid is required" });
      const order = await db.prepare("SELECT * FROM orders WHERE id = ? OR payment_reference = ?").get(transactionUuid, transactionUuid);
      if (!order) return res.status(404).json({ error: t("orders.not_found") });
      const verification = await verifyEsewaPayment({ orderId: transactionUuid, totalAmount: Number(order.total_amount) });
      if (verification.status === "completed") {
        await markOrderPaymentCompleted(db, { orderId: order.id, provider: "esewa", reference: verification.reference, payload: { callback: decodedPayload, verification: verification.payload }, eventType: "callback" });
      } else if (verification.status === "failed") {
        await markOrderPaymentFailed(db, { orderId: order.id, provider: "esewa", reason: verification.message || "eSewa callback verification failed", payload: { callback: decodedPayload, verification: verification.payload }, eventType: "callback" });
      }
      const latestOrder = await db.prepare("SELECT * FROM orders WHERE id = ?").get(order.id);
      queuePaymentStatusEvent(order.id, "esewa_callback");
      return res.json({ status: latestOrder?.payment_status || "pending", orderId: order.id, orderNumber: order.order_number });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to process eSewa callback";
      return res.status(400).json({ error: message });
    }
  }

  app.get("/api/payments/esewa/callback", handleEsewaCallback);
  app.post("/api/payments/esewa/callback", handleEsewaCallback);

  /** @route POST /api/payments/khalti/initiate — Initiate a Khalti payment */
  app.post("/api/payments/khalti/initiate", authMiddleware, async (req, res) => {
    const input = parseBody(initiateKhaltiSchema, req.body, res);
    if (!input) return;
    try {
      const order = await db.prepare("SELECT * FROM orders WHERE id = ? AND buyer_id = ? AND payment_method = 'khalti'").get(input.orderId, req.userId);
      if (!order) return res.status(404).json({ error: t("orders.not_found") });
      if (order.payment_status === "completed") return res.status(400).json({ error: t("payments.already_completed") });
      const initiated = await initiateKhaltiPayment({ order, returnUrl: input.returnUrl, websiteUrl: input.websiteUrl });
      await db.prepare("UPDATE orders SET payment_reference = ?, payment_provider_data = ?, updated_at = NOW() WHERE id = ?").run(initiated.pidx, JSON.stringify({ khaltiInitiatedAt: new Date().toISOString(), returnUrl: input.returnUrl, websiteUrl: input.websiteUrl, paymentUrl: initiated.paymentUrl, raw: initiated.raw }), order.id);
      queuePaymentStatusEvent(order.id, "khalti_initiate");
      return res.json({ orderId: order.id, orderNumber: order.order_number, paymentMethod: "khalti", pidx: initiated.pidx, paymentUrl: initiated.paymentUrl, expiresAt: initiated.expiresAt });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to initiate Khalti payment";
      return res.status(400).json({ error: message });
    }
  });

  /** @route POST /api/payments/verify — Manually verify a payment (eSewa or Khalti) */
  app.post("/api/payments/verify", authMiddleware, async (req, res) => {
    const input = parseBody(verifyPaymentSchema, req.body, res);
    if (!input) return;
    try {
      const order = await db.prepare("SELECT * FROM orders WHERE id = ? AND buyer_id = ?").get(input.orderId, req.userId);
      if (!order) return res.status(404).json({ error: t("orders.not_found") });
      if (order.payment_method === "esewa") {
        const reference = input.transactionUuid || "";
        if (reference && reference !== order.payment_reference) {
          await db.prepare("UPDATE orders SET payment_reference = ?, updated_at = NOW() WHERE id = ?").run(reference, order.id);
          order.payment_reference = reference;
        }
        const verification = await verifyEsewaPayment({ orderId: order.payment_reference || order.id, totalAmount: Number(order.total_amount) });
        if (verification.status === "completed") {
          await markOrderPaymentCompleted(db, { orderId: order.id, provider: "esewa", reference: verification.reference, payload: verification.payload, eventType: "manual_verify" });
        } else if (verification.status === "failed") {
          await markOrderPaymentFailed(db, { orderId: order.id, provider: "esewa", reason: verification.message || "eSewa verification failed", payload: verification.payload, eventType: "manual_verify" });
        }
      } else {
        const pidx = input.pidx || "";
        const resolvedPidx = pidx || order.payment_reference;
        if (!resolvedPidx) return res.status(400).json({ error: t("payments.khalti_pidx_required") });
        if (resolvedPidx !== order.payment_reference) {
          await db.prepare("UPDATE orders SET payment_reference = ?, updated_at = NOW() WHERE id = ?").run(resolvedPidx, order.id);
          order.payment_reference = resolvedPidx;
        }
        const verification = await verifyKhaltiPayment(resolvedPidx);
        if (verification.status === "completed") {
          await markOrderPaymentCompleted(db, { orderId: order.id, provider: "khalti", reference: verification.reference, payload: verification.payload, eventType: "manual_verify" });
        } else if (verification.status === "failed") {
          await markOrderPaymentFailed(db, { orderId: order.id, provider: "khalti", reason: verification.message || "Khalti verification failed", payload: verification.payload, eventType: "manual_verify" });
        }
      }
      const latestOrder = await db.prepare("SELECT * FROM orders WHERE id = ?").get(order.id);
      queuePaymentStatusEvent(order.id, "manual_verify");
      return res.json({ order: latestOrder });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Payment verification failed";
      return res.status(400).json({ error: message });
    }
  });

  /**
   * @route POST /api/payments/khalti/webhook — Khalti payment webhook
   * Signature validation is MANDATORY — KHALTI_WEBHOOK_SECRET must be configured.
   */
  app.post("/api/payments/khalti/webhook", async (req, res) => {
    try {
      const webhookSecret = process.env.KHALTI_WEBHOOK_SECRET?.trim();
      if (!webhookSecret) {
        logger.error("CRITICAL: KHALTI_WEBHOOK_SECRET not configured");
        return res.status(500).json({ error: t("payments.webhook_secret_required") });
      }
      const signature = req.header("x-khalti-signature") || req.header("x-signature") || "";
      const rawBody = (req as any).rawBody;
      if (!signature || !rawBody || !verifyKhaltiWebhookSignature(rawBody, signature, webhookSecret)) {
        return res.status(401).json({ error: t("payments.webhook_invalid") });
      }
      const pidx = typeof req.body?.pidx === "string" ? req.body.pidx.trim() : "";
      const purchaseOrderId = typeof req.body?.purchase_order_id === "string" ? req.body.purchase_order_id.trim() : "";
      if (!pidx && !purchaseOrderId) return res.status(400).json({ error: "pidx or purchase_order_id is required" });
      let order: any = null;
      if (purchaseOrderId) order = await db.prepare("SELECT * FROM orders WHERE id = ?").get(purchaseOrderId);
      if (!order && pidx) order = await db.prepare("SELECT * FROM orders WHERE payment_reference = ?").get(pidx);
      if (!order) return res.status(404).json({ error: t("orders.not_found") });
      const resolvedPidx = pidx || order.payment_reference;
      if (!resolvedPidx) return res.status(400).json({ error: "Unable to resolve Khalti pidx for order" });
      if (resolvedPidx !== order.payment_reference) {
        await db.prepare("UPDATE orders SET payment_reference = ?, updated_at = NOW() WHERE id = ?").run(resolvedPidx, order.id);
      }
      const verification = await verifyKhaltiPayment(resolvedPidx);
      if (verification.status === "completed") {
        await markOrderPaymentCompleted(db, { orderId: order.id, provider: "khalti", reference: verification.reference, payload: { webhook: req.body, verification: verification.payload }, eventType: "webhook" });
      } else if (verification.status === "failed") {
        await markOrderPaymentFailed(db, { orderId: order.id, provider: "khalti", reason: verification.message || "Khalti webhook verification failed", payload: { webhook: req.body, verification: verification.payload }, eventType: "webhook" });
      } else {
        await db.prepare("INSERT INTO payment_events (id, order_id, provider, event_type, status, payload, created_at, processed_at) VALUES (?, ?, 'khalti', 'webhook', 'pending', ?, NOW(), NOW())").run(uuidv4(), order.id, JSON.stringify({ webhook: req.body, verification: verification.payload || {} }));
      }
      queuePaymentStatusEvent(order.id, "khalti_webhook");
      return res.json({ ok: true });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to process Khalti webhook";
      return res.status(400).json({ error: message });
    }
  });

  /** @route POST /api/payments/reconcile — Reconcile pending payments for current user */
  app.post("/api/payments/reconcile", authMiddleware, async (req, res) => {
    try {
      const expireMinutes = Math.max(5, Number(process.env.PAYMENT_PENDING_EXPIRE_MINUTES) || 60);
      const now = Date.now();
      const orders = await db.prepare("SELECT * FROM orders WHERE buyer_id = ? AND payment_status = 'pending' ORDER BY created_at ASC").all(req.userId);
      const results: { orderId: string; result: string }[] = [];
      for (const order of orders) {
        const createdAt = Date.parse(order.created_at);
        if (Number.isFinite(createdAt) && now - createdAt > expireMinutes * 60 * 1e3) {
          await markOrderPaymentFailed(db, { orderId: order.id, provider: order.payment_method, reason: `Payment window expired after ${expireMinutes} minutes`, payload: { source: "user_reconcile_timeout" }, eventType: "reconciliation" });
          queuePaymentStatusEvent(order.id, "user_reconcile_timeout");
          results.push({ orderId: order.id, result: "expired" });
          continue;
        }
        const output = await reconcileOrderPayment(db, order);
        queuePaymentStatusEvent(output.orderId, "user_reconcile");
        results.push({ orderId: output.orderId, result: output.result });
      }
      return res.json({ reconciled: results.length, results });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Reconciliation failed";
      return res.status(400).json({ error: message });
    }
  });

  /** @route POST /api/internal/payments/reconcile — Internal batch reconciliation (cron/admin) */
  app.post("/api/internal/payments/reconcile", async (req, res) => {
    try {
      const reconcileToken = process.env.PAYMENT_RECONCILE_TOKEN?.trim();
      const providedToken = req.header("x-reconcile-token")?.trim();
      if (!reconcileToken || providedToken !== reconcileToken) {
        return res.status(401).json({ error: "Unauthorized reconcile request" });
      }
      const limit = Math.max(1, Math.min(500, Number(req.body?.limit) || 100));
      const expireMinutes = Math.max(5, Number(process.env.PAYMENT_PENDING_EXPIRE_MINUTES) || 60);
      const now = Date.now();
      const orders = await db.prepare("SELECT * FROM orders WHERE payment_status = 'pending' ORDER BY created_at ASC LIMIT ?").all(limit);
      const results: { orderId: string; result: string }[] = [];
      for (const order of orders) {
        const createdAt = Date.parse(order.created_at);
        if (Number.isFinite(createdAt) && now - createdAt > expireMinutes * 60 * 1e3) {
          await markOrderPaymentFailed(db, { orderId: order.id, provider: order.payment_method, reason: `Payment window expired after ${expireMinutes} minutes`, payload: { source: "internal_reconcile_timeout" }, eventType: "reconciliation" });
          queuePaymentStatusEvent(order.id, "internal_reconcile_timeout");
          results.push({ orderId: order.id, result: "expired" });
          continue;
        }
        const output = await reconcileOrderPayment(db, order);
        queuePaymentStatusEvent(output.orderId, "internal_reconcile");
        results.push({ orderId: output.orderId, result: output.result });
      }
      return res.json({ reconciled: results.length, results });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Internal reconciliation failed";
      return res.status(400).json({ error: message });
    }
  });
}
