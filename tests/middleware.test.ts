process.env.DATABASE_URL = "postgres://localhost:5432/test";
process.env.SUPABASE_URL = "https://supabase.test";
process.env.SUPABASE_ANON_KEY = "test-anon-key";
import test, { afterEach, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { authMiddleware, adminMiddleware, optionalAuth } from "../server/routes/middleware";
import { db } from "../server/database";

const realFetch = globalThis.fetch;

type FetchHandler = (url: string, init?: RequestInit) => Promise<Response>;

function stubAuthFetch(handler: FetchHandler) {
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        return handler(String(input), init);
    }) as typeof fetch;
}

function response(status: number, body: unknown) {
    return new Response(JSON.stringify(body), {
        status,
        headers: { "Content-Type": "application/json" },
    });
}

function mockRes() {
    const res: any = {
        statusCode: 200,
        body: null,
        status(code: number) { res.statusCode = code; return res; },
        json(payload: unknown) { res.body = payload; return res; },
    };
    return res;
}

const realPrepare = db.prepare;

beforeEach(() => {
    db.prepare = ((sql: string) => ({
        get: async () => (sql.includes("is_admin") ? { is_admin: 0 } : null),
        run: async () => ({}),
    })) as any;
});

afterEach(() => {
    globalThis.fetch = realFetch;
    db.prepare = realPrepare;
});

test("authMiddleware rejects missing bearer token without calling Supabase", async () => {
    let fetched = false;
    stubAuthFetch(async () => { fetched = true; return response(200, {}); });

    const req: any = { headers: {} };
    const res = mockRes();
    let nextCalled = false;

    await authMiddleware(req, res, () => { nextCalled = true; });

    assert.equal(res.statusCode, 401);
    assert.equal(nextCalled, false);
    assert.equal(fetched, false);
});

test("authMiddleware accepts a token Supabase resolves to a user", async () => {
    let seenUrl = "";
    let seenHeaders: Record<string, string> = {};
    stubAuthFetch(async (url, init) => {
        seenUrl = url;
        seenHeaders = (init?.headers || {}) as Record<string, string>;
        return response(200, { id: "user-abc" });
    });

    const req: any = { headers: { authorization: "Bearer valid-token-1" } };
    const res = mockRes();
    let nextCalled = false;

    await authMiddleware(req, res, () => { nextCalled = true; });

    assert.equal(seenUrl, "https://supabase.test/auth/v1/user");
    assert.equal(seenHeaders.apikey, "test-anon-key");
    assert.equal(seenHeaders.Authorization, "Bearer valid-token-1");
    assert.equal(nextCalled, true);
    assert.equal(req.userId, "user-abc");
});

test("authMiddleware rejects a token Supabase reports as unauthorized", async () => {
    stubAuthFetch(async () => response(401, { message: "invalid claim" }));

    const req: any = { headers: { authorization: "Bearer expired-token" } };
    const res = mockRes();
    let nextCalled = false;

    await authMiddleware(req, res, () => { nextCalled = true; });

    assert.equal(res.statusCode, 401);
    assert.equal(nextCalled, false);
});

test("authMiddleware returns 503 when Supabase Auth is unreachable", async () => {
    stubAuthFetch(async () => { throw new Error("network down"); });

    const req: any = { headers: { authorization: "Bearer another-token" } };
    const res = mockRes();
    let nextCalled = false;

    await authMiddleware(req, res, () => { nextCalled = true; });

    assert.equal(res.statusCode, 503);
    assert.equal(nextCalled, false);
});

test("optionalAuth sets userId for a valid token and continues for an invalid one", async () => {
    stubAuthFetch(async (_url, init) => {
        const token = String((init?.headers as Record<string, string>)?.Authorization || "");
        return token.includes("good-token")
            ? response(200, { id: "user-opt" })
            : response(401, { message: "invalid claim" });
    });

    const validReq: any = { headers: { authorization: "Bearer good-token" } };
    let validNext = false;
    await optionalAuth(validReq, mockRes() as any, () => { validNext = true; });
    assert.equal(validNext, true);
    assert.equal(validReq.userId, "user-opt");

    const invalidReq: any = { headers: { authorization: "Bearer bad-token" } };
    let invalidNext = false;
    await optionalAuth(invalidReq, mockRes() as any, () => { invalidNext = true; });
    assert.equal(invalidNext, true);
    assert.equal(invalidReq.userId, undefined);
});

test("adminMiddleware enforces the admin flag from the database", async () => {
    stubAuthFetch(async () => response(200, { id: "user-admin" }));

    const originalPrepare = db.prepare;
    db.prepare = ((sql: string) => ({
        get: async () => (sql.includes("is_admin") ? { is_admin: 0 } : null),
    })) as any;

    try {
        const forbiddenReq: any = { headers: { authorization: "Bearer admin-check-token" } };
        const forbiddenRes = mockRes();
        let forbiddenNext = false;
        await adminMiddleware(forbiddenReq, forbiddenRes, () => { forbiddenNext = true; });
        assert.equal(forbiddenRes.statusCode, 403);
        assert.equal(forbiddenNext, false);

        db.prepare = ((sql: string) => ({
            get: async () => (sql.includes("is_admin") ? { is_admin: 1 } : null),
        })) as any;

        const allowedReq: any = { headers: { authorization: "Bearer admin-check-token" } };
        const allowedRes = mockRes();
        let allowedNext = false;
        await adminMiddleware(allowedReq, allowedRes, () => { allowedNext = true; });
        assert.equal(allowedNext, true);
        assert.equal(allowedReq.userId, "user-admin");
    } finally {
        db.prepare = originalPrepare;
    }
});
