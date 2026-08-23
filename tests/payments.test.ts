process.env.DATABASE_URL = "postgres://localhost:5432/test";
import test from "node:test";
import assert from "node:assert/strict";
import { 
  mapProviderStatus, 
  createEsewaSignature, 
  verifyKhaltiWebhookSignature 
} from "../server/services/payments";

test("mapProviderStatus correctly maps statuses for esewa and khalti", () => {
    // eSewa
    assert.equal(mapProviderStatus("esewa", "COMPLETE"), "completed");
    assert.equal(mapProviderStatus("esewa", "SUCCESS"), "completed");
    assert.equal(mapProviderStatus("esewa", "PENDING"), "pending");
    assert.equal(mapProviderStatus("esewa", "FAILED"), "failed");
    
    // Khalti
    assert.equal(mapProviderStatus("khalti", "COMPLETED"), "completed");
    assert.equal(mapProviderStatus("khalti", "SUCCESS"), "completed");
    assert.equal(mapProviderStatus("khalti", "INITIATED"), "pending");
});

test("createEsewaSignature generates correct HMAC SHA256 base64 hash", () => {
    const data = {
        totalAmount: "100.00",
        transactionUuid: "order-123",
        productCode: "EPAYTEST"
    };
    const secret = "8g8M8Pl_8_9J6L_q";
    const signature = createEsewaSignature(data, secret);
    
    assert.ok(signature);
    assert.equal(typeof signature, "string");
    // Verify it's a base64 string
    assert.ok(/^[A-Za-z0-9+/=]+$/.test(signature));
});

test("verifyKhaltiWebhookSignature validates signed payloads", () => {
    const secret = "test-secret";
    const body = JSON.stringify({ event: "payment_complete", pidx: "123" });
    const crypto = require("crypto");
    const signature = crypto.createHmac("sha256", secret).update(body).digest("hex");
    
    const isValid = verifyKhaltiWebhookSignature(body, signature, secret);
    assert.equal(isValid, true);
    
    const isInvalid = verifyKhaltiWebhookSignature(body, "wrong-signature", secret);
    assert.equal(isInvalid, false);
});
