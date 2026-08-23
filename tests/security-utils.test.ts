import test from "node:test";
import assert from "node:assert/strict";

// Logic extracted from server/utils/sanitize.ts
function escapeHtml(str: string): string {
  const htmlEscapes: Record<string, string> = {
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#x27;",
    "/": "&#x2F;",
    "`": "&#x60;",
    "=": "&#x3D;",
  };
  return str.replace(/[&<>"'/`=]/g, (char) => htmlEscapes[char] || char);
}

function sanitizeInput(input: unknown): unknown {
  if (typeof input === "string") {
    return escapeHtml(input.replace(/\0/g, "").trim());
  }
  if (Array.isArray(input)) {
    return input.map((item) => sanitizeInput(item));
  }
  if (input && typeof input === "object") {
    const sanitized: Record<string, unknown> = Object.create(null);
    for (const [key, value] of Object.entries(input)) {
        // Prototype pollution protection
      if (key === "__proto__" || key === "constructor" || key === "prototype") {
        continue;
      }
      sanitized[key] = sanitizeInput(value);
    }
    return sanitized;
  }
  return input;
}

test("sanitizeInput recursive escaping", () => {
    const input = {
        name: "<b>Test</b>",
        meta: {
            desc: "hello & world",
            tags: ["<script>", "normal"]
        }
    };

    const sanitized: any = sanitizeInput(input);
    assert.strictEqual(sanitized.name, "&lt;b&gt;Test&lt;&#x2F;b&gt;");
    assert.strictEqual(sanitized.meta.desc, "hello &amp; world");
    assert.strictEqual(sanitized.meta.tags[0], "&lt;script&gt;");
});

test("sanitizeInput prototype pollution protection", () => {
    const raw = JSON.parse('{"name": "test", "__proto__": {"polluted": true}}');
    const sanitized: any = sanitizeInput(raw);
    assert.strictEqual(sanitized.__proto__, undefined);
    assert.strictEqual(({} as any).polluted, undefined);
});

test("escapeHtml special characters", () => {
    assert.strictEqual(escapeHtml("a=b"), "a&#x3D;b");
    assert.strictEqual(escapeHtml("a'b"), "a&#x27;b");
});
