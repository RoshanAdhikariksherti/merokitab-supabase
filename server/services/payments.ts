import crypto from "node:crypto";
import type { DBLike } from "../database";
import { v4 as uuidv4 } from "uuid";

export type PaymentProvider = "esewa" | "khalti";
export type PaymentResultStatus = "completed" | "pending" | "failed";

export interface PaymentVerificationResult {
  provider: PaymentProvider;
  status: PaymentResultStatus;
  reference?: string;
  message?: string;
  payload?: Record<string, unknown>;
}

interface OrderRow {
  id: string;
  order_number: string;
  buyer_id: string;
  seller_id: string;
  total_amount: number;
  commission: number;
  payment_method: PaymentProvider;
  payment_status: string;
  payment_reference: string;
}

interface OrderItemRow {
  order_id: string;
  book_id: string;
  quantity: number;
  price: number;
  title: string;
}

function parseJsonSafe(value: string): Record<string, unknown> {
  try {
    return value ? (JSON.parse(value) as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function getEsewaBaseUrl() {
  return (process.env.ESEWA_BASE_URL || "https://rc-epay.esewa.com.np").replace(/\/+$/, "");
}

function getKhaltiBaseUrl() {
  return (process.env.KHALTI_BASE_URL || "https://dev.khalti.com").replace(/\/+$/, "");
}

export function mapProviderStatus(provider: PaymentProvider, statusValue: unknown): PaymentResultStatus {
  const status = typeof statusValue === "string" ? statusValue.trim().toUpperCase() : "";

  if (provider === "esewa") {
    if (status === "COMPLETE" || status === "SUCCESS") return "completed";
    if (status === "PENDING" || status === "INITIATED" || status === "AMBIGUOUS") return "pending";
    return "failed";
  }

  if (status === "COMPLETED" || status === "SUCCESS") return "completed";
  if (status === "PENDING" || status === "INITIATED") return "pending";
  return "failed";
}

async function getOrderById(database: DBLike, orderId: string): Promise<OrderRow | null> {
  const result = await database.prepare("SELECT * FROM orders WHERE id = ?").get(orderId);
  return result as OrderRow | null;
}

async function getOrderItems(database: DBLike, orderId: string): Promise<OrderItemRow[]> {
  return await database.prepare(`
    SELECT oi.order_id, oi.book_id, oi.quantity, oi.price, b.title
    FROM order_items oi
    JOIN books b ON b.id = oi.book_id
    WHERE oi.order_id = ?
  `).all(orderId) as OrderItemRow[];
}

function getSoldCount(items: OrderItemRow[]) {
  return items.reduce((sum, item) => sum + Math.max(1, Number(item.quantity || 1)), 0);
}

function formatAmount(value: number) {
  return Number(value).toFixed(2);
}

const EXTERNAL_API_TIMEOUT_MS = 15_000;

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    signal: AbortSignal.timeout(EXTERNAL_API_TIMEOUT_MS),
  });
  const text = await response.text();
  const json = text ? (JSON.parse(text) as T) : ({} as T);

  if (!response.ok) {
    throw new Error(`Provider request failed (${response.status})`);
  }

  return json;
}

function getEsewaProductCode() {
  const productCode = process.env.ESEWA_PRODUCT_CODE?.trim();
  if (!productCode) throw new Error("ESEWA_PRODUCT_CODE is not configured");
  return productCode;
}

function getEsewaSecret() {
  const secret = process.env.ESEWA_SECRET_KEY?.trim();
  if (!secret) throw new Error("ESEWA_SECRET_KEY is not configured");
  return secret;
}

function getKhaltiSecret() {
  const secret = process.env.KHALTI_SECRET_KEY?.trim();
  if (!secret) throw new Error("KHALTI_SECRET_KEY is not configured");
  return secret;
}

export function createEsewaSignature(data: {
  totalAmount: string;
  transactionUuid: string;
  productCode: string;
}, secret: string) {
  const message = `total_amount=${data.totalAmount},transaction_uuid=${data.transactionUuid},product_code=${data.productCode}`;
  return crypto.createHmac("sha256", secret).update(message).digest("base64");
}

export function verifyKhaltiWebhookSignature(rawBody: string | Buffer, signatureHeader: string, secret: string) {
  const expected = crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
  const normalized = signatureHeader.replace(/^sha256=/i, "").trim();

  if (!normalized) return false;
  if (normalized.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(normalized), Buffer.from(expected));
}

