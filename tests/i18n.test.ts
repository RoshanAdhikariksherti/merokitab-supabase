import test from "node:test";
import assert from "node:assert/strict";
import { t } from "../server/i18n.ts";

test("Translation lookup by key", () => {
  assert.equal(t("auth.email_exists"), "Email already registered");
  assert.equal(t("general.server_error"), "Internal server error");
});

test("Translation with interpolation", () => {
  const result = t("auth.avatar_cooldown", { days: 42 });
  assert.equal(result, "You can change your avatar again in 42 days");
});

test("Translation returns key if not found", () => {
  const missingKey = "non.existent.key" as any;
  assert.equal(t(missingKey), missingKey);
});

test("Translation handles multiple interpolations", () => {
  // We don't have a message with multiple params in i18n.ts right now, 
  // but let's test the logic.
  // We'll mock the internal messages if needed, but since it's a simple replace loop:
  const result = t("auth.avatar_cooldown", { days: 10, other: "test" });
  assert.equal(result, "You can change your avatar again in 10 days");
});
