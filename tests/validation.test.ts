import test from "node:test";
import assert from "node:assert/strict";
import { z } from "zod";

const emailSchema = z.string().trim().email().max(254).transform((v) => v.toLowerCase());
const passwordSchema = z.string()
  .min(8, "min 8 chars")
  .max(128, "max 128")
  .regex(/[A-Za-z]/, "need letter")
  .regex(/[0-9]/, "need number");

const signupSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: emailSchema,
  password: passwordSchema,
});

const loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1),
  twoFactorCode: z.string().trim().length(6).optional(),
});

const bookSchema = z.object({
  title: z.string().trim().min(1).max(200),
  author: z.string().trim().min(1).max(100),
  price: z.number().positive(),
  condition: z.enum(["Like New", "Good", "Fair", "Used"]),
  category: z.string().min(1),
});

test("emailSchema validates correct emails", () => {
  assert.equal(emailSchema.parse("test@example.com"), "test@example.com");
  assert.equal(emailSchema.parse("USER@Mail.Com"), "user@mail.com");
});

test("emailSchema rejects invalid emails", () => {
  assert.throws(() => emailSchema.parse("notanemail"));
  assert.throws(() => emailSchema.parse("@example.com"));
  assert.throws(() => emailSchema.parse("test@"));
});

test("passwordSchema validates correct passwords", () => {
  assert.equal(passwordSchema.parse("password1"), "password1");
  assert.equal(passwordSchema.parse("Pass1234"), "Pass1234");
});

test("passwordSchema rejects weak passwords", () => {
  assert.throws(() => passwordSchema.parse("short"));
  assert.throws(() => passwordSchema.parse("nodigits"));
  assert.throws(() => passwordSchema.parse("12345678"));
});

test("signupSchema validates valid data", () => {
  const validData = {
    name: "John Doe",
    email: "john@example.com",
    password: "password123",
  };
  const result = signupSchema.parse(validData);
  
  assert.equal(result.name, "John Doe");
  assert.equal(result.email, "john@example.com");
});

test("signupSchema rejects invalid data", () => {
  assert.throws(() => signupSchema.parse({ name: "J", email: "test@test.com", password: "pass1234" }));
  assert.throws(() => signupSchema.parse({ name: "John", email: "invalid", password: "pass1234" }));
});

test("loginSchema validates login data", () => {
  const valid = { email: "test@example.com", password: "password123" };
  assert.deepEqual(loginSchema.parse(valid), valid);
});

test("loginSchema accepts optional 2FA code", () => {
  const with2fa = { email: "test@example.com", password: "password123", twoFactorCode: "123456" };
  assert.deepEqual(loginSchema.parse(with2fa), with2fa);
});

test("loginSchema rejects invalid 2FA code", () => {
  assert.throws(() => loginSchema.parse({ 
    email: "test@example.com", 
    password: "password123", 
    twoFactorCode: "12345" 
  }));
});

test("bookSchema validates valid book", () => {
  const validBook = {
    title: "The Great Gatsby",
    author: "F. Scott Fitzgerald",
    price: 500,
    condition: "Good" as const,
    category: "Fiction",
  };
  const result = bookSchema.parse(validBook);
  
  assert.equal(result.title, "The Great Gatsby");
  assert.equal(result.price, 500);
});

test("bookSchema rejects invalid book data", () => {
  assert.throws(() => bookSchema.parse({
    title: "",
    author: "Author",
    price: 100,
    condition: "Good",
    category: "Fiction",
  }));
  
  assert.throws(() => bookSchema.parse({
    title: "Book",
    author: "Author",
    price: -100,
    condition: "Good",
    category: "Fiction",
  }));
});

test("emailSchema trims and lowercases", () => {
  const result = emailSchema.parse("  User@Example.COM  ");
  assert.equal(result, "user@example.com");
});

test("passwordSchema rejects passwords over 128 chars", () => {
  const longPassword = "a".repeat(129) + "1";
  assert.throws(() => passwordSchema.parse(longPassword));
});
