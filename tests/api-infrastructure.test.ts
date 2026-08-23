import test from "node:test";
import assert from "node:assert/strict";

// Logic extracted from query-client.ts and mobile-api.ts
function normalizeConfiguredUrl(value: string | undefined): string | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;

  const hasScheme = /^https?:\/\//i.test(trimmed);
  const withScheme = hasScheme ? trimmed : `https://${trimmed}`;

  try {
    const parsed = new URL(withScheme);
    const normalizedPath = parsed.pathname.replace(/\/+$/, "");
    const pathWithoutApi = normalizedPath === "/api" ? "" : normalizedPath;
    return `${parsed.origin}${pathWithoutApi}`;
  } catch {
    return withScheme.replace(/\/+$/, "");
  }
}

function isNetworkFailure(error: unknown) {
  if (!(error instanceof Error)) return false;
  const message = error.message.toLowerCase();
  return (
    message.includes("network request failed") ||
    message.includes("failed to fetch") ||
    message.includes("networkerror")
  );
}

test("normalizeConfiguredUrl logic", () => {
    assert.strictEqual(normalizeConfiguredUrl("api.merokitab.com/api"), "https://api.merokitab.com");
    assert.strictEqual(normalizeConfiguredUrl("http://localhost:5000/"), "http://localhost:5000");
    assert.strictEqual(normalizeConfiguredUrl("https://prod.com/v1///"), "https://prod.com/v1");
});

test("isNetworkFailure detection", () => {
    assert.ok(isNetworkFailure(new Error("failed to fetch")));
    assert.ok(isNetworkFailure(new Error("network request failed")));
    assert.strictEqual(isNetworkFailure(new Error("Internal Server Error")), false);
});

async function parseError(response: { json: () => Promise<any>, text: () => Promise<string>, status: number }) {
  try {
    const data = await response.json();
    if (data?.error === "Validation failed" && Array.isArray(data?.details) && data.details.length > 0) {
      const first = data.details[0];
      return first?.message || String(data.error);
    }
    return data?.error || data?.message || `Request failed (${response.status})`;
  } catch {
    return `Request failed (${response.status})`;
  }
}

test("parseError logic with validation details", async () => {
    const mockResponse = {
        json: async () => ({
            error: "Validation failed",
            details: [{ message: "Invalid email format" }]
        }),
        text: async () => "",
        status: 400
    };

    const error = await parseError(mockResponse);
    assert.strictEqual(error, "Invalid email format");
});
