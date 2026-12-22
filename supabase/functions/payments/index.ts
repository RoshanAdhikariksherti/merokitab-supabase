// Payments Edge Function — the only place provider credentials and provider HTTP live.
// Every state transition still goes through mk_mark_payment_completed / _failed so the
// money rules (amount + transaction binding, idempotency, ledger rows) stay in one place.
import crypto from "node:crypto";
import {
  authenticateUser,
  callRpc,
  errorResponse,
  fetchJson,
  htmlResponse,
  jsonResponse,
  optionalEnv,
  parseJsonSafe,
  patchRow,
  preflight,
  requiredEnv,
  routePath,
  selectRow,
  selectRows,
} from "../_shared/supabase.ts";

type Provider = "esewa" | "khalti";
type VerifyStatus = "completed" | "pending" | "failed";

interface OrderRow {
  id: string;
  order_number: string;
  buyer_id: string;
  seller_id: string;
  total_amount: number;
  payment_method: Provider;
  payment_status: string;
  payment_reference: string;
  payment_provider_data: string;
}

function esewaBaseUrl() {
  return (optionalEnv("ESEWA_BASE_URL") || "https://rc-epay.esewa.com.np").replace(/\/+$/, "");
}

function khaltiBaseUrl() {
  return (optionalEnv("KHALTI_BASE_URL") || "https://dev.khalti.com").replace(/\/+$/, "");
}

function esewaProductCode() {
  return requiredEnv("ESEWA_PRODUCT_CODE");
}

function esewaSecret() {
  return requiredEnv("ESEWA_SECRET_KEY");
}

function khaltiSecret() {
  return requiredEnv("KHALTI_SECRET_KEY");
}

function formatAmount(value: number) {
  return Number(value).toFixed(2);
}

