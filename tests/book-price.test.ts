import test from "node:test";
import assert from "node:assert/strict";

/**
 * Logic extracted from lib/book-price.ts
 */

const FREE_SOFTCOPY_PRICE = 1;

function isFreeSoftcopyPrice(price: number, isSoftcopy?: boolean): boolean {
  return Boolean(isSoftcopy && Number(price) <= FREE_SOFTCOPY_PRICE);
}

function formatBookPriceLabel(price: number, isSoftcopy?: boolean): string {
  if (isFreeSoftcopyPrice(price, isSoftcopy)) return "Unlock for Free";
  return `Rs. ${price}`;
}

// Tests

test("isFreeSoftcopyPrice detection", () => {
    assert.ok(isFreeSoftcopyPrice(0, true));
    assert.ok(isFreeSoftcopyPrice(1, true));
    assert.ok(!isFreeSoftcopyPrice(5, true));
    assert.ok(!isFreeSoftcopyPrice(0, false));
});

test("formatBookPriceLabel formatting", () => {
    assert.strictEqual(formatBookPriceLabel(0, true), "Unlock for Free");
    assert.strictEqual(formatBookPriceLabel(500, false), "Rs. 500");
    assert.strictEqual(formatBookPriceLabel(100, true), "Rs. 100");
});
