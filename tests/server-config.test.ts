import test from "node:test";
import assert from "node:assert/strict";

// Logic extracted from server/index.ts for unit testing
function parseOrigins(env: { REPLIT_DEV_DOMAIN?: string, REPLIT_DOMAINS?: string, CORS_ORIGINS?: string }): Set<string> {
  const origins = new Set<string>();

  if (env.REPLIT_DEV_DOMAIN) {
    origins.add(`https://${env.REPLIT_DEV_DOMAIN.trim()}`);
  }

  if (env.REPLIT_DOMAINS) {
    env.REPLIT_DOMAINS.split(",").forEach((domain) => {
      const trimmed = domain.trim();
      if (trimmed) origins.add(`https://${trimmed}`);
    });
  }

  if (env.CORS_ORIGINS) {
    env.CORS_ORIGINS.split(",").forEach((originValue) => {
      const rawOrigin = originValue.trim();
      if (!rawOrigin) return;
      const normalized = /^https?:\/\//i.test(rawOrigin)
        ? rawOrigin
        : `https://${rawOrigin}`;
      origins.add(normalized);
    });
  }

  return origins;
}

test("parseOrigins logic with various environment variables", () => {
    const env = {
        REPLIT_DEV_DOMAIN: "dev.repl.co",
        REPLIT_DOMAINS: "app1.repl.co, app2.repl.co",
        CORS_ORIGINS: "trusted.com, http://insecure.net"
    };

    const origins = parseOrigins(env);
    assert.ok(origins.has("https://dev.repl.co"));
    assert.ok(origins.has("https://app1.repl.co"));
    assert.ok(origins.has("https://app2.repl.co"));
    assert.ok(origins.has("https://trusted.com"));
    assert.ok(origins.has("http://insecure.net"));
    assert.strictEqual(origins.size, 5);
});

function isLocalDevOrigin(origin: string) {
    const isPrivateIpv4 = (host: string) =>
        /^10\./.test(host) ||
        /^192\.168\./.test(host) ||
        /^172\.(1[6-9]|2[0-9]|3[0-1])\./.test(host);

    try {
      const parsed = new URL(origin);
      const host = parsed.hostname || "";
      return (
        (parsed.protocol === "http:" || parsed.protocol === "https:") &&
        (host === "localhost" ||
          host === "127.0.0.1" ||
          host === "::1" ||
          isPrivateIpv4(host))
      );
    } catch {
      return false;
    }
}

test("isLocalDevOrigin detection", () => {
    assert.ok(isLocalDevOrigin("http://localhost:3000"));
    assert.ok(isLocalDevOrigin("https://127.0.0.1:5000"));
    assert.ok(isLocalDevOrigin("http://192.168.1.5"));
    assert.strictEqual(isLocalDevOrigin("https://google.com"), false);
    assert.strictEqual(isLocalDevOrigin("not-a-url"), false);
});

function isLocalOrPrivateHost(host: string) {
    const isPrivateIpv4 = (h: string) =>
        /^10\./.test(h) ||
        /^192\.168\./.test(h) ||
        /^172\.(1[6-9]|2[0-9]|3[0-1])\./.test(h);

    return host === "localhost" ||
           host === "127.0.0.1" ||
           host === "::1" ||
           isPrivateIpv4(host);
}

test("HTTPS bypass logic for private hosts", () => {
    assert.ok(isLocalOrPrivateHost("10.0.0.1"));
    assert.ok(isLocalOrPrivateHost("localhost"));
    assert.strictEqual(isLocalOrPrivateHost("api.merokitab.com"), false);
});
