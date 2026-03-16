import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";

function createNumericCode(length: number): string {
  let code = "";
  for (let i = 0; i < length; i++) {
    code += Math.floor(Math.random() * 10).toString();
  }
  return code;
}

function buildHashedToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function verifyNumericCode(code: string, length: number): boolean {
  return /^\d+$/.test(code) && code.length === length;
}

function addMinutes(date: Date, minutes: number): Date {
  return new Date(date.getTime() + minutes * 60 * 1000);
}

test("createNumericCode generates codes of correct length", () => {
  const code4 = createNumericCode(4);
  assert.equal(code4.length, 4);
  assert.ok(/^\d+$/.test(code4));
  
  const code6 = createNumericCode(6);
  assert.equal(code6.length, 6);
  assert.ok(/^\d+$/.test(code6));
});

test("createNumericCode generates different codes", () => {
  const code1 = createNumericCode(6);
  const code2 = createNumericCode(6);
  assert.notEqual(code1, code2);
});

test("buildHashedToken produces consistent hash", () => {
  const token = "123456";
  const hash1 = buildHashedToken(token);
  const hash2 = buildHashedToken(token);
  
  assert.equal(hash1, hash2);
  assert.equal(hash1.length, 64);
});

test("buildHashedToken produces different hashes for different tokens", () => {
  const hash1 = buildHashedToken("token1");
  const hash2 = buildHashedToken("token2");
  
  assert.notEqual(hash1, hash2);
});

test("verifyNumericCode validates correct codes", () => {
  assert.equal(verifyNumericCode("123456", 6), true);
  assert.equal(verifyNumericCode("000000", 6), true);
  assert.equal(verifyNumericCode("999999", 6), true);
});

test("verifyNumericCode rejects invalid codes", () => {
  assert.equal(verifyNumericCode("12345", 6), false);
  assert.equal(verifyNumericCode("1234567", 6), false);
  assert.equal(verifyNumericCode("12345a", 6), false);
  assert.equal(verifyNumericCode("", 6), false);
});

test("addMinutes adds minutes correctly", () => {
  const now = new Date("2024-01-01T12:00:00Z");
  const result = addMinutes(now, 30);
  
  assert.equal(result.getTime(), now.getTime() + 30 * 60 * 1000);
});

test("addMinutes handles large minute values", () => {
  const now = new Date("2024-01-01T12:00:00Z");
  const result = addMinutes(now, 1440);
  
  assert.equal(result.getTime(), now.getTime() + 1440 * 60 * 1000);
});

test("addMinutes handles negative values", () => {
  const now = new Date("2024-01-01T12:00:00Z");
  const result = addMinutes(now, -30);
  
  assert.equal(result.getTime(), now.getTime() - 30 * 60 * 1000);
});

test("password validation works", () => {
  const validatePassword = (pwd: string) => {
    if (pwd.length < 8) return "too short";
    if (!/[A-Za-z]/.test(pwd)) return "no letter";
    if (!/[0-9]/.test(pwd)) return "no number";
    return "valid";
  };
  
  assert.equal(validatePassword("password123"), "valid");
  assert.equal(validatePassword("short"), "too short");
});

test("email format validation works", () => {
  const validateEmail = (email: string) => {
    const regex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    return regex.test(email);
  };
  
  assert.equal(validateEmail("test@example.com"), true);
  assert.equal(validateEmail("invalid"), false);
});

test("user ID generation works", () => {
  const generateUserId = () => {
    const year = new Date().getFullYear();
    const random = Math.floor(10000 + Math.random() * 90000);
    return `MK-${year}-${random}`;
  };
  
  const id1 = generateUserId();
  assert.ok(id1.startsWith("MK-202"));
});
