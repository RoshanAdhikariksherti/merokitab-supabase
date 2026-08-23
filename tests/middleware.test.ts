process.env.DATABASE_URL = "postgres://localhost:5432/test";
process.env.JWT_SECRET = "test-secret-at-least-thirty-two-chars-long";
import test from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import { authMiddleware, optionalAuth, JWT_SECRET } from "../server/routes/middleware";
import { db } from "../server/database";

test("authMiddleware allows valid tokens", async () => {
    const userId = "user-123";
    const token = jwt.sign({ userId }, JWT_SECRET);
    
    const req: any = { headers: { authorization: `Bearer ${token}` }, cookies: {} };
    const res: any = { status: () => res, json: () => res };
    let nextCalled = false;
    const next = () => { nextCalled = true; };

    await authMiddleware(req, res, next);
    
    assert.equal(nextCalled, true);
    assert.equal(req.userId, userId);
});

test("authMiddleware rejects missing tokens", async () => {
    const req: any = { headers: {}, cookies: {} };
    let statusSet = 0;
    const res: any = { 
        status: (s: number) => { statusSet = s; return res; }, 
        json: (j: any) => res 
    };
    const next = () => {};

    await authMiddleware(req, res, next);
    
    assert.equal(statusSet, 401);
});

test("authMiddleware checks token version from DB", async () => {
    const userId = "user-123";
    const token = jwt.sign({ userId, tokenVersion: 1 }, JWT_SECRET);
    
    // Mock DB
    const originalPrepare = db.prepare;
    db.prepare = (sql: string) => ({
        get: async () => ({ token_version: 1 }) // Version matches
    } as any);

    const req: any = { headers: { authorization: `Bearer ${token}` }, cookies: {} };
    const res: any = { status: () => res, json: () => res };
    let nextCalled = false;
    const next = () => { nextCalled = true; };

    try {
        await authMiddleware(req, res, next);
        assert.equal(nextCalled, true);
        assert.equal(req.userId, userId);
    } finally {
        db.prepare = originalPrepare;
    }
});

test("authMiddleware rejects mismatched token version", async () => {
    const userId = "user-123";
    const token = jwt.sign({ userId, tokenVersion: 1 }, JWT_SECRET);
    
    // Mock DB
    const originalPrepare = db.prepare;
    db.prepare = (sql: string) => ({
        get: async () => ({ token_version: 2 }) // Version mismatch
    } as any);

    const req: any = { headers: { authorization: `Bearer ${token}` }, cookies: {} };
    let statusSet = 0;
    const res: any = { 
        status: (s: number) => { statusSet = s; return res; }, 
        json: (j: any) => res 
    };
    const next = () => {};

    try {
        await authMiddleware(req, res, next);
        assert.equal(statusSet, 401);
    } finally {
        db.prepare = originalPrepare;
    }
});

test("optionalAuth extracts userId but does not block", async () => {
    const userId = "user-123";
    const token = jwt.sign({ userId }, JWT_SECRET);
    
    const req: any = { headers: { authorization: `Bearer ${token}` }, cookies: {} };
    const res: any = {};
    let nextCalled = false;
    const next = () => { nextCalled = true; };

    await optionalAuth(req, res, next);
    
    assert.equal(nextCalled, true);
    assert.equal(req.userId, userId);
});

test("optionalAuth continues without userId on invalid token", async () => {
    const req: any = { headers: { authorization: "Bearer invalid-token" }, cookies: {} };
    const res: any = {};
    let nextCalled = false;
    const next = () => { nextCalled = true; };

    await optionalAuth(req, res, next);
    
    assert.equal(nextCalled, true);
    assert.equal(req.userId, undefined);
});
