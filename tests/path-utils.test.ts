import test from "node:test";
import assert from "node:assert/strict";

// Extracted from AppContext.tsx
function normalizeUploadPath(input: string) {
  const cleaned = input.replace(/\\/g, "/").trim();
  if (!cleaned) return "";

  if (/^null$/i.test(cleaned) || /^undefined$/i.test(cleaned)) return "";

  const uploadMatch = cleaned.match(/\/uploads\/[^?#]*/i);
  if (uploadMatch?.[0]) {
    return uploadMatch[0]
      .replace(/^\/api\/uploads\//i, "/uploads/")
      .replace(/\/{2,}/g, "/");
  }

  if (/^uploads\//i.test(cleaned)) {
    return `/${cleaned}`.replace(/^\/api\/uploads\//i, "/uploads/").replace(/\/{2,}/g, "/");
  }

  return cleaned.startsWith("/") ? cleaned.replace(/\/{2,}/g, "/") : `/${cleaned.replace(/\/{2,}/g, "/")}`;
}

function toAbsoluteImagePath(value: unknown, apiOrigin = "https://api.merokitab.com") {
  const path = String(value || "").trim();
  if (!path || /^null$/i.test(path) || /^undefined$/i.test(path)) return "";
  if (path.startsWith("file:") || path.startsWith("content:") || path.startsWith("data:")) return path;

  if (path.startsWith("http://") || path.startsWith("https://")) {
    try {
      const parsed = new URL(path.replace(/\\/g, "/"));
      const pathFromAbsolute = normalizeUploadPath(parsed.pathname);

      if (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1") {
        return `${apiOrigin}${pathFromAbsolute}${parsed.search || ""}`;
      }

      if (parsed.protocol === "http:" && apiOrigin.startsWith("https:")) {
        return `https://${parsed.host}${pathFromAbsolute}${parsed.search || ""}`;
      }

      return `${parsed.origin}${pathFromAbsolute}${parsed.search || ""}`;
    } catch {
      return path;
    }
  }

  const normalizedPath = normalizeUploadPath(path);
  return `${apiOrigin}${normalizedPath}`;
}

test("normalizeUploadPath logic", () => {
    assert.strictEqual(normalizeUploadPath("uploads/book.jpg"), "/uploads/book.jpg");
    assert.strictEqual(normalizeUploadPath("\\uploads\\book.jpg"), "/uploads/book.jpg");
    assert.strictEqual(normalizeUploadPath("/api/uploads/book.jpg"), "/uploads/book.jpg");
    assert.strictEqual(normalizeUploadPath("C:\\Users\\Desktop\\uploads\\book.jpg"), "/uploads/book.jpg");
});

test("toAbsoluteImagePath with localhost replacement", () => {
    const apiOrigin = "https://prod-api.com";
    const localUrl = "http://localhost:3000/uploads/avatar.png";
    assert.strictEqual(toAbsoluteImagePath(localUrl, apiOrigin), "https://prod-api.com/uploads/avatar.png");
});

test("toAbsoluteImagePath with protocol enforcement", () => {
    const apiOrigin = "https://secure-api.com";
    const insecureUrl = "http://other-domain.com/uploads/book.jpg";
    assert.strictEqual(toAbsoluteImagePath(insecureUrl, apiOrigin), "https://other-domain.com/uploads/book.jpg");
});

test("toAbsoluteImagePath with relative path", () => {
    const apiOrigin = "https://api.com";
    assert.strictEqual(toAbsoluteImagePath("uploads/cover.jpg", apiOrigin), "https://api.com/uploads/cover.jpg");
});
