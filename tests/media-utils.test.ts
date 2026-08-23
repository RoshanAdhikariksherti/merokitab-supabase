import test from "node:test";
import assert from "node:assert/strict";

// Logic extracted from media-optimizer.ts
function sanitizeBaseName(name: string, fallback: string) {
  const trimmed = name.trim();
  const withoutExtension = trimmed.replace(/\.[a-z0-9]+$/i, "");
  const normalized = withoutExtension.replace(/[^a-z0-9_-]+/gi, "-").replace(/-+/g, "-").replace(/^-|-$/g, "");
  return normalized || fallback;
}

function normalizePositiveSize(value?: number) {
  if (!Number.isFinite(value)) return 0;
  const numeric = Number(value);
  return numeric > 0 ? Math.floor(numeric) : 0;
}

test("sanitizeBaseName logic", () => {
    assert.strictEqual(sanitizeBaseName("My Book Cover!!", "fb"), "My-Book-Cover");
    assert.strictEqual(sanitizeBaseName("-__--", "fb"), "__", "Should handle underscore correctly");
    assert.strictEqual(sanitizeBaseName("book.jpg", "fb"), "book");
    assert.strictEqual(sanitizeBaseName("   ", "fb"), "fb");
});

test("normalizePositiveSize logic", () => {
    assert.strictEqual(normalizePositiveSize(500.6), 500);
    assert.strictEqual(normalizePositiveSize(-5), 0);
    assert.strictEqual(normalizePositiveSize(Infinity), 0);
    assert.strictEqual(normalizePositiveSize(undefined), 0);
});
