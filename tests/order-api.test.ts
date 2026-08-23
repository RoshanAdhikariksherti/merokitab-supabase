process.env.DATABASE_URL = "postgres://localhost:5432/test";
import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { registerOrderRoutes } from "../server/routes/orders";
import { db } from "../server/database";

// Mock database
const mockDb: any = {
    orders: [],
    prepare: (sql: string) => {
        if (sql.includes("INSERT INTO orders")) {
            return {
                run: async (...params: any[]) => {
                    mockDb.orders.push({ id: params[0], order_number: params[1], total_amount: params[4] });
                    return { changes: 1 };
                }
            };
        }
        if (sql.includes("SELECT * FROM orders")) {
            return {
                all: async () => mockDb.orders,
                get: async () => mockDb.orders[0]
            };
        }
        return {
            get: async () => null,
            all: async () => [],
            run: async () => ({ changes: 1 })
        };
    },
    transaction: async (fn: any) => fn(),
    exec: async () => ({})
};

Object.assign(db, mockDb);

test("Integration: Order API Flow", async (t) => {
    const app = express();
    app.use(express.json());
    registerOrderRoutes(app);

    await t.test("POST /api/orders - place order (auth required)", async () => {
        const server = app.listen(0);
        const port = (server.address() as any).port;
        const baseUrl = `http://localhost:${port}`;

        try {
            const orderData = {
                items: [{ bookId: "b1", price: 500, quantity: 1 }],
                paymentMethod: "esewa",
                deliveryAddress: "KTM"
            };

            const res = await fetch(`${baseUrl}/api/orders`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(orderData)
            });

            // Expect 401 Unauthorized without token
            assert.strictEqual(res.status, 401);
        } finally {
            server.close();
        }
    });
});
