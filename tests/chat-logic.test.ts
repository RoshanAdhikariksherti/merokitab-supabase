import test from "node:test";
import assert from "node:assert/strict";
import { parseReactionJson, serializeReactionJson, buildReactionSummary, mapChatMessageForResponse } from "../server/routes/helpers.ts";

test("Reaction JSON parsing and serialization", () => {
  const reactionMap = { "user1": "👍", "user2": "❤️" };
  const json = serializeReactionJson(reactionMap);
  
  const parsed = parseReactionJson(json);
  assert.deepEqual(parsed, reactionMap);
  
  assert.deepEqual(parseReactionJson("invalid-json"), {});
  assert.deepEqual(parseReactionJson(null), {});
});

test("Reaction summary building", () => {
  const reactionMap = { 
    "u1": "👍", 
    "u2": "👍", 
    "u3": "❤️",
    "u4": "" // Should be ignored
  };
  
  const summary = buildReactionSummary(reactionMap);
  assert.equal(summary.length, 2);
  
  const thumb = summary.find(s => s.emoji === "👍");
  const heart = summary.find(s => s.emoji === "❤️");
  
  assert.equal(thumb?.count, 2);
  assert.equal(heart?.count, 1);
});

test("mapChatMessageForResponse formatting", () => {
  // Mock encryption key for internal decryptField call in mapChatMessageForResponse
  process.env.ENCRYPTION_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
  
  const row = {
    id: "msg-123",
    content: "test", // Not encrypted for this simple test if decryptField handles it
    is_deleted: 0,
    reaction_json: JSON.stringify({ "u1": "🔥" })
  };
  
  const mapped = mapChatMessageForResponse(row);
  assert.equal(mapped.id, "msg-123");
  assert.equal(mapped.reactions.length, 1);
  assert.equal(mapped.reactions[0].emoji, "🔥");
  assert.equal(mapped.is_deleted, 0);
});
