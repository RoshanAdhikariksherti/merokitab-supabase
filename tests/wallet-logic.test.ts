import test from "node:test";
import assert from "node:assert/strict";
import { db } from "../server/database.ts";
import { registerWalletRoutes } from "../server/routes/wallet.ts";

test("Wallet withdrawal logic verification", async () => {
    // Mock DB prepare method
    const originalPrepare = db.prepare;
    (db as any).prepare = (sql: string) => {
        return {
            get: (id: string) => {
                if (sql.includes("SELECT wallet_balance")) {
                    if (id === "u_rich") return { wallet_balance: 1000 };
                    if (id === "u_poor") return { wallet_balance: 10 };
                }
                return {};
            },
            run: () => ({ changes: 1 }),
            all: () => []
        };
    };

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

        // Test 2: Insufficient balance
        const req2 = { userId: "u_poor", body: { amount: 500 } };
        const res2 = { 
            status: (code: number) => { 
                assert.equal(code, 400, "Should return 400 for insufficient funds"); 
                return { json: (data: any) => { assert.ok(data.error, "Should return error message"); } };
            }
        };
        await withdrawHandler(req2, res2);

    } finally {
        // Restore
        (db as any).prepare = originalPrepare;
    }
});
