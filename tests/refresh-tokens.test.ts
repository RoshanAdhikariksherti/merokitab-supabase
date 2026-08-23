process.env.DATABASE_URL = "postgres://localhost:5432/test";
import test from "node:test";
import assert from "node:assert/strict";
import { db } from "../server/database";
import { createTokenPair, refreshAccessToken } from "../server/services/refresh-tokens";

// Helper to mock db.prepare
const mockDb = () => {
  const originalPrepare = db.prepare;
  
  const mockRows: any[] = [];
  let lastQuery = "";

  db.prepare = (sql: string) => {
    lastQuery = sql;
    return {
      get: async (...params: any[]) => {
        if (sql.includes("FROM users")) return mockRows[0] || null;
        if (sql.includes("FROM refresh_tokens")) return mockRows[0] || null;
        return null;
      },
      run: async (...params: any[]) => {
        return { changes: 1 };
      }
    } as any;
  };

  return {
    setMockRows: (rows: any[]) => { mockRows.length = 0; mockRows.push(...rows); },
    getLastQuery: () => lastQuery,
    restore: () => { db.prepare = originalPrepare; }
  };
};

test("createTokenPair generates valid tokens and stores them", async () => {
  const m = mockDb();
  try {
    m.setMockRows([{ token_version: 1 }]);
    const pair = await createTokenPair("user-123");

    assert.ok(pair.accessToken);
    assert.ok(pair.refreshToken);
    assert.equal(pair.accessTokenExpiresIn, 900);
    assert.match(m.getLastQuery(), /INSERT INTO refresh_tokens/i);
  } finally {
    m.restore();
  }
});

test("refreshAccessToken rotates tokens for valid input", async () => {
  const m = mockDb();
  try {
    const mockToken = {
      id: "token-uuid",
      user_id: "user-123",
      expires_at: new Date(Date.now() + 100000).toISOString(),
      revoked_at: null
    };

    m.setMockRows([mockToken]);
    const pair = await refreshAccessToken("some-valid-token");

    assert.ok(pair);
    assert.ok(pair?.accessToken);
    assert.ok(pair?.refreshToken);
  } finally {
    m.restore();
  }
});

test("refreshAccessToken returns null for revoked token and revokes all user tokens", async () => {
  const m = mockDb();
  try {
    const mockToken = {
      id: "token-uuid",
      user_id: "user-123",
      expires_at: new Date(Date.now() + 100000).toISOString(),
      revoked_at: new Date().toISOString()
    };

    m.setMockRows([mockToken]);
    const pair = await refreshAccessToken("some-revoked-token");

    assert.equal(pair, null);
    assert.match(m.getLastQuery(), /UPDATE refresh_tokens SET revoked_at = NOW\(\) WHERE user_id = \?/i);
  } finally {
    m.restore();
  }
});

test("refreshAccessToken returns null for expired token", async () => {
  const m = mockDb();
  try {
    const mockToken = {
      id: "token-uuid",
      user_id: "user-123",
      expires_at: new Date(Date.now() - 100000).toISOString(),
      revoked_at: null
    };

    m.setMockRows([mockToken]);
    const pair = await refreshAccessToken("some-expired-token");

    assert.equal(pair, null);
  } finally {
    m.restore();
  }
});
