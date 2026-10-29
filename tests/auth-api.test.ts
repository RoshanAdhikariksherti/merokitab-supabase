process.env.DATABASE_URL = "postgres://localhost:5432/test";
process.env.SUPABASE_URL = "https://supabase.test";
process.env.SUPABASE_ANON_KEY = "test-anon-key";
import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { registerAuthRoutes } from "../server/routes/auth";

function startServer() {
    const app = express();
    app.use(express.json());
    registerAuthRoutes(app);
    const server = app.listen(0);
    const port = (server.address() as any).port;
    return { server, baseUrl: `http://localhost:${port}` };
}

test("credential endpoints removed from Express in favour of Supabase Auth", async () => {
    const { server, baseUrl } = startServer();
    try {
        for (const [method, path] of [
            ["POST", "/api/auth/signup"],
            ["POST", "/api/auth/login"],
            ["POST", "/api/auth/logout"],
            ["POST", "/api/auth/refresh"],
            ["POST", "/api/auth/social"],
            ["POST", "/api/auth/forgot-password"],
            ["POST", "/api/auth/reset-password"],
            ["POST", "/api/auth/verify-email"],
            ["POST", "/api/auth/resend-verification"],
        ] as const) {
            const response = await fetch(`${baseUrl}${path}`, {
                method,
                headers: { "Content-Type": "application/json" },
                body: method === "POST" ? "{}" : undefined,
            });
            assert.equal(response.status, 404, `${method} ${path} should no longer exist`);
        }
    } finally {
        server.close();
    }
});

test("profile endpoints require a Supabase session", async () => {
    const { server, baseUrl } = startServer();
    try {
        const me = await fetch(`${baseUrl}/api/auth/me`);
        assert.equal(me.status, 401);

        const update = await fetch(`${baseUrl}/api/auth/profile`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name: "Test" }),
        });
        assert.equal(update.status, 401);

        const avatar = await fetch(`${baseUrl}/api/auth/avatar`, { method: "POST" });
        assert.equal(avatar.status, 401);

        const privacyDelete = await fetch(`${baseUrl}/api/privacy/delete`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ password: "irrelevant" }),
        });
        assert.equal(privacyDelete.status, 401);
    } finally {
        server.close();
    }
});
