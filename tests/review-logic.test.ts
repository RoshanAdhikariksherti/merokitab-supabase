import test from "node:test";
import assert from "node:assert/strict";
import { mock } from "node:test";
import { db } from "../server/database.ts";
import { refreshSellerReviewStats, registerReviewRoutes } from "../server/routes/reviews.ts";

test("refreshSellerReviewStats aggregation", async () => {
    // Mock DB prepare
    const originalPrepare = db.prepare;
    (db as any).prepare = (sql: string) => {
        return {
            get: () => {
                if (sql.includes("AVG(rating)")) {
                    return { avg_rating: 4.33333333, count: 3 };
                }
                return {};
            },
            run: (rating: number, count: number, id: string) => {
                assert.equal(rating, 4.3, "Should round average to 1 decimal place");
                assert.equal(count, 3);
            }
        };
    };

    try {
        await refreshSellerReviewStats("u123");
    } finally {
        (db as any).prepare = originalPrepare;
    }
});

test("Review POST logic: self-review prevention", async () => {
    const app = {
        post: (path: string, ...handlers: any[]) => {
            if (path === "/api/reviews") {
                const handler = handlers[handlers.length - 1];
                const req = { userId: "u123", body: { userId: "u123", rating: 5 } };
                const res = {
                    status: (code: number) => {
                        assert.equal(code, 400);
                        return { json: (data: any) => { assert.ok(data.error.includes("self")); } };
                    }
                };
                handler(req, res);
            }
        },
        put: () => {},
        delete: () => {},
        get: () => {}
    };
    registerReviewRoutes(app as any);
});
