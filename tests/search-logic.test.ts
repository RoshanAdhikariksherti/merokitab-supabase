import test from "node:test";
import assert from "node:assert/strict";
import { toSearchTokens, buildSupportBotReply } from "../server/routes/helpers.ts";

test("toSearchTokens tokenization logic", () => {
  const query = "The Lord Of The Rings: Fellowship-Of-The-Ring";
  const tokens = toSearchTokens(query);
  
  assert.ok(tokens.includes("lord"), "Should contain lord");
  assert.ok(tokens.includes("rings"), "Should contain rings");
  assert.ok(tokens.includes("fellowship"), "Should contain fellowship");
  assert.equal(tokens[0], "the", "First token should be 'the'");
});

test("toSearchTokens ignores special characters", () => {
  const query = "Book!!! (100% Working)";
  const tokens = toSearchTokens(query);
  
  assert.deepEqual(tokens, ["book", "100", "working"]);
});

test("buildSupportBotReply keyword matching", () => {
  assert.ok(buildSupportBotReply("How do I sell?").includes("To sell"), "Should return selling guidance");
  assert.ok(buildSupportBotReply("Payment options?").includes("eSewa"), "Should mention payments");
  assert.ok(buildSupportBotReply("Is this a scam?").includes("report feature"), "Should mention reporting");
});

test("buildSupportBotReply fallback", () => {
  const fallback = buildSupportBotReply("What is the meaning of life?");
  assert.ok(fallback.includes("MeroKitab helps"), "Should return general help");
});
