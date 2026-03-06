import test from "node:test";
import assert from "node:assert/strict";
import { verifySocialIdentity } from "../server/services/social-auth";

test("verifySocialIdentity allows development fallback when enabled", async () => {
  const previousNodeEnv = process.env.NODE_ENV;
  const previousFallback = process.env.ALLOW_SOCIAL_DEV_LOGIN;

  try {
    process.env.NODE_ENV = "development";
    process.env.ALLOW_SOCIAL_DEV_LOGIN = "true";

    const profile = await verifySocialIdentity({
      provider: "google",
      email: "Example.User@Mail.Com",
      name: "Example User",
    });

    assert.equal(profile.verified, false);
    assert.equal(profile.email, "example.user@mail.com");
    assert.equal(profile.name, "Example User");
    assert.equal(profile.provider, "google");
    assert.ok(profile.providerUserId.length > 8);
  } finally {
    process.env.NODE_ENV = previousNodeEnv;
    process.env.ALLOW_SOCIAL_DEV_LOGIN = previousFallback;
  }
});

test("verifySocialIdentity requires real tokens in production", async () => {
  const previousNodeEnv = process.env.NODE_ENV;
  const previousFallback = process.env.ALLOW_SOCIAL_DEV_LOGIN;

  try {
    process.env.NODE_ENV = "production";
    process.env.ALLOW_SOCIAL_DEV_LOGIN = "false";

    await assert.rejects(
      () =>
        verifySocialIdentity({
          provider: "google",
          email: "user@example.com",
          name: "User",
        }),
      /accessToken is required/i,
    );
  } finally {
    process.env.NODE_ENV = previousNodeEnv;
    process.env.ALLOW_SOCIAL_DEV_LOGIN = previousFallback;
  }
});

test("verifySocialIdentity accepts Google access tokens when idToken is unavailable", async () => {
  const previousNodeEnv = process.env.NODE_ENV;
  const previousFallback = process.env.ALLOW_SOCIAL_DEV_LOGIN;
  const previousFetch = global.fetch;

  try {
    process.env.NODE_ENV = "production";
    process.env.ALLOW_SOCIAL_DEV_LOGIN = "false";

    global.fetch = async (input: string | URL | Request) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      assert.match(url, /userinfo/i);
      return new Response(JSON.stringify({
        sub: "google-user-123",
        email: "verified.user@example.com",
        email_verified: true,
        name: "Verified User",
        picture: "https://example.com/avatar.jpg",
      }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    };

    const profile = await verifySocialIdentity({
      provider: "google",
      accessToken: "access-token",
    });

    assert.equal(profile.providerUserId, "google-user-123");
    assert.equal(profile.email, "verified.user@example.com");
    assert.equal(profile.name, "Verified User");
    assert.equal(profile.verified, true);
  } finally {
    process.env.NODE_ENV = previousNodeEnv;
    process.env.ALLOW_SOCIAL_DEV_LOGIN = previousFallback;
    global.fetch = previousFetch;
  }
});
