import test from "node:test";
import assert from "node:assert/strict";

/**
 * Logic extracted from lib/mobile-api.ts
 */

function buildUrlForBase(
  baseUrl: string,
  path: string,
  params?: Record<string, string | number | boolean | undefined>,
) {
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const effectivePath =
    baseUrl.toLowerCase().endsWith("/api") && normalizedPath.toLowerCase().startsWith("/api/")
      ? normalizedPath.slice(4)
      : normalizedPath;
  
  // Using URL relative to a base for testing consistency
  const url = new URL(`${baseUrl.replace(/\/+$/, "")}${effectivePath}`);

  if (params) {
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== "") {
        url.searchParams.set(key, String(value));
      }
    });
  }

  return url.toString();
}

function isNetworkFailure(error: unknown) {
  if (!(error instanceof Error)) return false;
  if (error.name === "AbortError") return false;
  const message = error.message.toLowerCase();
  return (
    message.includes("network request failed") ||
    message.includes("failed to fetch") ||
    message.includes("networkerror") ||
    message.includes("load failed") ||
    message.includes("fetch failed")
  );
}

function isRenderHost(baseUrl: string) {
  try {
    return new URL(baseUrl).hostname.toLowerCase().endsWith("onrender.com");
  } catch {
    return false;
  }
}

function isAuthPath(path: string) {
  const normalized = path.startsWith("/") ? path : `/${path}`;
  return normalized.toLowerCase().startsWith("/api/auth/");
}

function normalizePositiveSize(...values: Array<number | undefined>) {
  for (const value of values) {
    if (value === undefined || !Number.isFinite(value)) continue;
    const numeric = Number(value);
    if (numeric > 0) return Math.floor(numeric);
  }
  return undefined;
}

// Tests

test("buildUrlForBase - normalization and params", () => {
    const base = "https://api.merokitab.com/api";
    assert.strictEqual(
        buildUrlForBase(base, "/api/books", { q: "nepali", page: 1 }),
        "https://api.merokitab.com/api/books?q=nepali&page=1"
    );
    assert.strictEqual(
        buildUrlForBase("http://localhost:5000", "status"),
        "http://localhost:5000/status"
    );
});

test("isNetworkFailure - specific conditions", () => {
    assert.ok(isNetworkFailure(new Error("FAILED to FETCH")));
    assert.ok(isNetworkFailure(new Error("NetworkError: 0")));
    assert.ok(!isNetworkFailure(new Error("Internal Server Error")));
    
    const abort = new Error("Aborted");
    abort.name = "AbortError";
    assert.ok(!isNetworkFailure(abort), "AbortError should not be treated as generic network failure");
});

test("isRenderHost & isAuthPath", () => {
    assert.ok(isRenderHost("https://merokitab-api.onrender.com"));
    assert.ok(!isRenderHost("https://merokitab.com"));

    assert.ok(isAuthPath("/api/auth/login"));
    assert.ok(isAuthPath("api/auth/signup"));
    assert.ok(!isAuthPath("/api/books"));
});

test("normalizePositiveSize - fallback logic", () => {
    assert.strictEqual(normalizePositiveSize(-10, 50.5, 100), 50);
    assert.strictEqual(normalizePositiveSize(undefined, -5, 20), 20);
    assert.strictEqual(normalizePositiveSize(0, 0, -1), undefined);
});

async function parseError(response: any) {
  try {
    const data = await response.json();
    if (data?.error === "Validation failed" && Array.isArray(data?.details) && data.details.length > 0) {
      const first = data.details[0];
      if (first?.path && first?.message) return `${first.path}: ${first.message}`;
      if (first?.message) return String(first.message);
    }
    return data?.error || data?.message || `Request failed (${response.status})`;
  } catch {
    return `Request failed (${response.status})`;
  }
}

test("parseError - validation details vs generic", async () => {
    const res1 = {
        status: 400,
        json: async () => ({
            error: "Validation failed",
            details: [{ path: "email", message: "is invalid" }]
        })
    };
    assert.strictEqual(await parseError(res1), "email: is invalid");

    const res2 = {
        status: 500,
        json: async () => { throw new Error("not json"); }
    };
    assert.strictEqual(await parseError(res2), "Request failed (500)");
});