export function buildEsewaPaymentForm(options: {
  orderId: string;
  totalAmount: number;
  successUrl: string;
  failureUrl: string;
}) {
  const totalAmount = formatAmount(options.totalAmount);
  const productCode = getEsewaProductCode();
  const signature = createEsewaSignature(
    { totalAmount, transactionUuid: options.orderId, productCode },
    getEsewaSecret(),
  );

  return {
    paymentUrl: `${getEsewaBaseUrl()}/api/epay/main/v2/form`,
    fields: {
      amount: totalAmount,
      tax_amount: "0",
      total_amount: totalAmount,
      transaction_uuid: options.orderId,
      product_code: productCode,
      product_service_charge: "0",
      product_delivery_charge: "0",
      success_url: options.successUrl,
      failure_url: options.failureUrl,
      signed_field_names: "total_amount,transaction_uuid,product_code",
      signature,
    },
  };
}

interface EsewaStatusResponse {
  status?: string;
  ref_id?: string;
  transaction_code?: string;
  total_amount?: string | number;
}

export async function verifyEsewaPayment(options: {
  orderId: string;
  totalAmount: number;
}): Promise<PaymentVerificationResult> {
  const productCode = getEsewaProductCode();
  const query = new URLSearchParams({
    product_code: productCode,
    total_amount: formatAmount(options.totalAmount),
    transaction_uuid: options.orderId,
  });

  const url = `${getEsewaBaseUrl()}/api/epay/transaction/status/?${query.toString()}`;
  const payload = await fetchJson<EsewaStatusResponse>(url);
  const status = mapProviderStatus("esewa", payload.status);

  return {
    provider: "esewa",
    status,
    reference: payload.transaction_code || payload.ref_id || options.orderId,
    payload: payload as unknown as Record<string, unknown>,
    message: typeof payload.status === "string" ? payload.status : undefined,
  };
}

interface KhaltiInitiateResponse {
  pidx?: string;
  payment_url?: string;
  expires_at?: string;
  expires_in?: number;
}

export async function initiateKhaltiPayment(options: {
  order: OrderRow;
  returnUrl: string;
  websiteUrl: string;
}): Promise<{ pidx: string; paymentUrl: string; expiresAt?: string; expiresIn?: number; raw: Record<string, unknown> }> {
  const url = `${getKhaltiBaseUrl()}/api/v2/epayment/initiate/`;
  const amountInPaisa = Math.round(Number(options.order.total_amount) * 100);

  const payload = await fetchJson<KhaltiInitiateResponse>(url, {
    method: "POST",
    headers: {
      Authorization: `Key ${getKhaltiSecret()}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      return_url: options.returnUrl,
      website_url: options.websiteUrl,
      amount: amountInPaisa,
      purchase_order_id: options.order.id,
      purchase_order_name: options.order.order_number,
    }),
  });

  if (!payload.pidx || !payload.payment_url) {
    throw new Error("Khalti initiation response is missing required fields");
  }

  return {
    pidx: payload.pidx,
    paymentUrl: payload.payment_url,
    expiresAt: payload.expires_at,
    expiresIn: payload.expires_in,
    raw: payload as unknown as Record<string, unknown>,
  };
}

interface KhaltiLookupResponse {
  status?: string;
  pidx?: string;
  transaction_id?: string;
  total_amount?: number;
  purchase_order_id?: string;
}

export async function verifyKhaltiPayment(pidx: string): Promise<PaymentVerificationResult> {
  const payload = await fetchJson<KhaltiLookupResponse>(`${getKhaltiBaseUrl()}/api/v2/epayment/lookup/`, {
    method: "POST",
    headers: {
      Authorization: `Key ${getKhaltiSecret()}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ pidx }),
  });

  const status = mapProviderStatus("khalti", payload.status);

  return {
    provider: "khalti",
    status,
    reference: payload.transaction_id || payload.pidx || pidx,
    payload: payload as unknown as Record<string, unknown>,
    message: typeof payload.status === "string" ? payload.status : undefined,
  };
}

async function upsertPaymentEvent(database: DBLike, options: {
  orderId: string;
  provider: PaymentProvider;
  eventType: string;
  status: string;
  payload: Record<string, unknown>;
}): Promise<void> {
  await database.prepare(`
    INSERT INTO payment_events (id, order_id, provider, event_type, status, payload, created_at, processed_at)
    VALUES (?, ?, ?, ?, ?, ?, NOW(), NOW())
  `).run(
    uuidv4(),
    options.orderId,
    options.provider,
    options.eventType,
    options.status,
    JSON.stringify(options.payload),
  );
}

