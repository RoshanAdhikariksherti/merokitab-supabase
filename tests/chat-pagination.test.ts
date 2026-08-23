import test from "node:test";
import assert from "node:assert/strict";
import { toNumber } from "../server/routes/helpers.ts";

test("Chat pagination clamping", () => {
    // Clamping logic from chats.ts
    const getLimit = (limit: any) => Math.max(20, Math.min(300, Math.floor(toNumber(limit, 100))));
    
    assert.equal(getLimit(10), 20);
    assert.equal(getLimit(50), 50);
    assert.equal(getLimit(400), 300);
    assert.equal(getLimit("invalid"), 100);
});

test("Chat cursor parse logic", () => {
    // Cursor handling from chats.ts
    const buildCursor = (before: any) => {
        const beforeRaw = String(before || "").trim();
        const beforeMillis = beforeRaw ? Date.parse(beforeRaw) : Number.NaN;
        return Number.isFinite(beforeMillis) ? new Date(beforeMillis).toISOString() : "";
    };

    const now = new Date();
    assert.equal(buildCursor(now.toISOString()), now.toISOString());
    assert.equal(buildCursor("invalid date"), "");
    assert.equal(buildCursor(null), "");
});
