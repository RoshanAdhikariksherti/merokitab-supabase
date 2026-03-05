import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import {
  createEsewaSignature,
  mapProviderStatus,
  verifyKhaltiWebhookSignature,
} from "../server/services/payments";

test("createEsewaSignature should match expected HMAC SHA256 base64 value", () => {
  const payload = {
    totalAmount: "100.00",
    transactionUuid: "order-123",
    productCode: "EPAYTEST",
  };
  const secret = "super-secret";
  const message = "total_amount=100.00,transaction_uuid=order-123,product_code=EPAYTEST";
  const expected = crypto.createHmac("sha256", secret).update(message).digest("base64");

  const actual = createEsewaSignature(payload, secret);
  assert.equal(actual, expected);
});

test("mapProviderStatus should map eSewa statuses correctly", () => {
  assert.equal(mapProviderStatus("esewa", "COMPLETE"), "completed");
  assert.equal(mapProviderStatus("esewa", "PENDING"), "pending");
  assert.equal(mapProviderStatus("esewa", "FAILED"), "failed");
});

test("mapProviderStatus should map Khalti statuses correctly", () => {
  assert.equal(mapProviderStatus("khalti", "Completed"), "completed");
  assert.equal(mapProviderStatus("khalti", "Pending"), "pending");
  assert.equal(mapProviderStatus("khalti", "Expired"), "failed");
});

test("verifyKhaltiWebhookSignature should validate expected signature", () => {
  const rawBody = JSON.stringify({ pidx: "test-pidx", status: "Completed" });
  const secret = "webhook-secret";
  const signature = crypto.createHmac("sha256", secret).update(rawBody).digest("hex");

  assert.equal(verifyKhaltiWebhookSignature(rawBody, signature, secret), true);
  assert.equal(verifyKhaltiWebhookSignature(rawBody, "invalid-signature", secret), false);
});

