import test from "node:test";
import assert from "node:assert/strict";

/** 
 * Mocking the order calculation logic found in server/routes/orders.ts:48-50
 * to ensure it remains stable and verified.
 */
function calculateOrderTotals(items: { price: number; quantity: number }[]) {
  const orderTotal = items.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const orderComm = Math.round(orderTotal * 0.05); // 5% commission
  const orderGrandTotal = orderTotal + orderComm;
  return { orderTotal, orderComm, orderGrandTotal };
}

test("Order totals calculation logic (5% commission)", () => {
  const items = [
    { price: 1000, quantity: 1 },
    { price: 500, quantity: 2 }
  ];
  
  const { orderTotal, orderComm, orderGrandTotal } = calculateOrderTotals(items);
  
  assert.equal(orderTotal, 2000);
  assert.equal(orderComm, 100, "Commission should be 2000 * 0.05 = 100");
  assert.equal(orderGrandTotal, 2100);
});

test("Order totals handles rounding correctly", () => {
  const items = [
    { price: 99, quantity: 1 }
  ];
  
  const { orderTotal, orderComm, orderGrandTotal } = calculateOrderTotals(items);
  
  // 99 * 0.05 = 4.95 -> Math.round -> 5
  assert.equal(orderComm, 5);
  assert.equal(orderGrandTotal, 104);
});
