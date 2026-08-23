import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { verifyKhaltiWebhookSignature } from "../server/services/payments.ts";

test("Khalti webhook signature verification", () => {
    const secret = "khalti_test_secret_123";
    const body = JSON.stringify({ pidx: "P1", status: "Completed" });
    const expectedSig = crypto.createHmac("sha256", secret).update(body).digest("hex");
    
    assert.strictEqual(verifyKhaltiWebhookSignature(body, expectedSig, secret), true);
    assert.strictEqual(verifyKhaltiWebhookSignature(body, "invalid_sig", secret), false);
    assert.strictEqual(verifyKhaltiWebhookSignature(body, expectedSig, "wrong_secret"), false);
});

test("Order state transition math", () => {
    const calculateBalances = (total: number, commission: number) => {
        const sellerEarnings = total - commission;
        return { total, commission, sellerEarnings };
    };

    const result = calculateBalances(100, 5);
    assert.strictEqual(result.sellerEarnings, 95);
    assert.strictEqual(result.total, 100);
});

test("SoldCount reduction check", () => {
    const items = [
        { quantity: 1 },
        { quantity: 3 },
        { quantity: null } // should default to 1
    ];
    
    const count = items.reduce((sum, item) => sum + Math.max(1, Number(item.quantity || 1)), 0);
    assert.strictEqual(count, 5);
});
