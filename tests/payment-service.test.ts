import test from "node:test";
import assert from "node:assert/strict";
import { mapProviderStatus, createEsewaSignature } from "../server/services/payments.ts";

test("Payment status mapping", () => {
    assert.strictEqual(mapProviderStatus("esewa", "COMPLETE"), "completed");
    assert.strictEqual(mapProviderStatus("esewa", "PENDING"), "pending");
    assert.strictEqual(mapProviderStatus("esewa", "FAILED"), "failed");
    
    assert.strictEqual(mapProviderStatus("khalti", "COMPLETED"), "completed");
    assert.strictEqual(mapProviderStatus("khalti", "INITIATED"), "pending");
});

test("Esewa signature generation", () => {
    const data = {
        totalAmount: "100.00",
        transactionUuid: "order123",
        productCode: "EPAYTEST"
    };
    const secret = "8g8M89P27HJq8763";
    const sig = createEsewaSignature(data, secret);
    assert.ok(sig, "Should generate a base64 signature string");
    assert.strictEqual(typeof sig, "string");
});
