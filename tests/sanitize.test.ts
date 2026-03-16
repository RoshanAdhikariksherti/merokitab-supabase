import test from "node:test";
import assert from "node:assert/strict";

function escapeHtml(str: unknown): string {
  if (str === null || str === undefined) return "";
  const s = String(str);
  const htmlEscapes: Record<string, string> = {
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#x27;",
    "/": "&#x2F;",
  };
  return s.replace(/[&<>"'\/]/g, (char) => htmlEscapes[char] || char);
}

function sanitizeInput(input: unknown): unknown {
  if (typeof input === "string") {
    return escapeHtml(input.trim());
  }
  if (Array.isArray(input)) {
    return input.map((item) => sanitizeInput(item));
  }
  if (input && typeof input === "object") {
    const sanitized: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(input)) {
      sanitized[key] = sanitizeInput(value);
    }
    return sanitized;
  }
  return input;
}

test("escapeHtml escapes special characters", () => {
  assert.equal(escapeHtml("&"), "&amp;");
  assert.equal(escapeHtml("<"), "&lt;");
  assert.equal(escapeHtml(">"), "&gt;");
  assert.equal(escapeHtml('"'), "&quot;");
});

test("escapeHtml handles plain text", () => {
  assert.equal(escapeHtml("Hello World"), "Hello World");
});

test("sanitizeInput handles strings", () => {
  assert.equal(sanitizeInput("<script>"), "&lt;script&gt;");
  assert.equal(sanitizeInput("Hello"), "Hello");
});

test("sanitizeInput handles null/undefined", () => {
  assert.equal(sanitizeInput(null), null);
  assert.equal(sanitizeInput(undefined), undefined);
});

test("sanitizeInput handles numbers", () => {
  assert.equal(sanitizeInput(123), 123);
  assert.equal(sanitizeInput(0), 0);
});

test("sanitizeInput handles booleans", () => {
  assert.equal(sanitizeInput(true), true);
  assert.equal(sanitizeInput(false), false);
});

test("sanitizeInput handles arrays", () => {
  const result = sanitizeInput(["<script>", "normal", 123]) as string[];
  assert.equal(result[0], "&lt;script&gt;");
  assert.equal(result[1], "normal");
  assert.equal(result[2], 123);
});

test("sanitizeInput handles nested objects", () => {
  const input = {
    name: "<script>",
    age: 25,
  };
  const result = sanitizeInput(input) as Record<string, unknown>;
  
  assert.notEqual(result.name, "<script>");
  assert.equal(result.age, 25);
});

test("sanitizeInput handles deeply nested structures", () => {
  const input = {
    level1: {
      level2: {
        level3: ["<img>", "safe"],
      },
    },
  };
  const result = sanitizeInput(input) as Record<string, unknown>;
  const level3 = (result.level1 as Record<string, unknown>).level2 as Record<string, unknown>;
  
  assert.ok(Array.isArray(level3.level3));
});

test("sanitizeInput preserves structure while sanitizing", () => {
  const input = {
    title: "Book <Title>",
    price: 100,
  };
  const result = sanitizeInput(input) as Record<string, unknown>;
  
  assert.equal(result.title, "Book &lt;Title&gt;");
  assert.equal(result.price, 100);
});
