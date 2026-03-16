import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 16;
const AUTH_TAG_LENGTH = 16;
const ENCODING = "hex";

const TEST_KEY = "6ba378fa6b3d578d615706167c0344685baf0ee9c330741d2ddb614e8ce1e24a";

function getKey(): Buffer {
  return Buffer.from(TEST_KEY, "hex");
}

function encryptField(value: string): string {
  if (!value) return "";
  const key = getKey();
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  let encrypted = cipher.update(value, "utf8", ENCODING);
  encrypted += cipher.final(ENCODING);
  const authTag = cipher.getAuthTag();
  return `${iv.toString(ENCODING)}:${authTag.toString(ENCODING)}:${encrypted}`;
}

function decryptField(encryptedValue: string): string {
  if (!encryptedValue) return "";
  const parts = encryptedValue.split(":");
  if (parts.length !== 3) return encryptedValue;
  const [ivHex, authTagHex, encrypted] = parts;
  const key = getKey();
  const iv = Buffer.from(ivHex, ENCODING);
  const authTag = Buffer.from(authTagHex, ENCODING);
  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(authTag);
  let decrypted = decipher.update(encrypted, ENCODING, "utf8");
  decrypted += decipher.final("utf8");
  return decrypted;
}

function hashPhone(phone: string): string {
  if (!phone || !phone.trim()) return "";
  return crypto.createHash("sha256").update(phone.trim()).digest("hex").substring(0, 16);
}

test("encryptField encrypts and decrypts correctly", () => {
  const original = "Hello World!";
  const encrypted = encryptField(original);
  
  assert.notEqual(encrypted, original);
  assert.ok(encrypted.includes(":"));
  
  const decrypted = decryptField(encrypted);
  assert.equal(decrypted, original);
});

test("encryptField handles empty string", () => {
  assert.equal(encryptField(""), "");
  assert.equal(decryptField(""), "");
});

test("encryptField produces different ciphertext each time", () => {
  const input = "Same Input";
  const encrypted1 = encryptField(input);
  const encrypted2 = encryptField(input);
  
  assert.notEqual(encrypted1, encrypted2);
  
  assert.equal(decryptField(encrypted1), input);
  assert.equal(decryptField(encrypted2), input);
});

test("decryptField returns original for non-encrypted text", () => {
  const plainText = "Plain text";
  assert.equal(decryptField(plainText), plainText);
});

test("hashPhone hashes consistently", () => {
  const phone = "9841234567";
  const hash1 = hashPhone(phone);
  const hash2 = hashPhone(phone);
  
  assert.equal(hash1, hash2);
  assert.equal(hash1.length, 16);
});

test("hashPhone handles different formats", () => {
  const phone1 = "9841234567";
  const phone2 = "+9779841234567";
  
  const hash1 = hashPhone(phone1);
  const hash2 = hashPhone(phone2);
  
  assert.notEqual(hash1, hash2);
});

test("hashPhone handles empty string", () => {
  assert.equal(hashPhone(""), "");
  assert.equal(hashPhone("   "), "");
});
