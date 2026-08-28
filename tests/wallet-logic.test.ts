import test from "node:test";
import assert from "node:assert/strict";
import { db } from "../server/database.ts";
import { registerWalletRoutes } from "../server/routes/wallet.ts";

test("Wallet withdrawal logic verification", async () => {
    // Mock DB prepare method.
    // The withdrawal uses an atomic guarded UPDATE: changes === 0 means
    // the balance did not cover the amount (insufficient funds).
    const originalPrepare = db.prepare;
    const originalTransaction = (db as any).transaction;

    (db as any).prepare = (sql: string) => {
        return {
            get: (id: string) => {
                if (sql.includes("SELECT wallet_balance")) {
                    if (id === "u_rich") return { wallet_balance: 1000 };
                    if (id === "u_poor") return { wallet_balance: 10 };
                }
                return {};
            },
            run: (...params: any[]) => {
                const userId = params[1];
                if (sql.includes("UPDATE users SET wallet_balance") && sql.includes("wallet_balance >=")) {
                    // Simulate the row-level guard: only u_rich can cover the debit.
                    return { changes: userId === "u_rich" ? 1 : 0 };
                }
                return { changes: 1 };
            },
            all: () => []
        };
    };
    // Run transaction callbacks directly without touching a real connection.
    (db as any).transaction = async (fn: () => Promise<unknown>) => fn();

    try {
        let withdrawHandler: any = null;
        const app = {
            get: () => {},
            post: (path: string, ...handlers: any[]) => {
                if (path === "/api/wallet/withdraw") {
                    withdrawHandler = handlers[handlers.length - 1];
                }
            }
        };

        registerWalletRoutes(app as any);

        if (!withdrawHandler) throw new Error("Handler not registered");

        // Test 1: Sufficient balance
        const req1 = { userId: "u_rich", body: { amount: 500 } };
        const res1 = {
            status: () => res1,
            json: (data: any) => {
                assert.ok(data.message.includes("initiated"), "Should succeed with sufficient funds");
            }
        };
        await withdrawHandler(req1, res1);

        // Test 2: Insufficient balance (guarded UPDATE affects zero rows)
        const req2 = { userId: "u_poor", body: { amount: 500 } };
        const res2 = {
            status: (code: number) => {
                assert.equal(code, 400, "Should return 400 for insufficient funds");
                return { json: (data: any) => { assert.ok(data.error, "Should return error message"); } };
            },
            json: () => { throw new Error("Success response returned for insufficient balance"); }
        };
        await withdrawHandler(req2, res2);

        // Test 3: Below minimum withdrawal amount
        const req3 = { userId: "u_rich", body: { amount: 50 } };
        const res3 = {
            status: (code: number) => {
                assert.equal(code, 400, "Should return 400 below minimum amount");
                return { json: () => {} };
            },
            json: () => { throw new Error("Success response returned for sub-minimum amount"); }
        };
        await withdrawHandler(req3, res3);

        // Test 4: Unsupported method
        const req4 = { userId: "u_rich", body: { amount: 500, method: "paypal" } };
        const res4 = {
            status: (code: number) => {
                assert.equal(code, 400, "Should return 400 for unsupported method");
                return { json: () => {} };
            },
            json: () => { throw new Error("Success response returned for unsupported method"); }
        };
        await withdrawHandler(req4, res4);

    } finally {
        // Restore
        (db as any).prepare = originalPrepare;
        (db as any).transaction = originalTransaction;
    }
});
