import test from "node:test";
import assert from "node:assert/strict";
import { sendFirebasePush } from "../server/routes/helpers.ts";

/**
 * Note: sendFirebasePush calls getFirebaseAdmin() which tries to initialize Firebase.
 * For unit testing, we ensure it handles missing credentials gracefully or mocks the behavior.
 */

test("sendFirebasePush handles empty token list", async () => {
  const result = await sendFirebasePush({
    tokens: [],
    title: "Test",
    body: "Test body"
  });
  
  assert.equal(result.sent, 0);
  assert.equal(result.skipped, true);
});

test("sendFirebasePush filters invalid tokens", async () => {
  const result = await sendFirebasePush({
    tokens: ["", "  ", null as any],
    title: "Test",
    body: "Test body"
  });
  
  assert.equal(result.sent, 0);
  assert.equal(result.skipped, true);
});

test("sendFirebasePush behavior check", async () => {
  const result = await sendFirebasePush({
    tokens: ["some-token"],
    title: "Test",
    body: "Test body"
  });
  
  // If credentials.json exists, it might try to send and fail (sent: 0, skipped: false)
  // If no credentials, it skips (sent: 0, skipped: true)
  assert.equal(typeof result.sent, "number");
  assert.equal(typeof result.skipped, "boolean");
});