function mapProviderStatus(provider: Provider, statusValue: unknown): VerifyStatus {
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

function createEsewaSignature(totalAmount: string, transactionUuid: string, productCode: string) {
  const message = `total_amount=${totalAmount},transaction_uuid=${transactionUuid},product_code=${productCode}`;
  return crypto.createHmac("sha256", esewaSecret()).update(message).digest("base64");
}

function buildEsewaForm(order: OrderRow, successUrl: string, failureUrl: string) {
  const totalAmount = formatAmount(Number(order.total_amount));
  const productCode = esewaProductCode();
  return {
    paymentUrl: `${esewaBaseUrl()}/api/epay/main/v2/form`,
    fields: {
      amount: totalAmount,
      tax_amount: "0",
      total_amount: totalAmount,
      transaction_uuid: order.id,
      product_code: productCode,
      product_service_charge: "0",
      product_delivery_charge: "0",
      success_url: successUrl,
      failure_url: failureUrl,
      signed_field_names: "total_amount,transaction_uuid,product_code",
      signature: createEsewaSignature(totalAmount, order.id, productCode),
    },
  };
}

interface EsewaStatus {
  status?: string;
  ref_id?: string;
  transaction_code?: string;
  total_amount?: string | number;
}

async function verifyEsewa(orderId: string, totalAmount: number) {
  const query = new URLSearchParams({
    product_code: esewaProductCode(),
    total_amount: formatAmount(totalAmount),
    transaction_uuid: orderId,
  });
  const payload = await fetchJson<EsewaStatus>(`${esewaBaseUrl()}/api/epay/transaction/status/?${query.toString()}`);
  return {
    status: mapProviderStatus("esewa", payload.status),
    reference: payload.transaction_code || payload.ref_id || orderId,
    payload: payload as Record<string, unknown>,
    message: typeof payload.status === "string" ? payload.status : undefined,
  };
}

interface KhaltiInitiateResponse {
  pidx?: string;
  payment_url?: string;
  expires_at?: string;
  expires_in?: number;
}

async function initiateKhalti(order: OrderRow, returnUrl: string, websiteUrl: string) {
  const payload = await fetchJson<KhaltiInitiateResponse>(`${khaltiBaseUrl()}/api/v2/epayment/initiate/`, {
    method: "POST",
    headers: { Authorization: `Key ${khaltiSecret()}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      return_url: returnUrl,
      website_url: websiteUrl,
      amount: Math.round(Number(order.total_amount) * 100),
      purchase_order_id: order.id,
      purchase_order_name: order.order_number,
    }),
  });
  if (!payload.pidx || !payload.payment_url) {
    throw new Error("Khalti initiation response is missing required fields");
  }
  return payload;
}

interface KhaltiLookup {
  status?: string;
  pidx?: string;
  transaction_id?: string;
  total_amount?: number;
  purchase_order_id?: string;
}

async function verifyKhalti(pidx: string) {
  const payload = await fetchJson<KhaltiLookup>(`${khaltiBaseUrl()}/api/v2/epayment/lookup/`, {
    method: "POST",
    headers: { Authorization: `Key ${khaltiSecret()}`, "Content-Type": "application/json" },
    body: JSON.stringify({ pidx }),
  });
  return {
    status: mapProviderStatus("khalti", payload.status),
    reference: payload.transaction_id || payload.pidx || pidx,
    payload: payload as Record<string, unknown>,
    message: typeof payload.status === "string" ? payload.status : undefined,
  };
}

function verifyKhaltiWebhookSignature(rawBody: string, signatureHeader: string, secret: string) {
  const expected = crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
  const normalized = signatureHeader.replace(/^sha256=/i, "").trim();
  if (!normalized || normalized.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(normalized), Buffer.from(expected));
}

async function loadOrder(orderId: string): Promise<OrderRow | null> {
  return await selectRow<OrderRow>("orders", `id=eq.${encodeURIComponent(orderId)}&select=*`);
}

async function saveProviderData(orderId: string, patch: Record<string, unknown>) {
  return await patchRow<OrderRow>("orders", `id=eq.${encodeURIComponent(orderId)}`, {
    ...patch,
    updated_at: new Date().toISOString(),
  });
}

async function markCompleted(orderId: string, provider: Provider, reference: string, payload: Record<string, unknown>, eventType: string) {
  return await callRpc<{ order: OrderRow; alreadyProcessed: boolean }>("mk_mark_payment_completed", {
    p_order_id: orderId,
    p_provider: provider,
    p_reference: reference,
    p_payload: payload,
    p_event_type: eventType,
  });
}

async function markFailed(orderId: string, provider: Provider, reason: string, payload: Record<string, unknown>, eventType: string) {
  return await callRpc<{ order: OrderRow }>("mk_mark_payment_failed", {
    p_order_id: orderId,
    p_provider: provider,
    p_reason: reason,
    p_payload: payload,
    p_event_type: eventType,
  });
}

function functionBase(req: Request) {
  const url = new URL(req.url);
  // The edge runtime hands the function a URL whose path already lost the "/functions/v1"
  // prefix, so deriving from req.url would build callback URLs against an invalid public
  // path ("requested path is invalid"). The canonical public base is stable:
  return `${url.protocol}//${url.host}/functions/v1/payments`;
}

// ─── handlers ───

async function handleEsewaInitiate(req: Request, url: URL) {
  const auth = await authenticateUser(req);
  if (!auth) return errorResponse("Unauthorized", 401);
  const body = (await req.json().catch(() => ({}))) as { orderId?: string; successUrl?: string; failureUrl?: string };
  const orderId = (body.orderId || "").trim();
  if (!orderId) return errorResponse("orderId is required");

  const order = await loadOrder(orderId);
  if (!order || order.buyer_id !== auth.userId) return errorResponse("Order not found", 404);
  if (order.payment_method !== "esewa") return errorResponse("Order is not an eSewa order");
  if (order.payment_status === "completed") return errorResponse("Payment already completed", 400);

  const callbackBase = url.searchParams.get("callbackBase") || functionBase(req);
  const successUrl = (body.successUrl || `${callbackBase}/esewa-callback`).trim();
  const failureUrl = (body.failureUrl || `${callbackBase}/esewa-callback?status=failed`).trim();
  const sessionToken = crypto.randomUUID();
  const checkoutUrl = `${callbackBase}/esewa-checkout/${encodeURIComponent(order.id)}?session=${encodeURIComponent(sessionToken)}`;
  const form = buildEsewaForm(order, successUrl, failureUrl);

  await saveProviderData(order.id, {
    payment_reference: order.id,
    payment_provider_data: JSON.stringify({
      ...parseJsonSafe(order.payment_provider_data),
      esewaFormCreatedAt: new Date().toISOString(),
      successUrl,
      failureUrl,
      sessionToken,
    }),
  });

  return jsonResponse({
    orderId: order.id,
    orderNumber: order.order_number,
    paymentMethod: "esewa",
    totalAmount: order.total_amount,
    checkoutUrl,
    ...form,
  });
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string));
}

async function handleEsewaCheckout(req: Request, url: URL, orderId: string) {
  const session = (url.searchParams.get("session") || "").trim();
  if (!orderId || !session) return htmlResponse("Missing checkout session", 400);
  const order = await loadOrder(orderId);
  if (!order) return htmlResponse("Order not found", 404);

  const providerData = parseJsonSafe(order.payment_provider_data);
  if (typeof providerData.sessionToken !== "string" || providerData.sessionToken !== session) {
    return htmlResponse("Invalid or expired checkout session", 403);
  }

  // The form is re-signed on every request so a stale page cannot post an old amount.
  const form = buildEsewaForm(
    order,
    String(providerData.successUrl || `${functionBase(req)}/esewa-callback`),
    String(providerData.failureUrl || `${functionBase(req)}/esewa-callback?status=failed`),
  );
  const hiddenInputs = Object.entries(form.fields)
    .map(([key, value]) => `<input type="hidden" name="${escapeHtml(key)}" value="${escapeHtml(String(value))}" />`)
    .join("");

  return htmlResponse(
    `<!doctype html><html><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /><title>Redirecting to eSewa</title></head><body style="font-family: Arial, sans-serif; padding: 24px;"><p>Redirecting to eSewa payment...</p><form id="esewaForm" action="${form.paymentUrl}" method="POST">${hiddenInputs}<noscript><button type="submit">Continue</button></noscript></form><script>document.getElementById("esewaForm").submit();</script></body></html>`,
  );
}

async function handleEsewaCallback(req: Request, url: URL) {
  const raw = req.method === "POST"
    ? String((await req.formData().catch(() => new FormData())).get("data") || "")
    : (url.searchParams.get("data") || "");

  let decoded: Record<string, unknown> = {};
  if (raw) {
    try {
      decoded = JSON.parse(Buffer.from(raw, "base64").toString("utf8")) as Record<string, unknown>;
    } catch {
      decoded = {};
    }
  }

  const signedFieldNames = String(decoded.signed_field_names || "");
  const receivedSignature = String(decoded.signature || "");
  if (!signedFieldNames || !receivedSignature || !raw) {
    return errorResponse("eSewa callback missing signature");
  }
  const message = signedFieldNames
    .split(",")
    .map((field) => `${field.trim()}=${decoded[field.trim()] ?? ""}`)
    .join(",");
  const expected = crypto.createHmac("sha256", esewaSecret()).update(message).digest("base64");
  const signatureMatches =
    expected.length === receivedSignature.length &&
    crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(receivedSignature));
  if (!signatureMatches) return errorResponse("Invalid eSewa signature", 401);

  const transactionUuid = String(decoded.transaction_uuid || "");
  if (!transactionUuid) return errorResponse("transaction_uuid is required");

  const order = await selectRow<OrderRow>(
    "orders",
    `or=(id.eq.${encodeURIComponent(transactionUuid)},payment_reference.eq.${encodeURIComponent(transactionUuid)})&select=*`,
  );
  if (!order) return errorResponse("Order not found", 404);

  const verification = await verifyEsewa(transactionUuid, Number(order.total_amount));
  if (verification.status === "completed") {
    const payloadAmount = String(verification.payload.total_amount ?? "");
    const expectedAmount = formatAmount(Number(order.total_amount));
    if (payloadAmount && payloadAmount !== expectedAmount) {
      return errorResponse("Payment amount mismatch");
    }
    await markCompleted(order.id, "esewa", verification.reference, { callback: decoded, verification: verification.payload }, "callback");
  } else if (verification.status === "failed") {
    await markFailed(order.id, "esewa", verification.message || "eSewa callback verification failed", { callback: decoded, verification: verification.payload }, "callback");
  }

  const latest = await loadOrder(order.id);
  return jsonResponse({
    status: latest?.payment_status || "pending",
    orderId: order.id,
    orderNumber: order.order_number,
    redirectUrl: String(decoded.success_url || decoded.failure_url || ""),
  });
}

async function handleKhaltiInitiate(req: Request) {
  const auth = await authenticateUser(req);
  if (!auth) return errorResponse("Unauthorized", 401);
  const body = (await req.json().catch(() => ({}))) as { orderId?: string; returnUrl?: string; websiteUrl?: string };
  const orderId = (body.orderId || "").trim();
  if (!orderId) return errorResponse("orderId is required");

  const order = await loadOrder(orderId);
  if (!order || order.buyer_id !== auth.userId) return errorResponse("Order not found", 404);
  if (order.payment_method !== "khalti") return errorResponse("Order is not a Khalti order");
  if (order.payment_status === "completed") return errorResponse("Payment already completed", 400);

  const initiated = await initiateKhalti(
    order,
    (body.returnUrl || "").trim(),
    (body.websiteUrl || "").trim(),
  );
  await saveProviderData(order.id, {
    payment_reference: initiated.pidx,
    payment_provider_data: JSON.stringify({
      ...parseJsonSafe(order.payment_provider_data),
      khaltiInitiatedAt: new Date().toISOString(),
      returnUrl: body.returnUrl || "",
      websiteUrl: body.websiteUrl || "",
      paymentUrl: initiated.payment_url,
      raw: initiated,
    }),
  });

  return jsonResponse({
    orderId: order.id,
    orderNumber: order.order_number,
    paymentMethod: "khalti",
    pidx: initiated.pidx,
    paymentUrl: initiated.payment_url,
    expiresAt: initiated.expires_at,
  });
}

/** Shared by POST /khalti/verify (app return) and POST /verify (manual retry). */
async function finalizeFromProvider(order: OrderRow, provider: Provider, reference: string, eventType: string) {
  if (provider === "esewa") {
    const verification = await verifyEsewa(reference || order.id, Number(order.total_amount));
    const payloadAmount = String(verification.payload.total_amount ?? verification.payload.amount ?? "");
    const expectedAmount = formatAmount(Number(order.total_amount));
    if (verification.status === "completed" && payloadAmount && payloadAmount !== expectedAmount) {
      return errorResponse("Payment amount mismatch");
    }
    if (verification.status === "completed") {
      const result = await markCompleted(order.id, "esewa", verification.reference, verification.payload, eventType);
      return jsonResponse({ order: (await loadOrder(order.id)) || order, alreadyProcessed: result?.alreadyProcessed });
    }
    if (verification.status === "failed") {
      await markFailed(order.id, "esewa", verification.message || "eSewa verification failed", verification.payload, eventType);
    }
    return jsonResponse({ order });
  }

  const pidx = (reference || order.payment_reference || "").trim();
  if (!pidx) return errorResponse("Khalti pidx is required");
  const verification = await verifyKhalti(pidx);
  const payload = verification.payload;
  const purchaseOrderId = String(payload.purchase_order_id || "");
  const payloadAmount = payload.total_amount;
  const expectedAmountPaisa = Math.round(Number(order.total_amount) * 100);

  if (verification.status === "completed") {
    if (purchaseOrderId && purchaseOrderId !== order.id) return errorResponse("Payment order mismatch");
    if (payloadAmount !== undefined && Number(payloadAmount) !== expectedAmountPaisa) return errorResponse("Payment amount mismatch");
    if (pidx !== order.payment_reference) await saveProviderData(order.id, { payment_reference: pidx });
    const result = await markCompleted(order.id, "khalti", verification.reference, payload, eventType);
    return jsonResponse({ order: (await loadOrder(order.id)) || order, alreadyProcessed: result?.alreadyProcessed });
  }
  if (verification.status === "failed") {
    await markFailed(order.id, "khalti", verification.message || "Khalti verification failed", payload, eventType);
  }
  return jsonResponse({ order });
}

async function handleVerify(req: Request) {
  const auth = await authenticateUser(req);
  if (!auth) return errorResponse("Unauthorized", 401);
  const body = (await req.json().catch(() => ({}))) as { orderId?: string; transactionUuid?: string; pidx?: string };
  const orderId = (body.orderId || "").trim();
  if (!orderId) return errorResponse("orderId is required");

  const order = await loadOrder(orderId);
  if (!order || order.buyer_id !== auth.userId) return errorResponse("Order not found", 404);

  if (order.payment_method === "esewa") {
    const reference = (body.transactionUuid || "").trim();
    if (reference && reference !== order.payment_reference && reference !== order.id) {
      return errorResponse("Invalid transaction reference for this order");
    }
    if (reference && reference !== order.payment_reference) await saveProviderData(order.id, { payment_reference: reference });
    return await finalizeFromProvider(order, "esewa", reference || order.payment_reference || order.id, "manual_verify");
  }
  return await finalizeFromProvider(order, "khalti", (body.pidx || "").trim() || order.payment_reference, "manual_verify");
}

async function handleKhaltiWebhook(req: Request) {
  const secret = optionalEnv("KHALTI_WEBHOOK_SECRET");
  if (!secret) return jsonResponse({ error: "KHALTI_WEBHOOK_SECRET is not configured" }, 500);
  const rawBody = await req.text();
  const signature = req.headers.get("x-khalti-signature") || req.headers.get("x-signature") || "";
  if (!signature || !verifyKhaltiWebhookSignature(rawBody, signature, secret)) {
    return jsonResponse({ error: "Invalid webhook signature" }, 401);
  }

  let body: { pidx?: string; purchase_order_id?: string };
  try {
    body = JSON.parse(rawBody || "{}");
  } catch {
    return errorResponse("Malformed webhook payload");
  }

  const pidx = (body.pidx || "").trim();
  const purchaseOrderId = (body.purchase_order_id || "").trim();
  if (!pidx && !purchaseOrderId) return errorResponse("pidx or purchase_order_id is required");

  let order: OrderRow | null = null;
  if (purchaseOrderId) order = await loadOrder(purchaseOrderId);
  if (!order && pidx) {
    order = await selectRow<OrderRow>("orders", `payment_reference=eq.${encodeURIComponent(pidx)}&select=*`);
  }
  if (!order) return errorResponse("Order not found", 404);

  const resolvedPidx = pidx || order.payment_reference;
  if (!resolvedPidx) return errorResponse("Unable to resolve Khalti pidx for order");
  if (resolvedPidx !== order.payment_reference) await saveProviderData(order.id, { payment_reference: resolvedPidx });

  const verification = await verifyKhalti(resolvedPidx);
  const payload = verification.payload;
  const webhookRecord = { webhook: JSON.parse(rawBody || "{}"), verification: payload };

  if (verification.status === "completed") {
    const purchaseOrderIdFromPayload = String(payload.purchase_order_id || "");
    const expectedAmountPaisa = Math.round(Number(order.total_amount) * 100);
    if (purchaseOrderIdFromPayload && purchaseOrderIdFromPayload !== order.id) return errorResponse("Payment order mismatch");
    if (payload.total_amount !== undefined && Number(payload.total_amount) !== expectedAmountPaisa) return errorResponse("Payment amount mismatch");
    await markCompleted(order.id, "khalti", verification.reference, webhookRecord, "webhook");
  } else if (verification.status === "failed") {
    await markFailed(order.id, "khalti", verification.message || "Khalti webhook verification failed", webhookRecord, "webhook");
  }

  const latest = await loadOrder(order.id);
  return jsonResponse({ received: true, status: latest?.payment_status || "pending", orderId: order.id });
}

async function handleReconcile(req: Request) {
  const auth = await authenticateUser(req);
  if (!auth) return errorResponse("Unauthorized", 401);

  const expireMinutes = Math.max(5, Number(optionalEnv("PAYMENT_PENDING_EXPIRE_MINUTES")) || 60);
  const now = Date.now();
  const body = (await req.json().catch(() => ({}))) as { orderId?: string };
  const onlyOrderId = (body.orderId || "").trim();

  const orders = onlyOrderId
    ? [await loadOrder(onlyOrderId)].filter((o): o is OrderRow => !!o && o.buyer_id === auth.userId)
    : await selectRows<OrderRow>(
        "orders",
        `buyer_id=eq.${encodeURIComponent(auth.userId)}&payment_status=eq.pending&order=created_at.asc&select=*`,
      );

  const results: { orderId: string; result: string }[] = [];
  for (const order of orders) {
    const createdAt = Date.parse(String((order as unknown as { created_at?: string }).created_at || ""));
    if (Number.isFinite(createdAt) && now - createdAt > expireMinutes * 60 * 1000) {
      await markFailed(order.id, order.payment_method, `Payment window expired after ${expireMinutes} minutes`, { source: "user_reconcile_timeout" }, "reconciliation");
      results.push({ orderId: order.id, result: "expired" });
      continue;
    }
    results.push({ orderId: order.id, result: await reconcileOne(order) });
  }

  return jsonResponse({ reconciled: results.filter((r) => r.result === "completed").length, results });
}

async function reconcileOne(order: OrderRow): Promise<string> {
  if (order.payment_status === "completed") return "already_completed";
  if (order.payment_method === "esewa") {
    const verification = await verifyEsewa(order.payment_reference || order.id, Number(order.total_amount));
    if (verification.status === "completed") {
      await markCompleted(order.id, "esewa", verification.reference, verification.payload, "reconciliation");
      return "completed";
    }
    if (verification.status === "failed") {
      await markFailed(order.id, "esewa", verification.message || "eSewa verification failed", verification.payload, "reconciliation");
      return "failed";
    }
    return "pending";
  }
  if (!order.payment_reference) return "pending_reference";
  const verification = await verifyKhalti(order.payment_reference);
  if (verification.status === "completed") {
    if (String(verification.payload.purchase_order_id || "") !== order.id) return "pending";
    await markCompleted(order.id, "khalti", verification.reference, verification.payload, "reconciliation");
    return "completed";
  }
  if (verification.status === "failed") {
    await markFailed(order.id, "khalti", verification.message || "Khalti verification failed", verification.payload, "reconciliation");
    return "failed";
  }
  return "pending";
}

async function handleStatus(req: Request, orderId: string) {
  const auth = await authenticateUser(req);
  if (!auth) return errorResponse("Unauthorized", 401);
  const order = await loadOrder(orderId);
  if (!order || (order.buyer_id !== auth.userId && order.seller_id !== auth.userId)) {
    return errorResponse("Order not found", 404);
  }
  const events = await selectRows<Record<string, unknown>>(
    "payment_events",
    `order_id=eq.${encodeURIComponent(order.id)}&order=created_at.desc&limit=100&select=*`,
  );
  return jsonResponse({
    orderId: order.id,
    paymentStatus: order.payment_status,
    deliveryStatus: (order as unknown as { delivery_status?: string }).delivery_status || "pending",
    events,
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return preflight();

  const url = new URL(req.url);
  const segment = routePath(req, "payments");

  try {
    if (segment[0] === "esewa-initiate" || segment.join("/") === "esewa/initiate") return await handleEsewaInitiate(req, url);
    if (segment[0] === "esewa-checkout") return await handleEsewaCheckout(req, url, segment[1] || "");
    if (segment[0] === "esewa-callback") return await handleEsewaCallback(req, url);
    if (segment.join("/") === "khalti/initiate") return await handleKhaltiInitiate(req);
    if (segment.join("/") === "khalti/verify") {
      const auth = await authenticateUser(req);
      if (!auth) return errorResponse("Unauthorized", 401);
      const body = (await req.json().catch(() => ({}))) as { orderId?: string; pidx?: string };
      const order = await loadOrder((body.orderId || "").trim());
      if (!order || order.buyer_id !== auth.userId) return errorResponse("Order not found", 404);
      return await finalizeFromProvider(order, "khalti", body.pidx || order.payment_reference, "khalti_verify");
    }
    if (segment.join("/") === "khalti-webhook" || segment.join("/") === "khalti/webhook") return await handleKhaltiWebhook(req);
    if (segment[0] === "verify") return await handleVerify(req);
    if (segment[0] === "reconcile") return await handleReconcile(req);
    if (segment[0] === "status") return await handleStatus(req, segment[1] || "");
    return errorResponse("Unknown payments route", 404);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Payment request failed";
    // Never echo provider payloads back to the caller on failure.
    return jsonResponse({ error: message }, 400);
  }
});