export function markOrderPaymentFailed(database: DBLike, options: {
  orderId: string;
  provider: PaymentProvider;
  reason: string;
  payload?: Record<string, unknown>;
  eventType?: string;
}): Promise<{ order: OrderRow; alreadyProcessed: boolean }> {
  const result = database.transaction(async () => {
    const order = await getOrderById(database, options.orderId);
    if (!order) throw new Error("Order not found");

    if (order.payment_status === "completed") {
      return { order, alreadyProcessed: true };
    }

    const payload = options.payload || {};
    const currentProviderData = parseJsonSafe(
      (await database.prepare("SELECT payment_provider_data FROM orders WHERE id = ?").get(order.id) as { payment_provider_data?: string } | undefined)?.payment_provider_data || "",
    );

    await database.prepare(`
      UPDATE orders
      SET payment_status = 'failed',
          payment_failed_reason = ?,
          payment_provider_data = ?,
          updated_at = NOW()
      WHERE id = ?
    `).run(
      options.reason,
      JSON.stringify({ ...currentProviderData, lastFailure: payload }),
      order.id,
    );

    const itemIds = await database.prepare("SELECT book_id FROM order_items WHERE order_id = ?").all(order.id) as Array<{ book_id: string }>;
    for (const item of itemIds) {
      await database.prepare("UPDATE books SET status = 'active', updated_at = NOW() WHERE id = ? AND status = 'reserved'")
        .run(item.book_id);
    }

    const buyerFailureNotice = await database.prepare(
      "SELECT id FROM notifications WHERE user_id = ? AND type = 'payment' AND reference_id = ?",
    ).get(order.buyer_id, order.id);
    if (!buyerFailureNotice) {
      await database.prepare(`
        INSERT INTO notifications (id, user_id, icon, title, message, type, reference_id)
        VALUES (?, ?, '❌', 'Payment Failed', ?, 'payment', ?)
      `).run(uuidv4(), order.buyer_id, `Payment failed for order #${order.order_number}.`, order.id);
    }

    await upsertPaymentEvent(database, {
      orderId: order.id,
      provider: options.provider,
      eventType: options.eventType || "verification",
      status: "failed",
      payload,
    });

    return { order: (await getOrderById(database, order.id))!, alreadyProcessed: false };
  })();

  return result;
}

