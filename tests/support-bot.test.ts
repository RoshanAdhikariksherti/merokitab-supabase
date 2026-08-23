import test from "node:test";
import assert from "node:assert/strict";
import { buildSupportBotReply } from "../server/routes/helpers.ts";

test("buildSupportBotReply keyword matching", () => {
    assert.ok(buildSupportBotReply("how to sell books").includes("clear cover photo"));
    assert.ok(buildSupportBotReply("buy with khalti").includes("browse nearby"));
    assert.ok(buildSupportBotReply("is there a pdf?").includes("Digital listings"));
    assert.ok(buildSupportBotReply("report a scam").includes("report feature"));
    assert.ok(buildSupportBotReply("can I bargain?").includes("negotiation flow"));
    assert.ok(buildSupportBotReply("hello?").includes("MeroKitab helps"));
});
