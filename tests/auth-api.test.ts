process.env.DATABASE_URL = "postgres://localhost:5432/test";
process.env.JWT_SECRET = "test-secret-at-least-thirty-two-chars-long";
import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import bcrypt from "bcryptjs";
import { registerAuthRoutes } from "../server/routes/auth";
import { db } from "../server/database";
import jwt from "jsonwebtoken";

const JWT_SECRET = process.env.JWT_SECRET || "test-secret";

// Mock database prepare/run/get
const mockDb: any = {
    users: [],
    pendingSignups: [],
    prepare: (sql: string) => {
        if (sql.includes("SELECT id FROM users WHERE email = ?")) {
            return {
                get: async (email: string) => mockDb.users.find((u: any) => u.email === email)
            };
        }
        if (sql.includes("INSERT INTO pending_signups")) {
            return {
                run: async (...params: any[]) => {
                    mockDb.pendingSignups.push({ email: params[1], token_hash: params[5] });
                    return { changes: 1 };
                }
            };
        }
        if (sql.includes("SELECT * FROM users WHERE email = ?")) {
            return {
                get: async (email: string) => mockDb.users.find((u: any) => u.email === email)
            };
        }
        if (sql.includes("INSERT INTO users")) {
            return {
                run: async (...params: any[]) => {
                    mockDb.users.push({ id: params[0], email: params[2], password: params[3], name: params[4], email_verified: 1 });
                    return { changes: 1 };
                }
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

// Override the real db object for the test
Object.assign(db, mockDb);

test("Integration: Authentication Flow", async (t) => {
    const app = express();
    app.use(express.json());
    registerAuthRoutes(app);

    await t.test("POST /api/auth/signup - success", async () => {
        const res: any = {
            status: function(s: number) { this.statusCode = s; return this; },
            json: function(j: any) { this.body = j; return this; }
        };
        const req: any = {
            body: {
                email: "test-integration@example.com",
                password: "Password123",
                name: "Integration Test"
            }
        };

        // We can't easily call the route directly with fetch without starting a server,
        // so we'll use a mock approach that calls the registered handlers if we want 
        // to stay in a "pure" node test, OR we start a temporary server.
        // Let's start a temporary server for REAL integration.
        
        const server = app.listen(0);
        const port = (server.address() as any).port;
        const baseUrl = `http://localhost:${port}`;

        try {
            const signupRes = await fetch(`${baseUrl}/api/auth/signup`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(req.body)
            });

            assert.strictEqual(signupRes.status, 201);
            const data: any = await signupRes.json();
            assert.ok(data.verificationRequired);
            assert.strictEqual(data.user.email, req.body.email);
        } finally {
            server.close();
        }
    });

    await t.test("POST /api/auth/login - failure (unverified)", async () => {
        // Mock a user that exists but is not verified
        mockDb.users.push({
            id: "u123",
            email: "unverified@example.com",
            password: bcrypt.hashSync("password", 12),
            email_verified: 0
        });

        const server = app.listen(0);
        const port = (server.address() as any).port;
        const baseUrl = `http://localhost:${port}`;

        try {
            const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    email: "unverified@example.com",
                    password: "password"
                })
            });

            // Status 403 because email is not verified
            assert.strictEqual(loginRes.status, 403);
        } finally {
            server.close();
        }
    });
});