export function markOrderPaymentCompleted(database: DBLike, options: {
  orderId: string;
  provider: PaymentProvider;
  reference?: string;
  payload?: Record<string, unknown>;
  eventType?: string;
}): Promise<{ order: OrderRow; alreadyProcessed: boolean }> {
  const result = database.transaction(async () => {
    const order = await getOrderById(database, options.orderId);
    if (!order) throw new Error("Order not found");

    if (order.payment_status === "completed") {
      return { order, alreadyProcessed: true };
    }

    const items = await getOrderItems(database, order.id);
    const soldCount = getSoldCount(items);
    const sellerEarnings = Number(order.total_amount) - Number(order.commission);
    const payload = options.payload || {};
    const currentProviderData = parseJsonSafe(
      (await database.prepare("SELECT payment_provider_data FROM orders WHERE id = ?").get(order.id) as { payment_provider_data?: string } | undefined)?.payment_provider_data || "",
    );

    await database.prepare(`
      UPDATE orders
      SET payment_status = 'completed',
          delivery_status = CASE WHEN delivery_status = 'pending' THEN 'confirmed' ELSE delivery_status END,
          payment_verified_at = NOW(),
          payment_failed_reason = '',
          payment_reference = COALESCE(NULLIF(?, ''), payment_reference),
          payment_provider_data = ?,
          updated_at = NOW()
      WHERE id = ?
    `).run(
      options.reference || "",
      JSON.stringify({ ...currentProviderData, lastSuccess: payload }),
      order.id,
    );

    for (const item of items) {
      await database.prepare("UPDATE books SET status = 'sold', updated_at = NOW() WHERE id = ?").run(item.book_id);
    }

    await database.prepare(`
      UPDATE users
      SET wallet_pending = wallet_pending + ?,
          total_earned = total_earned + ?,
          total_sold = total_sold + ?
      WHERE id = ?
    `).run(sellerEarnings, sellerEarnings, soldCount, order.seller_id);

    await database.prepare(`
      UPDATE users
      SET total_spent = total_spent + ?,
          total_bought = total_bought + ?
      WHERE id = ?
    `).run(order.total_amount, soldCount, order.buyer_id);

    const itemTitles = items.map((item) => item.title).join(", ");

    const buyerTxn = await database.prepare(
      "SELECT id FROM transactions WHERE user_id = ? AND type = 'debit' AND reference_id = ?",
    ).get(order.buyer_id, order.id);
    if (!buyerTxn) {
      await database.prepare(`
        INSERT INTO transactions (id, user_id, type, amount, description, reference_id, status)
        VALUES (?, ?, 'debit', ?, ?, ?, 'completed')
      `).run(uuidv4(), order.buyer_id, order.total_amount, `Bought: ${itemTitles}`, order.id);
    }

    const sellerTxn = await database.prepare(
      "SELECT id FROM transactions WHERE user_id = ? AND type = 'credit' AND reference_id = ?",
    ).get(order.seller_id, order.id);
    if (!sellerTxn) {
      await database.prepare(`
        INSERT INTO transactions (id, user_id, type, amount, description, reference_id, status)
        VALUES (?, ?, 'credit', ?, ?, ?, 'completed')
      `).run(uuidv4(), order.seller_id, sellerEarnings, `Sold: ${itemTitles}`, order.id);
    }

    const sellerPaymentNotice = await database.prepare(
      "SELECT id FROM notifications WHERE user_id = ? AND type = 'payment' AND reference_id = ?",
    ).get(order.seller_id, order.id);
    if (!sellerPaymentNotice) {
      await database.prepare(`
        INSERT INTO notifications (id, user_id, icon, title, message, type, reference_id)
        VALUES (?, ?, '💰', 'Payment Received', ?, 'payment', ?)
      `).run(uuidv4(), order.seller_id, `Payment completed for order #${order.order_number}.`, order.id);
    }

    const buyerOrderNotice = await database.prepare(
      "SELECT id FROM notifications WHERE user_id = ? AND type = 'order' AND reference_id = ?",
    ).get(order.buyer_id, order.id);
    if (!buyerOrderNotice) {
      await database.prepare(`
        INSERT INTO notifications (id, user_id, icon, title, message, type, reference_id)
        VALUES (?, ?, '✅', 'Order Confirmed', ?, 'order', ?)
      `).run(uuidv4(), order.buyer_id, `Your order #${order.order_number} is confirmed.`, order.id);
    }

    const updatedBuyer = await database.prepare("SELECT total_bought FROM users WHERE id = ?").get(order.buyer_id) as { total_bought: number };
    if (updatedBuyer.total_bought === 1) {
      await database.prepare(`
        INSERT INTO badges (id, user_id, badge_name, badge_icon)
        VALUES (?, ?, 'First Purchase', '🛍️')
        ON CONFLICT DO NOTHING
      `).run(uuidv4(), order.buyer_id);
    }

    await upsertPaymentEvent(database, {
      orderId: order.id,
      provider: options.provider,
      eventType: options.eventType || "verification",
      status: "completed",
      payload,
    });

    return { order: (await getOrderById(database, order.id))!, alreadyProcessed: false };
  })();

  return result;
}

export async function reconcileOrderPayment(database: DBLike, order: OrderRow): Promise<{ orderId: string; result: "already_completed" | "completed" | "failed" | "pending" | "pending_reference" }> {
  if (order.payment_status === "completed") {
    return { orderId: order.id, result: "already_completed" as const };
  }

  if (order.payment_method === "esewa") {
    const verification = await verifyEsewaPayment({
      orderId: order.payment_reference || order.id,
      totalAmount: Number(order.total_amount),
    });

    if (verification.status === "completed") {
      await markOrderPaymentCompleted(database, {
        orderId: order.id,
        provider: "esewa",
        reference: verification.reference,
        payload: verification.payload,
        eventType: "reconciliation",
      });
      return { orderId: order.id, result: "completed" as const };
    }

    if (verification.status === "failed") {
      await markOrderPaymentFailed(database, {
        orderId: order.id,
        provider: "esewa",
        reason: verification.message || "eSewa verification failed",
        payload: verification.payload,
        eventType: "reconciliation",
      });
      return { orderId: order.id, result: "failed" as const };
    }

    return { orderId: order.id, result: "pending" as const };
  }

  if (!order.payment_reference) {
    return { orderId: order.id, result: "pending_reference" as const };
  }

  const verification = await verifyKhaltiPayment(order.payment_reference);
  if (verification.status === "completed") {
    await markOrderPaymentCompleted(database, {
      orderId: order.id,
      provider: "khalti",
      reference: verification.reference,
      payload: verification.payload,
      eventType: "reconciliation",
    });
    return { orderId: order.id, result: "completed" as const };
  }

  if (verification.status === "failed") {
    await markOrderPaymentFailed(database, {
      orderId: order.id,
      provider: "khalti",
      reason: verification.message || "Khalti verification failed",
      payload: verification.payload,
      eventType: "reconciliation",
    });
    return { orderId: order.id, result: "failed" as const };
  }

  return { orderId: order.id, result: "pending" as const };
}
