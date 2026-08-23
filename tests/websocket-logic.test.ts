import test from "node:test";
import assert from "node:assert/strict";
import { parseSocketCorsOrigins } from "../server/routes/websocket.ts";

test("parseSocketCorsOrigins with various formats", () => {
    // Save original env
    const originalOrigins = process.env.CORS_ORIGINS;
    
    try {
        process.env.CORS_ORIGINS = "http://localhost:3000, https://merokitab.com, merokitab.com";
        const origins = parseSocketCorsOrigins();
        
        assert.ok(origins.has("http://localhost:3000"));
        assert.ok(origins.has("https://merokitab.com"));
        assert.ok(origins.has("https://merokitab.com"), "Should normalize merokitab.com to https://merokitab.com");
        assert.equal(origins.size, 2, "Duplicate normalization should result in 2 unique origins");
    } finally {
        process.env.CORS_ORIGINS = originalOrigins;
    }
});

test("parseSocketCorsOrigins empty env", () => {
    const originalOrigins = process.env.CORS_ORIGINS;
    try {
        process.env.CORS_ORIGINS = "";
        const origins = parseSocketCorsOrigins();
        assert.equal(origins.size, 0);
    } finally {
        process.env.CORS_ORIGINS = originalOrigins;
    }
});
