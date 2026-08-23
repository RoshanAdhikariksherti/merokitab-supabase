import test from "node:test";
import assert from "node:assert/strict";

// Mock environment before import
process.env.ENCRYPTION_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

import { encryptField, decryptField, isEncryptedValue, hashPhone } from "../server/utils/encryption.ts";

test("Encryption and Decryption cycle", () => {
  const secret = "My secret message 123";
  const encrypted = encryptField(secret);
  
  assert.ok(isEncryptedValue(encrypted), "Value should be recognized as encrypted");
  assert.notEqual(encrypted, secret, "Encrypted value should not match plain text");
  
  const decrypted = decryptField(encrypted);
  assert.equal(decrypted, secret, "Decrypted value should match original");
});

test("isEncryptedValue validation", () => {
  assert.equal(isEncryptedValue("plain text"), false);
  assert.equal(isEncryptedValue("part1:part2:part3"), false); // Wrong lengths
  
  const validEncrypted = encryptField("test");
  assert.equal(isEncryptedValue(validEncrypted), true);
});

test("hashPhone is deterministic and truncated", () => {
  const phone = "+9779812345678";
  const hash1 = hashPhone(phone);
  const hash2 = hashPhone(phone + " "); // Should trim
  
  assert.equal(hash1, hash2);
  assert.equal(hash1.length, 16);
});

test("decryptField handles invalid formats gracefully", () => {
  const invalid = "not-encrypted-at-all";
  assert.equal(decryptField(invalid), invalid, "Should return original if not in IV:TAG:DATA format");
});
