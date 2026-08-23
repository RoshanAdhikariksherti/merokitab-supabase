import test from "node:test";
import assert from "node:assert/strict";

test("Order commission math", () => {
    const calculateCommission = (total: number) => Math.round(total * 0.05);
    
    assert.strictEqual(calculateCommission(100), 5);
    assert.strictEqual(calculateCommission(500), 25);
    assert.strictEqual(calculateCommission(99), 5, "Should round up for 4.95");
    assert.strictEqual(calculateCommission(10), 1, "Should round up for 0.5");
});

test("Multi-seller cart validation logic", () => {
    const validateSellerDiversity = (items: { seller_id: string }[]) => {
        const sellerGroups = new Set(items.map(i => i.seller_id));
        if (sellerGroups.size > 1) throw new Error("Orders from multiple sellers are not allowed in a single checkout");
        return true;
    };

    const singleSeller = [{ seller_id: "s1" }, { seller_id: "s1" }];
    const multiSeller = [{ seller_id: "s1" }, { seller_id: "s2" }];

    assert.ok(validateSellerDiversity(singleSeller));
    assert.throws(() => validateSellerDiversity(multiSeller), /multiple sellers/);
});

test("Order number format validation", () => {
    const generateOrderNumber = (index: number) => `${Date.now()}-${Math.floor(Math.random() * 1e4)}-${index}`;
    const orderNum = generateOrderNumber(1);
    
    assert.match(orderNum, /^\d+-\d+-1$/);
});
